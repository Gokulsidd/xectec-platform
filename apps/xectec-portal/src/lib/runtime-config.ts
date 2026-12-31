"use client";

export interface RuntimeServiceConfig {
  baseUrl?: string;
  proxyPrefix?: string;
  endpoints?: Record<string, Record<string, string> | string>;
}

export interface RuntimeConfig {
  runtime?: {
    requestTimeoutMs?: number;
    idleTimeoutMinutes?: number;
  };
  services?: Record<string, RuntimeServiceConfig>;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

let cachedConfig: RuntimeConfig | null = null;
let inFlightPromise: Promise<RuntimeConfig> | null = null;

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

function warnOnConfigIssues(cfg: RuntimeConfig): void {
  const baseUrl = cfg.services?.controlPlane?.baseUrl;
  if (!baseUrl) {
    console.warn("[runtime-config] Missing services.controlPlane.baseUrl in public/config.json");
  } else if (baseUrl.includes("REPLACE_")) {
    console.warn(
      `[runtime-config] public/config.json contains placeholder URL (${baseUrl}). Update it before production use.`
    );
  }
}

/**
 * Fetches `/config.json` at runtime with `cache: "no-store"` (matching DocumentWorkspace-dev).
 * - Coalesces simultaneous startup requests via `inFlightPromise`.
 * - Edit `public/config.json` on IIS without rebuilding.
 */
export async function loadRuntimeConfig(options?: {
  forceRefresh?: boolean;
}): Promise<RuntimeConfig> {
  const forceRefresh = options?.forceRefresh === true;

  if (!forceRefresh && cachedConfig) {
    return cachedConfig;
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const res = await fetch("/config.json", {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) {
        console.warn(`[runtime-config] Failed to load config.json (HTTP ${res.status}); using defaults.`);
        cachedConfig = cachedConfig ?? {};
        return cachedConfig;
      }
      const raw = await res.json();
      const sanitized = sanitizeJson(raw);
      if (sanitized && typeof sanitized === "object") {
        const cfg = sanitized as RuntimeConfig;
        warnOnConfigIssues(cfg);
        cachedConfig = cfg;
        return cfg;
      }
      cachedConfig = cachedConfig ?? {};
      return cachedConfig;
    } catch {
      console.warn("[runtime-config] Unable to fetch config.json; using defaults.");
      cachedConfig = cachedConfig ?? {};
      return cachedConfig;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

export function getRuntimeConfig(): RuntimeConfig {
  return cachedConfig ?? {};
}

export function getServiceBaseUrl(serviceKey: string, fallback = ""): string {
  const raw = getRuntimeConfig().services?.[serviceKey]?.baseUrl;
  return typeof raw === "string" && raw.trim() && !raw.includes("REPLACE_")
    ? raw.trim().replace(/\/+$/, "")
    : fallback;
}

export function getServiceProxyPrefix(serviceKey: string, fallback = "/api/cp"): string {
  const raw = getRuntimeConfig().services?.[serviceKey]?.proxyPrefix;
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  const trimmed = raw.trim().replace(/\/+$/, "");
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export function getServiceEndpoint(
  serviceKey: string,
  categoryKey: string,
  endpointKey: string,
  fallback = ""
): string {
  const endpoints = getRuntimeConfig().services?.[serviceKey]?.endpoints;
  const category = endpoints?.[categoryKey];
  if (category && typeof category === "object") {
    const val = category[endpointKey];
    if (typeof val === "string" && val.trim()) {
      return val.trim().startsWith("/") ? val.trim() : `/${val.trim()}`;
    }
  }
  const direct = endpoints?.[endpointKey];
  if (typeof direct === "string" && direct.trim()) {
    return direct.trim().startsWith("/") ? direct.trim() : `/${direct.trim()}`;
  }
  return fallback;
}

export function interpolateEndpoint(
  template: string,
  params: Record<string, string>
): string {
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (_, key: string) => {
    const value = params[key];
    return value !== undefined ? value : "";
  });
}

export function getRuntimeTimeoutMs(fallback = 25_000): number {
  const val = getRuntimeConfig().runtime?.requestTimeoutMs;
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : fallback;
}

export function getRuntimeIdleTimeoutMs(fallbackMinutes = 30): number {
  const val = getRuntimeConfig().runtime?.idleTimeoutMinutes;
  const mins =
    typeof val === "number" && Number.isFinite(val) && val > 0 ? val : fallbackMinutes;
  return mins * 60 * 1000;
}
