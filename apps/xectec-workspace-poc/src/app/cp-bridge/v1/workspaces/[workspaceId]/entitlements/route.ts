import { NextResponse } from "next/server";
import { verifyInboundBridgeRequest } from "@/lib/bridge-hmac";
import { verifyEntitlementJwtOffline } from "@/lib/ed25519-verifier";
import {
  applyVerifiedEntitlementSnapshot,
  checkAndMarkIdempotencyKey,
  recordApiActivity,
  recordBridgeEvent,
} from "@/lib/workspace-store";

interface EntitlementWebhookPayload {
  workspaceId: string;
  snapshotVersion: number;
  status: string;
  readOnlyMode: boolean;
  seatLimit: number;
  storageQuotaBytes: number;
  features: Record<string, boolean>;
  capabilityToken: string;
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  const start = Date.now();
  const { workspaceId } = await context.params;
  const endpoint = `PUT /cp-bridge/v1/workspaces/${workspaceId}/entitlements`;

  const verified =
    await verifyInboundBridgeRequest<EntitlementWebhookPayload>(request);
  if (!verified.ok) {
    recordApiActivity({
      direction: "cp->node",
      method: "PUT",
      path: `/cp-bridge/v1/workspaces/${workspaceId}/entitlements`,
      statusCode: verified.status,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Rejected inbound entitlement push (${verified.code})`,
    });
    recordBridgeEvent({
      direction: "inbound",
      endpoint,
      eventType: "entitlement.updated",
      workspaceId,
      status: "rejected",
      summary: `${verified.code}: ${verified.detail}`,
    });
    return NextResponse.json(
      { code: verified.code, detail: verified.detail },
      { status: verified.status }
    );
  }

  const { body, idempotencyKey } = verified;
  if (!body.capabilityToken) {
    return NextResponse.json(
      { code: "capability_token_missing", detail: "Signed Ed25519 capabilityToken is required." },
      { status: 400 }
    );
  }

  if (checkAndMarkIdempotencyKey(idempotencyKey)) {
    recordBridgeEvent({
      direction: "inbound",
      endpoint,
      eventType: "entitlement.updated",
      workspaceId,
      status: "deduplicated",
      summary: `Duplicate snapshot v${body.snapshotVersion} ignored.`,
    });
    return NextResponse.json({ status: "deduplicated", workspaceId });
  }

  // Cryptographically verify the Ed25519 JWT offline against cached JWKS
  const jwtCheck = await verifyEntitlementJwtOffline(body.capabilityToken);
  if (!jwtCheck.valid) {
    recordApiActivity({
      direction: "cp->node",
      method: "PUT",
      path: `/cp-bridge/v1/workspaces/${workspaceId}/entitlements`,
      statusCode: 400,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Ed25519 signature check failed on pushed entitlement snapshot`,
      detail: jwtCheck.error,
    });
    recordBridgeEvent({
      direction: "inbound",
      endpoint,
      eventType: "entitlement.updated",
      workspaceId,
      status: "rejected",
      summary: `Ed25519 verification failed: ${jwtCheck.error}`,
    });
    return NextResponse.json(
      { code: "invalid_capability_token", detail: jwtCheck.error },
      { status: 400 }
    );
  }

  if (jwtCheck.claims.workspace_id !== workspaceId) {
    return NextResponse.json(
      {
        code: "workspace_id_mismatch",
        detail: "Path workspaceId does not match signed JWT workspace_id claim.",
      },
      { status: 400 }
    );
  }

  const applied = applyVerifiedEntitlementSnapshot({
    claims: jwtCheck.claims,
    capabilityToken: body.capabilityToken,
  });

  recordApiActivity({
    direction: "cp->node",
    method: "PUT",
    path: `/cp-bridge/v1/workspaces/${workspaceId}/entitlements`,
    statusCode: 200,
    durationMs: Math.max(1, Date.now() - start),
    summary: applied.applied
      ? `Applied verified Ed25519 snapshot v${applied.tenant.snapshotVersion} (${applied.tenant.planCode.toUpperCase()}, ${applied.tenant.status})`
      : applied.reason || "Ignored stale entitlement snapshot",
  });

  recordBridgeEvent({
    direction: "inbound",
    endpoint,
    eventType: "entitlement.updated",
    workspaceId,
    status: applied.applied ? "ok" : "deduplicated",
    summary: applied.applied
      ? `Verified Ed25519 snapshot v${applied.tenant.snapshotVersion} (${applied.tenant.planCode}, ${applied.tenant.status}, readOnly=${applied.tenant.readOnlyMode}).`
      : applied.reason || "Ignored stale snapshot.",
  });

  return NextResponse.json({
    status: applied.applied ? "applied" : "stale_ignored",
    workspaceId,
    snapshotVersion: applied.tenant.snapshotVersion,
  });
}
