"use client";

import { AdminApiError, normalizeAdminError } from "@/lib/admin-error";
import {
  getRuntimeTimeoutMs,
  getServiceProxyPrefix,
  loadRuntimeConfig,
} from "@/lib/runtime-config";
import {
  broadcastAdminSessionEvent,
  runAdminCleanups,
} from "@/lib/admin-session-sync";

const DEFAULT_PROXY_PREFIX = "/api/cp";
const DEFAULT_TIMEOUT_MS = 30_000;

export interface AdminRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  idempotencyKey?: string;
}

export async function adminFetch<T>(
  path: string | (() => string),
  options: AdminRequestOptions = {}
): Promise<T> {
  const { method = "GET", body, idempotencyKey } = options;
  await loadRuntimeConfig();
  const proxyPrefix = getServiceProxyPrefix("controlPlane", DEFAULT_PROXY_PREFIX);
  const timeoutMs = getRuntimeTimeoutMs(DEFAULT_TIMEOUT_MS);
  const rawPath = typeof path === "function" ? path() : path;
  const cleanPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const url = `${proxyPrefix}${cleanPath}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-Requested-With": "XMLHttpRequest",
  };
  if (body !== undefined && !isFormData) {
    headers["Content-Type"] = "application/json";
  }
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? (body as FormData)
            : JSON.stringify(body),
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timer);
    throw normalizeAdminError(0, null);
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 401 && !cleanPath.includes("/admin/auth/login")) {
    runAdminCleanups();
    broadcastAdminSessionEvent("SESSION_EXPIRED");
  }

  if (res.status === 204) return undefined as unknown as T;

  const contentType = res.headers.get("content-type") ?? "";
  const parsed = contentType.includes("json")
    ? await res.json().catch(() => null)
    : null;

  if (!res.ok) {
    throw normalizeAdminError(res.status, parsed);
  }
  return parsed as T;
}

export function encodeSegment(val: string): string {
  const cleaned = val.trim();
  if (!cleaned || cleaned === "." || cleaned === ".." || cleaned.includes("/")) {
    throw new AdminApiError({
      status: 400,
      code: "invalid_segment",
      title: "Invalid ID",
      message: "Invalid resource identifier.",
    });
  }
  return encodeURIComponent(cleaned);
}
