export interface ServerNodeConfig {
  nodeCode: string;
  nodeLabel: string;
  controlPlaneUrl: string;
  controlPlaneIssuer: string;
  portalUrl: string;
  peerNodeUrl: string;
  bridgeHmacSecret: string;
  sessionSecret: string;
  cookieName: string;
  isProduction: boolean;
}

const DEV_BRIDGE_SECRET =
  "dev-bridge-hmac-secret-change-me-in-production-64-bytes-minimum";
const DEV_SESSION_SECRET =
  "dev-workspace-poc-session-secret-change-me-in-production-64-bytes";

export function getServerNodeConfig(): ServerNodeConfig {
  const isProduction = process.env.NODE_ENV === "production";
  const nodeCode = (
    process.env.XECTEC_NODE_CODE ||
    process.env.NEXT_PUBLIC_NODE_CODE ||
    "th-app-01"
  )
    .trim()
    .toLowerCase();

  const nodeLabel =
    process.env.XECTEC_NODE_LABEL ||
    process.env.NEXT_PUBLIC_NODE_LABEL ||
    (nodeCode === "th-app-02"
      ? "Thailand Node 2 (app2)"
      : nodeCode === "th-app-01"
        ? "Thailand Node 1 (app1)"
        : `App Node (${nodeCode})`);

  const controlPlaneUrl = (
    process.env.CONTROL_PLANE_API_URL || "http://localhost:8000"
  ).replace(/\/+$/, "");

  const controlPlaneIssuer = (
    process.env.CONTROL_PLANE_ISSUER || "xectec-control-plane"
  ).trim();

  const portalUrl = (
    process.env.NEXT_PUBLIC_PORTAL_URL || "http://localhost:3000"
  ).replace(/\/+$/, "");

  const peerNodeUrl = (
    process.env.NEXT_PUBLIC_PEER_NODE_URL ||
    (nodeCode === "th-app-01"
      ? "http://localhost:3012"
      : nodeCode === "th-app-02"
        ? "http://localhost:3011"
        : "")
  ).replace(/\/+$/, "");

  const bridgeHmacSecret = process.env.BRIDGE_HMAC_SECRET || DEV_BRIDGE_SECRET;
  const sessionSecret = process.env.WORKSPACE_SESSION_SECRET || DEV_SESSION_SECRET;

  if (isProduction) {
    if (bridgeHmacSecret === DEV_BRIDGE_SECRET || bridgeHmacSecret.length < 32) {
      throw new Error(
        "BRIDGE_HMAC_SECRET must be set to a strong >=32-char secret in production."
      );
    }
    if (sessionSecret === DEV_SESSION_SECRET || sessionSecret.length < 32) {
      throw new Error(
        "WORKSPACE_SESSION_SECRET must be set to a strong >=32-char secret in production."
      );
    }
  }

  const safeCookieSuffix = nodeCode.replace(/[^a-z0-9_]/g, "_");

  return {
    nodeCode,
    nodeLabel,
    controlPlaneUrl,
    controlPlaneIssuer,
    portalUrl,
    peerNodeUrl,
    bridgeHmacSecret,
    sessionSecret,
    cookieName: `xt_ws_poc_${safeCookieSuffix}`,
    isProduction,
  };
}
