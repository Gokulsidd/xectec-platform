import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { buildSignedBridgeHeaders } from "@/lib/bridge-hmac";
import { verifyEntitlementJwtOffline } from "@/lib/ed25519-verifier";
import { getServerNodeConfig } from "@/lib/node-config";
import {
  encodeWorkspaceSession,
  getSessionCookieOptions,
} from "@/lib/session";
import {
  applyVerifiedEntitlementSnapshot,
  recordApiActivity,
  recordBridgeEvent,
  syncWorkspaceUser,
} from "@/lib/workspace-store";

interface ResolveBody {
  email: string;
  fullName?: string;
  msOid?: string;
  msTid?: string;
  workspaceId?: string;
}

interface ControlPlaneResolveResponse {
  allowed: boolean;
  reason?: string | null;
  requiresWorkspaceSelection?: boolean;
  workspaces?: Array<{
    workspaceId: string;
    organizationName: string;
    role: string;
    status: string;
    launchUrl?: string | null;
  }>;
  redirectUrl?: string | null;
  signupUrl?: string | null;
  billingUrl?: string | null;
  workspaceId?: string | null;
  organizationName?: string | null;
  userId?: string | null;
  email?: string | null;
  fullName?: string | null;
  memberRole?: string | null;
  status?: string | null;
  readOnlyMode?: boolean;
  snapshotVersion?: number | null;
  capabilityToken?: string | null;
}

function deterministicDevMsOid(email: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`xectec-ms-common:${email.toLowerCase()}`)
    .digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export async function POST(request: Request) {
  const cfg = getServerNodeConfig();

  let input: ResolveBody;
  try {
    input = (await request.json()) as ResolveBody;
  } catch {
    return NextResponse.json(
      { code: "invalid_json", detail: "Request body must be valid JSON." },
      { status: 400 }
    );
  }

  const email = (input.email || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return NextResponse.json(
      { code: "invalid_email", detail: "Enter a valid Microsoft account email." },
      { status: 422 }
    );
  }

  const msOid = (input.msOid || "").trim() || deterministicDevMsOid(email);
  const msTid =
    (input.msTid || "").trim() ||
    (email.endsWith("@gmail.com") ||
    email.endsWith("@hotmail.com") ||
    email.endsWith("@outlook.com")
      ? "9188040d-6c67-4c5b-b112-36a304b66dad" // Standard Microsoft MSA consumer tenant ID
      : "common-org-tenant");

  const payload = {
    email,
    msOid,
    msTid,
    fullName: (input.fullName || "").trim() || undefined,
    appNodeCode: cfg.nodeCode,
    workspaceId: input.workspaceId || undefined,
  };
  const rawBody = JSON.stringify(payload);
  const headers = buildSignedBridgeHeaders(rawBody);
  const startTotal = Date.now();
  const startCp = Date.now();

  let cpRes: Response;
  try {
    cpRes = await fetch(`${cfg.controlPlaneUrl}/api/v1/dp/auth/resolve`, {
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
      path: "/api/v1/dp/auth/resolve",
      statusCode: 502,
      durationMs: Math.max(1, Date.now() - startCp),
      summary: `Control Plane unreachable while resolving ${email}`,
      detail: `node=${cfg.nodeCode}`,
    });
    return NextResponse.json(
      {
        code: "control_plane_unreachable",
        detail: `Unable to reach Control Plane at ${cfg.controlPlaneUrl}. Verify the API is running.`,
      },
      { status: 502 }
    );
  }
  const cpMs = Math.max(1, Date.now() - startCp);

  const cpJson = (await cpRes.json().catch(() => ({}))) as ControlPlaneResolveResponse & {
    detail?: string;
    code?: string;
  };

  if (!cpRes.ok) {
    recordApiActivity({
      direction: "node->cp",
      method: "POST",
      path: "/api/v1/dp/auth/resolve",
      statusCode: cpRes.status,
      durationMs: cpMs,
      summary: `Control Plane rejected resolve for ${email}: ${cpJson.detail || cpJson.code || "HTTP error"}`,
      detail: `node=${cfg.nodeCode}`,
    });
    recordBridgeEvent({
      direction: "outbound",
      endpoint: "POST /api/v1/dp/auth/resolve",
      eventType: "dp.auth.resolve",
      workspaceId: input.workspaceId ?? null,
      status: "rejected",
      summary: `Control Plane HTTP ${cpRes.status}: ${cpJson.detail || "Resolve failed"}`,
    });
    return NextResponse.json(
      {
        code: cpJson.code || "resolve_failed",
        detail: cpJson.detail || `Control Plane returned HTTP ${cpRes.status}.`,
      },
      { status: cpRes.status }
    );
  }

  // Case 1: Blocked (NO_WORKSPACE, WRONG_NODE, WORKSPACE_PENDING_PAYMENT, WORKSPACE_SUSPENDED, USER_SUSPENDED)
  if (!cpJson.allowed) {
    recordApiActivity({
      direction: "node->cp",
      method: "POST",
      path: "/api/v1/dp/auth/resolve",
      statusCode: 200,
      durationMs: cpMs,
      summary: `Control Plane blocked login for ${email} (${cpJson.reason || "denied"})`,
      detail: cpJson.redirectUrl ? `redirect=${cpJson.redirectUrl}` : `node=${cfg.nodeCode}`,
    });
    recordBridgeEvent({
      direction: "outbound",
      endpoint: "POST /api/v1/dp/auth/resolve",
      eventType: "dp.auth.resolve",
      workspaceId: cpJson.workspaceId ?? null,
      status: "ok",
      summary: `Denied login for ${email} -> ${cpJson.reason}${cpJson.redirectUrl ? ` (redirect ${cpJson.redirectUrl})` : ""}.`,
    });
    return NextResponse.json({
      ...cpJson,
      nodeCode: cfg.nodeCode,
      nodeLabel: cfg.nodeLabel,
      localPeerNodeUrl: cfg.peerNodeUrl || null,
    });
  }

  // Case 2: Multi-workspace picker
  if (cpJson.requiresWorkspaceSelection) {
    recordApiActivity({
      direction: "node->cp",
      method: "POST",
      path: "/api/v1/dp/auth/resolve",
      statusCode: 200,
      durationMs: cpMs,
      summary: `Returned ${cpJson.workspaces?.length ?? 0} workspaces for ${email} to choose from`,
      detail: `node=${cfg.nodeCode}`,
    });
    recordBridgeEvent({
      direction: "outbound",
      endpoint: "POST /api/v1/dp/auth/resolve",
      eventType: "dp.auth.resolve",
      workspaceId: null,
      status: "ok",
      summary: `Multi-workspace choice returned for ${email} (${cpJson.workspaces?.length ?? 0} orgs).`,
    });
    return NextResponse.json({
      ...cpJson,
      msOid,
      msTid,
      nodeCode: cfg.nodeCode,
      nodeLabel: cfg.nodeLabel,
    });
  }

  // Case 3: Allowed -> verify Ed25519 capability token offline before establishing workspace session!
  if (!cpJson.capabilityToken || !cpJson.workspaceId || !cpJson.userId) {
    recordApiActivity({
      direction: "node->cp",
      method: "POST",
      path: "/api/v1/dp/auth/resolve",
      statusCode: 502,
      durationMs: cpMs,
      summary: `Incomplete resolve payload for ${email} (missing capabilityToken)`,
    });
    return NextResponse.json(
      {
        code: "incomplete_resolve_response",
        detail: "Control Plane allowed login without capabilityToken or workspaceId.",
      },
      { status: 502 }
    );
  }

  const jwtCheck = await verifyEntitlementJwtOffline(cpJson.capabilityToken);
  if (!jwtCheck.valid) {
    recordApiActivity({
      direction: "browser->node",
      method: "POST",
      path: "/api/auth/resolve",
      statusCode: 502,
      durationMs: Math.max(1, Date.now() - startTotal),
      summary: `Ed25519 offline signature check failed for ${email}: ${jwtCheck.error}`,
    });
    recordBridgeEvent({
      direction: "outbound",
      endpoint: "POST /api/v1/dp/auth/resolve",
      eventType: "dp.auth.resolve",
      workspaceId: cpJson.workspaceId,
      status: "rejected",
      summary: `Ed25519 JWT offline verification failed: ${jwtCheck.error}`,
    });
    return NextResponse.json(
      {
        code: "ed25519_verification_failed",
        detail: jwtCheck.error,
      },
      { status: 502 }
    );
  }

  const applied = applyVerifiedEntitlementSnapshot({
    claims: jwtCheck.claims,
    capabilityToken: cpJson.capabilityToken,
    organizationName: cpJson.organizationName ?? undefined,
  });

  syncWorkspaceUser({
    workspaceId: cpJson.workspaceId,
    userId: cpJson.userId,
    email: cpJson.email || email,
    msOid,
    fullName: cpJson.fullName || input.fullName || email,
    role: cpJson.memberRole || "member",
    isActive: true,
  });

  const cookieVal = encodeWorkspaceSession({
    workspaceId: cpJson.workspaceId,
    organizationName: applied.tenant.organizationName,
    userId: cpJson.userId,
    email: cpJson.email || email,
    fullName: cpJson.fullName || input.fullName || email,
    msOid,
    memberRole: cpJson.memberRole || "member",
    nodeCode: cfg.nodeCode,
  });

  recordApiActivity({
    direction: "node->cp",
    method: "POST",
    path: "/api/v1/dp/auth/resolve",
    statusCode: 200,
    durationMs: cpMs,
    summary: `Resolved ${email} -> ${applied.tenant.organizationName} (${applied.tenant.planCode.toUpperCase()} v${applied.tenant.snapshotVersion})`,
    detail: `Ed25519 verified · jwksCacheHit=${jwtCheck.cacheHit}`,
  });
  recordApiActivity({
    direction: "browser->node",
    method: "POST",
    path: "/api/auth/resolve",
    statusCode: 200,
    durationMs: Math.max(1, Date.now() - startTotal),
    summary: `Signed in ${email} & established HttpOnly workspace session`,
    detail: `workspace=${cpJson.workspaceId.slice(0, 8)} · role=${cpJson.memberRole || "member"}`,
  });

  recordBridgeEvent({
    direction: "outbound",
    endpoint: "POST /api/v1/dp/auth/resolve",
    eventType: "dp.auth.resolve",
    workspaceId: cpJson.workspaceId,
    status: "ok",
    summary: `Allowed ${email} on ${cfg.nodeCode} (${applied.tenant.planCode} v${applied.tenant.snapshotVersion}, Ed25519 verified, jwksCacheHit=${jwtCheck.cacheHit}).`,
  });

  const response = NextResponse.json({
    allowed: true,
    nodeCode: cfg.nodeCode,
    nodeLabel: cfg.nodeLabel,
    workspaceId: cpJson.workspaceId,
    organizationName: applied.tenant.organizationName,
    userId: cpJson.userId,
    email: cpJson.email || email,
    fullName: cpJson.fullName || input.fullName || email,
    memberRole: cpJson.memberRole || "member",
    tenant: applied.tenant,
    jwtVerification: {
      verifiedOffline: true,
      alg: jwtCheck.header.alg,
      kid: jwtCheck.header.kid,
      jwksCacheHit: jwtCheck.cacheHit,
      claims: jwtCheck.claims,
    },
  });

  const opts = getSessionCookieOptions();
  response.cookies.set(opts.name, cookieVal, {
    httpOnly: opts.httpOnly,
    sameSite: opts.sameSite,
    secure: opts.secure,
    path: opts.path,
    maxAge: opts.maxAge,
  });

  return response;
}
