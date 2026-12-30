import { NextResponse } from "next/server";
import { verifyInboundBridgeRequest } from "@/lib/bridge-hmac";
import { getServerNodeConfig } from "@/lib/node-config";
import {
  checkAndMarkIdempotencyKey,
  recordApiActivity,
  recordBridgeEvent,
  upsertTenantProvision,
} from "@/lib/workspace-store";

interface ProvisionPayload {
  workspaceId: string;
  organizationId: string;
  organizationName: string;
  deploymentMode?: string;
  status: string;
  seatLimit: number;
  storageQuotaBytes: number;
  launchUrl?: string | null;
}

export async function POST(request: Request) {
  const start = Date.now();
  const verified = await verifyInboundBridgeRequest<ProvisionPayload>(request);
  if (!verified.ok) {
    recordApiActivity({
      direction: "cp->node",
      method: "POST",
      path: "/cp-bridge/v1/workspaces",
      statusCode: verified.status,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Rejected inbound provision webhook (${verified.code})`,
      detail: verified.detail,
    });
    recordBridgeEvent({
      direction: "inbound",
      endpoint: "POST /cp-bridge/v1/workspaces",
      eventType: "workspace.provision",
      workspaceId: null,
      status: "rejected",
      summary: `${verified.code}: ${verified.detail}`,
    });
    return NextResponse.json(
      { code: verified.code, detail: verified.detail },
      { status: verified.status }
    );
  }

  const { body, idempotencyKey } = verified;
  if (!body.workspaceId || !body.organizationId || !body.organizationName) {
    return NextResponse.json(
      { code: "invalid_payload", detail: "Missing workspaceId, organizationId, or organizationName." },
      { status: 400 }
    );
  }

  if (checkAndMarkIdempotencyKey(idempotencyKey)) {
    recordApiActivity({
      direction: "cp->node",
      method: "POST",
      path: "/cp-bridge/v1/workspaces",
      statusCode: 200,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Deduplicated inbound provision for '${body.organizationName}'`,
    });
    recordBridgeEvent({
      direction: "inbound",
      endpoint: "POST /cp-bridge/v1/workspaces",
      eventType: "workspace.provision",
      workspaceId: body.workspaceId,
      status: "deduplicated",
      summary: `Duplicate Idempotency-Key ignored (${body.organizationName}).`,
    });
    return NextResponse.json({
      status: "deduplicated",
      workspaceId: body.workspaceId,
      nodeCode: getServerNodeConfig().nodeCode,
    });
  }

  const tenant = upsertTenantProvision({
    workspaceId: body.workspaceId,
    organizationId: body.organizationId,
    organizationName: body.organizationName,
    deploymentMode: body.deploymentMode,
    status: body.status || "active",
    seatLimit: Number(body.seatLimit) || 1,
    storageQuotaBytes: Number(body.storageQuotaBytes) || 100 * 1024 ** 3,
    launchUrl: body.launchUrl ?? null,
  });

  recordApiActivity({
    direction: "cp->node",
    method: "POST",
    path: "/cp-bridge/v1/workspaces",
    statusCode: 200,
    durationMs: Math.max(1, Date.now() - start),
    summary: `Provisioned workspace '${tenant.organizationName}' (${tenant.status}, ${tenant.seatLimit} seats)`,
    detail: `workspace=${tenant.workspaceId.slice(0, 8)}`,
  });

  recordBridgeEvent({
    direction: "inbound",
    endpoint: "POST /cp-bridge/v1/workspaces",
    eventType: "workspace.provision",
    workspaceId: tenant.workspaceId,
    status: "ok",
    summary: `Provisioned '${tenant.organizationName}' (${tenant.status}, ${tenant.seatLimit} seats).`,
  });

  return NextResponse.json({
    status: "provisioned",
    workspaceId: tenant.workspaceId,
    nodeCode: getServerNodeConfig().nodeCode,
  });
}
