import { NextResponse } from "next/server";
import { verifyInboundBridgeRequest } from "@/lib/bridge-hmac";
import {
  checkAndMarkIdempotencyKey,
  recordApiActivity,
  recordBridgeEvent,
  syncWorkspaceUser,
} from "@/lib/workspace-store";

interface UserSyncPayload {
  workspaceId: string;
  userId: string;
  email: string;
  msOid?: string | null;
  fullName?: string;
  role: string;
  isActive: boolean;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  const start = Date.now();
  const { workspaceId } = await context.params;
  const endpoint = `POST /cp-bridge/v1/workspaces/${workspaceId}/users/sync`;

  const verified = await verifyInboundBridgeRequest<UserSyncPayload>(request);
  if (!verified.ok) {
    recordApiActivity({
      direction: "cp->node",
      method: "POST",
      path: `/cp-bridge/v1/workspaces/${workspaceId}/users/sync`,
      statusCode: verified.status,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Rejected inbound user sync push (${verified.code})`,
    });
    recordBridgeEvent({
      direction: "inbound",
      endpoint,
      eventType: "user.synced",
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
  if (!body.userId || !body.email) {
    return NextResponse.json(
      { code: "invalid_payload", detail: "Missing userId or email." },
      { status: 400 }
    );
  }

  if (checkAndMarkIdempotencyKey(idempotencyKey)) {
    return NextResponse.json({ status: "deduplicated", workspaceId });
  }

  const rec = syncWorkspaceUser({
    workspaceId,
    userId: body.userId,
    email: body.email,
    msOid: body.msOid ?? null,
    fullName: body.fullName,
    role: body.role || "member",
    isActive: Boolean(body.isActive),
  });

  recordApiActivity({
    direction: "cp->node",
    method: "POST",
    path: `/cp-bridge/v1/workspaces/${workspaceId}/users/sync`,
    statusCode: 200,
    durationMs: Math.max(1, Date.now() - start),
    summary: rec.isActive
      ? `Synced active member ${rec.email} (${rec.role})`
      : `REVOKED member ${rec.email} immediately`,
  });

  recordBridgeEvent({
    direction: "inbound",
    endpoint,
    eventType: "user.synced",
    workspaceId,
    status: "ok",
    summary: rec.isActive
      ? `Synced active user ${rec.email} (${rec.role}).`
      : `REVOKED user ${rec.email} immediately.`,
  });

  return NextResponse.json({
    status: "synced",
    workspaceId,
    userId: rec.userId,
    isActive: rec.isActive,
  });
}
