import crypto from "node:crypto";
import { getServerNodeConfig } from "./node-config";

const REPLAY_WINDOW_SECONDS = 300;

/**
 * Compute HMAC-SHA256 matching xectec-control-plane's `sign_bridge_payload`:
 * HMAC_SHA256(secret, `${timestampStr}.${rawBody}`) -> lowercase hex digest.
 */
export function signBridgePayload(
  timestampStr: string,
  rawBody: Buffer | string,
  secretOverride?: string
): string {
  const secret = secretOverride ?? getServerNodeConfig().bridgeHmacSecret;
  const bodyBuf = Buffer.isBuffer(rawBody)
    ? rawBody
    : Buffer.from(rawBody, "utf8");
  const prefix = Buffer.from(`${timestampStr}.`, "utf8");
  return crypto
    .createHmac("sha256", Buffer.from(secret, "utf8"))
    .update(Buffer.concat([prefix, bodyBuf]))
    .digest("hex");
}

export function buildSignedBridgeHeaders(rawBody: Buffer | string): Record<string, string> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signBridgePayload(timestamp, rawBody);
  return {
    "Content-Type": "application/json",
    "X-XecTec-Timestamp": timestamp,
    "X-XecTec-Signature": signature,
  };
}

export function verifyBridgeSignature(
  timestampStr: string,
  rawBody: Buffer,
  receivedHex: string,
  secretOverride?: string
): boolean {
  const expectedHex = signBridgePayload(timestampStr, rawBody, secretOverride);
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const receivedBuf = Buffer.from(receivedHex.trim().toLowerCase(), "utf8");
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

export type InboundBridgeVerification<T = Record<string, unknown>> =
  | {
      ok: true;
      rawBody: Buffer;
      body: T;
      timestamp: number;
      idempotencyKey: string | null;
      eventType: string | null;
    }
  | {
      ok: false;
      status: number;
      code: string;
      detail: string;
    };

/**
 * Verifies inbound Control Plane -> App Workspace webhook requests on `/cp-bridge/v1/*`.
 * Enforces mandatory HMAC headers, 5-minute replay window, constant-time compare, and JSON parsing.
 */
export async function verifyInboundBridgeRequest<
  T = Record<string, unknown>,
>(request: Request): Promise<InboundBridgeVerification<T>> {
  const timestampHeader = request.headers.get("x-xectec-timestamp");
  const signatureHeader = request.headers.get("x-xectec-signature");
  const idempotencyKey = request.headers.get("idempotency-key");
  const eventType = request.headers.get("x-xectec-event");

  if (!timestampHeader || !signatureHeader) {
    return {
      ok: false,
      status: 401,
      code: "bridge_signature_missing",
      detail: "Missing X-XecTec-Timestamp or X-XecTec-Signature headers.",
    };
  }

  const tsNum = Number(timestampHeader);
  if (!Number.isInteger(tsNum)) {
    return {
      ok: false,
      status: 401,
      code: "bridge_timestamp_invalid",
      detail: "X-XecTec-Timestamp must be an integer Unix timestamp.",
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > REPLAY_WINDOW_SECONDS) {
    return {
      ok: false,
      status: 401,
      code: "bridge_timestamp_expired",
      detail: "Webhook timestamp is outside the 5-minute replay window.",
    };
  }

  const rawBody = Buffer.from(await request.arrayBuffer());
  if (!verifyBridgeSignature(timestampHeader, rawBody, signatureHeader)) {
    return {
      ok: false,
      status: 401,
      code: "bridge_signature_invalid",
      detail: "HMAC-SHA256 signature verification failed.",
    };
  }

  try {
    const parsed = JSON.parse(rawBody.toString("utf8")) as T;
    return {
      ok: true,
      rawBody,
      body: parsed,
      timestamp: tsNum,
      idempotencyKey,
      eventType,
    };
  } catch {
    return {
      ok: false,
      status: 400,
      code: "invalid_json_body",
      detail: "Request body is not valid JSON.",
    };
  }
}
