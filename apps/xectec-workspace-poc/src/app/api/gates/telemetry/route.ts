import { NextResponse } from "next/server";
import { buildSignedBridgeHeaders } from "@/lib/bridge-hmac";
import { getServerNodeConfig } from "@/lib/node-config";
import { readWorkspaceSession } from "@/lib/session";
import {
  ensureUsageRecord,
  markUsageReported,
  recordApiActivity,
  recordBridgeEvent,
} from "@/lib/workspace-store";

export async function POST() {
  const session = await readWorkspaceSession();
  if (!session) {
    return NextResponse.json(
      { code: "unauthenticated", detail: "Sign in first." },
      { status: 401 }
    );
  }

  const cfg = getServerNodeConfig();
  const usage = ensureUsageRecord(session.workspaceId);

  const payload = {
    appNodeCode: cfg.nodeCode,
    metrics: [
      {
        workspaceId: session.workspaceId,
        storageUsedBytes: usage.storageUsedBytes,
        fileCount: usage.fileCount,
        activeUsers30d: usage.activeUsers30d,
        ocrPagesMonth: usage.ocrPagesMonth,
        aiQueriesMonth: usage.aiQueriesMonth,
      },
    ],
  };

  const rawBody = JSON.stringify(payload);
  const headers = buildSignedBridgeHeaders(rawBody);
  const start = Date.now();

  let cpRes: Response;
  try {
    cpRes = await fetch(`${cfg.controlPlaneUrl}/api/v1/dp/telemetry/usage`, {
      method: "POST",
      headers,
      body: rawBody,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    recordApiActivity({
      direction: "node->cp",
      method: "POST",
      path: "/api/v1/dp/telemetry/usage",
      statusCode: 502,
      durationMs: Math.max(1, Date.now() - start),
      summary: "Failed to push storage telemetry — Control Plane unreachable",
    });
    return NextResponse.json(
      {
        code: "control_plane_unreachable",
        detail: `Unable to push telemetry to ${cfg.controlPlaneUrl}.`,
      },
      { status: 502 }
    );
  }

  const data = await cpRes.json().catch(() => ({}));
  if (!cpRes.ok) {
    recordApiActivity({
      direction: "node->cp",
      method: "POST",
      path: "/api/v1/dp/telemetry/usage",
      statusCode: cpRes.status,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Control Plane rejected usage telemetry (HTTP ${cpRes.status})`,
    });
    recordBridgeEvent({
      direction: "outbound",
      endpoint: "POST /api/v1/dp/telemetry/usage",
      eventType: "dp.telemetry.usage",
      workspaceId: session.workspaceId,
      status: "rejected",
      summary: `Control Plane returned HTTP ${cpRes.status}.`,
    });
    return NextResponse.json(data, { status: cpRes.status });
  }

  markUsageReported(session.workspaceId);
  const first = Array.isArray(data) ? data[0] : null;

  recordApiActivity({
    direction: "node->cp",
    method: "POST",
    path: "/api/v1/dp/telemetry/usage",
    statusCode: cpRes.status,
    durationMs: Math.max(1, Date.now() - start),
    summary: first
      ? `Pushed storage telemetry (${first.storagePct}% used, ${first.fileCount} files, alert=${first.alertLevel})`
      : "Pushed workspace usage telemetry to Control Plane",
  });

  recordBridgeEvent({
    direction: "outbound",
    endpoint: "POST /api/v1/dp/telemetry/usage",
    eventType: "dp.telemetry.usage",
    workspaceId: session.workspaceId,
    status: "ok",
    summary: first
      ? `Reported ${first.storagePct}% storage (${first.fileCount} files, alert=${first.alertLevel}).`
      : "Reported usage metrics to Control Plane.",
  });

  return NextResponse.json({
    reported: true,
    metrics: data,
    usage: ensureUsageRecord(session.workspaceId),
  });
}
