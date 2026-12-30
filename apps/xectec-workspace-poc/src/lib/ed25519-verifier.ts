import crypto from "node:crypto";
import { getServerNodeConfig } from "./node-config";

export interface Ed25519Jwk {
  kty: "OKP";
  crv: "Ed25519";
  alg?: string;
  use?: string;
  kid: string;
  x: string;
}

export interface EntitlementJwtClaims {
  iss: string;
  sub: string;
  iat: number;
  exp: number;
  workspace_id: string;
  org_id: string;
  plan_code: string;
  plan_version: number;
  snapshot_version: number;
  status: string;
  read_only_mode: boolean;
  seat_limit: number;
  storage_quota_bytes: number;
  features: Record<string, boolean>;
  trial_ends_at?: string | null;
  period_end_at?: string | null;
}

interface JwksCacheEntry {
  fetchedAtMs: number;
  sourceUrl: string;
  keysByKid: Map<string, { jwk: Ed25519Jwk; keyObject: crypto.KeyObject }>;
}

const JWKS_TTL_MS = 60 * 60 * 1000; // 1 hour offline cache
const CLOCK_SKEW_SECONDS = 30;

declare global {
  var __XECTEC_JWKS_CACHE__: JwksCacheEntry | undefined;
}

async function fetchAndCacheJwks(): Promise<JwksCacheEntry> {
  const { controlPlaneUrl } = getServerNodeConfig();
  const sourceUrl = `${controlPlaneUrl}/.well-known/jwks.json`;

  const res = await fetch(sourceUrl, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    throw new Error(`Unable to fetch Control Plane JWKS (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as { keys?: Ed25519Jwk[] };
  const keysByKid = new Map<
    string,
    { jwk: Ed25519Jwk; keyObject: crypto.KeyObject }
  >();

  for (const jwk of data.keys ?? []) {
    if (jwk.kty === "OKP" && jwk.crv === "Ed25519" && jwk.kid && jwk.x) {
      const keyObject = crypto.createPublicKey({
        key: { kty: "OKP", crv: "Ed25519", x: jwk.x },
        format: "jwk",
      });
      keysByKid.set(jwk.kid, { jwk, keyObject });
    }
  }

  if (keysByKid.size === 0) {
    throw new Error("Control Plane JWKS returned zero valid Ed25519 public keys.");
  }

  const entry: JwksCacheEntry = {
    fetchedAtMs: Date.now(),
    sourceUrl,
    keysByKid,
  };
  globalThis.__XECTEC_JWKS_CACHE__ = entry;
  return entry;
}

async function resolvePublicKey(
  kid: string
): Promise<{
  keyObject: crypto.KeyObject;
  cacheHit: boolean;
  cacheAgeSeconds: number;
}> {
  let cache = globalThis.__XECTEC_JWKS_CACHE__;
  const now = Date.now();
  const isFresh = cache && now - cache.fetchedAtMs < JWKS_TTL_MS;

  if (isFresh && cache && cache.keysByKid.has(kid)) {
    return {
      keyObject: cache.keysByKid.get(kid)!.keyObject,
      cacheHit: true,
      cacheAgeSeconds: Math.floor((now - cache.fetchedAtMs) / 1000),
    };
  }

  // Either cache cold/expired or unknown kid (key rotation) -> refresh once
  try {
    cache = await fetchAndCacheJwks();
  } catch (err) {
    // Offline fallback: if we still hold a stale cached key for this kid, allow offline verification
    if (cache && cache.keysByKid.has(kid)) {
      return {
        keyObject: cache.keysByKid.get(kid)!.keyObject,
        cacheHit: true,
        cacheAgeSeconds: Math.floor((now - cache.fetchedAtMs) / 1000),
      };
    }
    throw err;
  }

  const entry = cache.keysByKid.get(kid);
  if (!entry) {
    throw new Error(`Unknown Ed25519 signing key id (kid='${kid}').`);
  }

  return {
    keyObject: entry.keyObject,
    cacheHit: false,
    cacheAgeSeconds: 0,
  };
}

export type VerifyEntitlementResult =
  | {
      valid: true;
      header: { alg: string; kid: string; typ?: string };
      claims: EntitlementJwtClaims;
      cacheHit: boolean;
      cacheAgeSeconds: number;
    }
  | {
      valid: false;
      error: string;
    };

/**
 * Verifies an Ed25519 (EdDSA) Entitlement Capability JWT locally using the cached Control Plane JWKS.
 * Enforces strict algorithm pinning (`EdDSA`), issuer match, and expiration checks.
 */
export async function verifyEntitlementJwtOffline(
  token: string
): Promise<VerifyEntitlementResult> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return { valid: false, error: "Malformed JWT: expected 3 dot-separated segments." };
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: string; kid?: string; typ?: string };
  let claims: EntitlementJwtClaims;

  try {
    header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
    claims = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return { valid: false, error: "Unable to decode JWT header or payload JSON." };
  }

  if (header.alg !== "EdDSA") {
    return {
      valid: false,
      error: `Rejected algorithm '${header.alg ?? "none"}': only EdDSA (Ed25519) is permitted.`,
    };
  }
  if (!header.kid) {
    return { valid: false, error: "JWT header is missing required 'kid' claim." };
  }

  let resolved: Awaited<ReturnType<typeof resolvePublicKey>>;
  try {
    resolved = await resolvePublicKey(header.kid);
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : "Failed to resolve Ed25519 public key.",
    };
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
  const signatureBytes = Buffer.from(sigB64, "base64url");
  let verified = crypto.verify(null, signingInput, resolved.keyObject, signatureBytes);

  // If verification failed against a cached public key (e.g. key rotated under the same kid),
  // refresh JWKS once and retry before failing.
  if (!verified && resolved.cacheHit) {
    try {
      const freshCache = await fetchAndCacheJwks();
      const freshEntry = freshCache.keysByKid.get(header.kid);
      if (freshEntry) {
        verified = crypto.verify(null, signingInput, freshEntry.keyObject, signatureBytes);
        if (verified) {
          resolved = {
            keyObject: freshEntry.keyObject,
            cacheHit: false,
            cacheAgeSeconds: 0,
          };
        }
      }
    } catch {
      // Keep original verification failure
    }
  }

  if (!verified) {
    return { valid: false, error: "Ed25519 cryptographic signature check failed." };
  }

  const { controlPlaneIssuer } = getServerNodeConfig();
  if (claims.iss !== controlPlaneIssuer) {
    return {
      valid: false,
      error: `Issuer mismatch: expected '${controlPlaneIssuer}', received '${claims.iss}'.`,
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== "number" || claims.exp < nowSec - CLOCK_SKEW_SECONDS) {
    return { valid: false, error: "Entitlement capability token has expired." };
  }

  return {
    valid: true,
    header: { alg: header.alg, kid: header.kid, typ: header.typ },
    claims,
    cacheHit: resolved.cacheHit,
    cacheAgeSeconds: resolved.cacheAgeSeconds,
  };
}

export function getJwksCacheStatus() {
  const cache = globalThis.__XECTEC_JWKS_CACHE__;
  if (!cache) {
    return {
      loaded: false,
      sourceUrl: `${getServerNodeConfig().controlPlaneUrl}/.well-known/jwks.json`,
      fetchedAt: null as string | null,
      ageSeconds: null as number | null,
      kids: [] as string[],
    };
  }
  return {
    loaded: true,
    sourceUrl: cache.sourceUrl,
    fetchedAt: new Date(cache.fetchedAtMs).toISOString(),
    ageSeconds: Math.floor((Date.now() - cache.fetchedAtMs) / 1000),
    kids: Array.from(cache.keysByKid.keys()),
  };
}
