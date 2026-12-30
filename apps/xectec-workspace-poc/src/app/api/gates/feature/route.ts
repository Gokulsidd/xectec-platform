import { NextResponse } from "next/server";
import {
  evaluateWorkspaceGates,
  FEATURE_CATALOG,
} from "@/lib/enforcement-gates";
import { readWorkspaceSession } from "@/lib/session";
import {
  ensureUsageRecord,
  incrementFeatureCounter,
  recordApiActivity,
} from "@/lib/workspace-store";

export async function POST(request: Request) {
  const start = Date.now();
  const session = await readWorkspaceSession();
  if (!session) {
    return NextResponse.json(
      { code: "unauthenticated", title: "Sign In Required", detail: "Sign in first." },
      { status: 401 }
    );
  }

  let body: { featureKey?: string };
  try {
    body = (await request.json()) as { featureKey?: string };
  } catch {
    return NextResponse.json(
      { code: "invalid_json", detail: "Body must be valid JSON." },
      { status: 400 }
    );
  }

  const featureKey = (body.featureKey || "").trim();
  const def = FEATURE_CATALOG.find((f) => f.key === featureKey);
  if (!def) {
    return NextResponse.json(
      { code: "unknown_feature", detail: `Unknown feature key '${featureKey}'.` },
      { status: 400 }
    );
  }

  const gate = await evaluateWorkspaceGates({
    workspaceId: session.workspaceId,
    userId: session.userId,
    requireWrite: Boolean(def.isWrite),
    requiredFeatureKey: def.key,
  });

  if (!gate.allowed) {
    recordApiActivity({
      direction: "browser->node",
      method: "POST",
      path: "/api/gates/feature",
      statusCode: gate.httpStatus,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Blocked '${def.label}' at ${gate.gate}: ${gate.title}`,
      detail: `feature=${def.key}`,
    });
    return NextResponse.json(
      {
        allowed: false,
        gate: gate.gate,
        code: gate.code,
        title: gate.title,
        detail: gate.detail,
        billingUrl: gate.billingUrl,
        meta: gate.meta,
      },
      { status: gate.httpStatus }
    );
  }

  const usage = def.counter
    ? incrementFeatureCounter(session.workspaceId, def.counter)
    : ensureUsageRecord(session.workspaceId);

  recordApiActivity({
    direction: "browser->node",
    method: "POST",
    path: "/api/gates/feature",
    statusCode: 200,
    durationMs: Math.max(1, Date.now() - start),
    summary: `Gate 3 passed — executed '${def.label}' (${gate.tenant.planCode.toUpperCase()} v${gate.tenant.snapshotVersion})`,
    detail: `offlineEd25519=${gate.verifiedOffline}`,
  });

  return NextResponse.json({
    allowed: true,
    gate: "GATE_3_PASSED",
    featureKey: def.key,
    featureLabel: def.label,
    planCode: gate.tenant.planCode,
    snapshotVersion: gate.tenant.snapshotVersion,
    verifiedOffline: gate.verifiedOffline,
    jwksCacheHit: gate.jwksCacheHit,
    usage,
    message: `Executed '${def.label}' cleanly under verified Ed25519 snapshot v${gate.tenant.snapshotVersion}.`,
  });
}
