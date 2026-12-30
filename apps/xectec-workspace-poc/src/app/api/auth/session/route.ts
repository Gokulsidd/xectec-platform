import { NextResponse } from "next/server";
import { verifyEntitlementJwtOffline } from "@/lib/ed25519-verifier";
import { getServerNodeConfig } from "@/lib/node-config";
import { getSessionCookieOptions, readWorkspaceSession } from "@/lib/session";
import {
  ensureUsageRecord,
  getTenant,
  isUserRevoked,
  isWorkspaceRevoked,
  recordApiActivity,
} from "@/lib/workspace-store";

export async function GET() {
  const cfg = getServerNodeConfig();
  const session = await readWorkspaceSession();

  const nodeMeta = {
    nodeCode: cfg.nodeCode,
    nodeLabel: cfg.nodeLabel,
    portalUrl: cfg.portalUrl,
    peerNodeUrl: cfg.peerNodeUrl || null,
    controlPlaneUrl: cfg.controlPlaneUrl,
  };

  if (!session) {
    return NextResponse.json(
      { authenticated: false, node: nodeMeta },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  }

  const tenant = getTenant(session.workspaceId);
  const usage = ensureUsageRecord(session.workspaceId);
  const userRevoked = isUserRevoked(session.workspaceId, session.userId);
  const workspaceRevoked = isWorkspaceRevoked(session.workspaceId);

  let decodedClaims = null;
  let jwtMeta = null;
  if (tenant?.capabilityToken) {
    const check = await verifyEntitlementJwtOffline(tenant.capabilityToken);
    if (check.valid) {
      decodedClaims = check.claims;
      jwtMeta = {
        verifiedOffline: true,
        alg: check.header.alg,
        kid: check.header.kid,
        cacheHit: check.cacheHit,
        cacheAgeSeconds: check.cacheAgeSeconds,
      };
    } else {
      jwtMeta = {
        verifiedOffline: false,
        error: check.error,
      };
    }
  }

  return NextResponse.json(
    {
      authenticated: true,
      node: nodeMeta,
      session,
      tenant,
      usage,
      revocation: {
        userRevoked,
        workspaceRevoked,
      },
      jwtMeta,
      decodedClaims,
    },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
  );
}

export async function DELETE() {
  const session = await readWorkspaceSession();
  const opts = getSessionCookieOptions();
  recordApiActivity({
    direction: "browser->node",
    method: "DELETE",
    path: "/api/auth/session",
    statusCode: 200,
    durationMs: 1,
    summary: session
      ? `Signed out ${session.email} & cleared workspace cookie`
      : "Cleared workspace session cookie",
  });
  const res = NextResponse.json({ status: "signed_out" });
  res.cookies.set(opts.name, "", {
    httpOnly: opts.httpOnly,
    sameSite: opts.sameSite,
    secure: opts.secure,
    path: opts.path,
    maxAge: 0,
  });
  return res;
}
