import { NextResponse } from "next/server";
import { getJwksCacheStatus } from "@/lib/ed25519-verifier";
import { getServerNodeConfig } from "@/lib/node-config";
import { clearNodeLogs, getInspectorSnapshot } from "@/lib/workspace-store";

export async function GET() {
  const cfg = getServerNodeConfig();
  return NextResponse.json(
    {
      node: {
        nodeCode: cfg.nodeCode,
        nodeLabel: cfg.nodeLabel,
        controlPlaneUrl: cfg.controlPlaneUrl,
        portalUrl: cfg.portalUrl,
      },
      jwks: getJwksCacheStatus(),
      state: getInspectorSnapshot(),
    },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
  );
}

export async function DELETE() {
  const cleared = clearNodeLogs();
  return NextResponse.json(
    { status: "cleared", ...cleared },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
  );
}
