import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getServerNodeConfig } from "./node-config";

export interface WorkspaceSession {
  workspaceId: string;
  organizationName: string;
  userId: string;
  email: string;
  fullName: string;
  msOid: string;
  memberRole: string;
  nodeCode: string;
  issuedAt: number;
  expiresAt: number;
}

const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours

function signPayload(payloadB64: string, secret: string): string {
  return crypto
    .createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(payloadB64)
    .digest("base64url");
}

export function encodeWorkspaceSession(
  input: Omit<WorkspaceSession, "issuedAt" | "expiresAt">
): string {
  const { sessionSecret } = getServerNodeConfig();
  const now = Math.floor(Date.now() / 1000);
  const session: WorkspaceSession = {
    ...input,
    issuedAt: now,
    expiresAt: now + SESSION_TTL_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(session), "utf8").toString(
    "base64url"
  );
  const sig = signPayload(payloadB64, sessionSecret);
  return `${payloadB64}.${sig}`;
}

export function decodeWorkspaceSession(raw: string): WorkspaceSession | null {
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const { sessionSecret, nodeCode } = getServerNodeConfig();

  const expected = signPayload(payloadB64, sessionSecret);
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(sig, "utf8");
  if (
    expectedBuf.length !== receivedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, receivedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as WorkspaceSession;
    const now = Math.floor(Date.now() / 1000);
    if (parsed.expiresAt <= now) return null;
    if (parsed.nodeCode !== nodeCode) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function readWorkspaceSession(): Promise<WorkspaceSession | null> {
  const { cookieName } = getServerNodeConfig();
  const store = await cookies();
  const raw = store.get(cookieName)?.value;
  if (!raw) return null;
  return decodeWorkspaceSession(raw);
}

export function getSessionCookieOptions() {
  const { cookieName, isProduction } = getServerNodeConfig();
  return {
    name: cookieName,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProduction,
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
