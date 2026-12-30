import { NextResponse } from "next/server";
import { verifyInboundBridgeRequest } from "@/lib/bridge-hmac";
import {
  applyLifecycleChange,
  checkAndMarkIdempotencyKey,
  recordApiActivity,
  recordBridgeEvent,
} from "@/lib/workspace-store";

interface LifecyclePayload {
  workspaceId: string;
  status: string;
  readOnlyMode?: boolean;
  reason?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  const start = Date.now();
  const { workspaceId } = await context.params;
  const endpoint = `POST /cp-bridge/v1/workspaces/${workspaceId}/lifecycle`;

  const verified = await verifyInboundBridgeRequest<LifecyclePayload>(request);
  if (!verified.ok) {
    recordApiActivity({
      direction: "cp->node",
      method: "POST",
      path: `/cp-bridge/v1/workspaces/${workspaceId}/lifecycle`,
      statusCode: verified.status,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Rejected inbound lifecycle push (${verified.code})`,
    });
    recordBridgeEvent({
      direction: "inbound",
      endpoint,
      eventType: "workspace.lifecycle_changed",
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
  if (!body.status) {
    return NextResponse.json(
      { code: "invalid_payload", detail: "Missing target lifecycle status." },
      { status: 400 }
    );
  }

  if (checkAndMarkIdempotencyKey(idempotencyKey)) {
    return NextResponse.json({ status: "deduplicated", workspaceId });
  }

  const readOnlyMode =
    typeof body.readOnlyMode === "boolean"
      ? body.readOnlyMode
      : body.status === "grace_read_only" || body.status === "suspended";

  applyLifecycleChange({
    workspaceId,
    status: body.status,
    readOnlyMode,
  });

  recordApiActivity({
    direction: "cp->node",
    method: "POST",
    path: `/cp-bridge/v1/workspaces/${workspaceId}/lifecycle`,
    statusCode: 200,
    durationMs: Math.max(1, Date.now() - start),
    summary: `Workspace lifecycle pushed -> ${body.status} (readOnly=${readOnlyMode})`,
    detail: body.reason || undefined,
  });

  recordBridgeEvent({
    direction: "inbound",
    endpoint,
    eventType: "workspace.lifecycle_changed",
    workspaceId,
    status: "ok",
    summary: `Lifecycle updated immediately -> ${body.status} (readOnly=${readOnlyMode})${body.reason ? `: ${body.reason}` : ""}.`,
  });

  return NextResponse.json({
    status: "updated",
    workspaceId,
    lifecycleStatus: body.status,
    readOnlyMode,
  });
}
