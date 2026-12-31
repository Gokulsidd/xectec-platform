import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  getServerControlPlaneBaseUrl,
  getServerControlPlaneEndpoint,
} from "./server-runtime-config";
import type {
  CurrencyCode,
  LoadedCatalogResult,
  PlanCatalog,
} from "./catalog-types";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const VALID_CURRENCIES = new Set<CurrencyCode>(["THB", "INR", "USD"]);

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

function isValidHttpUrl(raw: string | undefined): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function isValidCatalog(data: unknown): data is PlanCatalog {
  if (!data || typeof data !== "object") return false;
  const candidate = data as Partial<PlanCatalog>;
  return (
    Array.isArray(candidate.plans) &&
    candidate.plans.length > 0 &&
    Array.isArray(candidate.matrixCategories) &&
    Boolean(candidate.currency?.symbol)
  );
}

export function normalizeCurrency(raw?: string | null): CurrencyCode {
  const upper = (raw ?? "THB").trim().toUpperCase() as CurrencyCode;
  return VALID_CURRENCIES.has(upper) ? upper : "THB";
}

async function fetchCatalogFromControlPlane(
  apiBaseUrl: string,
  currency: CurrencyCode
): Promise<PlanCatalog | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);

  try {
    const catalogPath = getServerControlPlaneEndpoint(
      "catalog",
      "publicCatalog",
      "/api/v1/public/catalog"
    );
    const endpoint = `${apiBaseUrl.replace(/\/+$/, "")}${catalogPath}?currency=${encodeURIComponent(currency)}`;
    const res = await fetch(endpoint, {
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
    });
    if (!res.ok) return null;
    const raw = await res.json();
    const cleaned = sanitizeJson(raw);
    return isValidCatalog(cleaned) ? cleaned : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function readFallbackSnapshot(): Promise<PlanCatalog> {
  const filePath = path.join(process.cwd(), "config", "fallback-catalog.json");
  const rawText = await readFile(filePath, "utf-8");
  const parsed = sanitizeJson(JSON.parse(rawText));
  if (!isValidCatalog(parsed)) {
    throw new Error("Fallback catalog snapshot is malformed.");
  }
  return parsed;
}

/**
 * Loads the live pricing & feature catalog from xectec-control-plane DB
 * (/api/v1/public/catalog?currency=THB|INR|USD) with zero-downtime fallback snapshot.
 */
export async function getPlanCatalog(
  requestedCurrency?: string | null
): Promise<LoadedCatalogResult> {
  const currency = normalizeCurrency(requestedCurrency);
  const apiUrl = getServerControlPlaneBaseUrl();

  if (isValidHttpUrl(apiUrl)) {
    const liveCatalog = await fetchCatalogFromControlPlane(apiUrl, currency);
    if (liveCatalog) {
      return {
        catalog: liveCatalog,
        source: "control-plane-db",
        loadedAt: new Date().toISOString(),
      };
    }
  }

  const fallback = await readFallbackSnapshot();
  return {
    catalog: fallback,
    source: "fallback-snapshot",
    loadedAt: new Date().toISOString(),
  };
}
