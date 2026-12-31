import fs from "node:fs";
import path from "node:path";

interface ServerRuntimeConfig {
  services?: {
    controlPlane?: {
      baseUrl?: string;
      proxyPrefix?: string;
      endpoints?: Record<string, Record<string, string> | string>;
    };
  };
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

let cachedPath: string | null = null;
let cachedMtimeMs = -1;
let cachedConfig: ServerRuntimeConfig | null = null;

function sanitizeJson<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJson(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!FORBIDDEN_KEYS.has(k)) {
        clean[k] = sanitizeJson(v);
      }
    }
    return clean as T;
  }
  return value;
}

function resolveConfigPath(): string | null {
  const candidates = [
    path.join(process.cwd(), "public", "config.json"),
    path.join(process.cwd(), "apps", "xectec-portal", "public", "config.json"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function isValidHttpBaseUrl(raw: string | undefined): raw is string {
  if (!raw || typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes("REPLACE_")) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Reads `public/config.json` from disk on the server, auto-reloading whenever
 * its mtime changes.
 */
export function readServerRuntimeConfig(): ServerRuntimeConfig {
  const filePath = resolveConfigPath();
  if (!filePath) return {};

  try {
    const stat = fs.statSync(filePath);
    if (cachedPath === filePath && cachedMtimeMs === stat.mtimeMs && cachedConfig) {
      return cachedConfig;
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = sanitizeJson(JSON.parse(raw));
    if (parsed && typeof parsed === "object") {
      cachedPath = filePath;
      cachedMtimeMs = stat.mtimeMs;
      cachedConfig = parsed as ServerRuntimeConfig;
      return cachedConfig;
    }
  } catch (err) {
    console.warn("[server-runtime-config] Failed to read public/config.json:", err);
  }
  return cachedConfig ?? {};
}

/**
 * Resolves the Control Plane base URL.
 *
 * Precedence:
 *  1. `process.env.CONTROL_PLANE_INTERNAL_URL`
 *  2. `process.env.CONTROL_PLANE_API_URL`
 *  3. `public/config.json` -> `services.controlPlane.baseUrl`
 *  4. `http://localhost:8000`
 */
export function getServerControlPlaneBaseUrl(): string {
  const fromEnv =
    process.env.CONTROL_PLANE_INTERNAL_URL || process.env.CONTROL_PLANE_API_URL;
  if (isValidHttpBaseUrl(fromEnv)) {
    return fromEnv.trim().replace(/\/+$/, "");
  }

  const fromFile = readServerRuntimeConfig().services?.controlPlane?.baseUrl;
  if (isValidHttpBaseUrl(fromFile)) {
    return fromFile.trim().replace(/\/+$/, "");
  }

  return "http://localhost:8000";
}

export function getServerControlPlaneEndpoint(
  categoryKey: string,
  endpointKey: string,
  fallback: string
): string {
  const endpoints = readServerRuntimeConfig().services?.controlPlane?.endpoints;
  const category = endpoints?.[categoryKey];
  if (category && typeof category === "object") {
    const val = category[endpointKey];
    if (typeof val === "string" && val.trim()) {
      return val.trim().startsWith("/") ? val.trim() : `/${val.trim()}`;
    }
  }
  return fallback;
}
