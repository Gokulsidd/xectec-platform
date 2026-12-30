"use client";

import { normalizeApiError, PortalApiError } from "@/lib/api-error";
import { withApiPath } from "@/lib/base-path";
import {
  broadcastSessionEvent,
  runAllSessionCleanups,
} from "@/lib/session-sync";

const BASE_PREFIX = "/api/cp";
const DEFAULT_TIMEOUT_MS = 25_000;

let activeRefreshPromise: Promise<boolean> | null = null;

async function attemptSingleFlightRefresh(): Promise<boolean> {
  if (!activeRefreshPromise) {
    activeRefreshPromise = (async () => {
      try {
        const res = await fetch(withApiPath(`${BASE_PREFIX}/api/v1/auth/refresh`), {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: {
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        activeRefreshPromise = null;
      }
    })();
  }
  return activeRefreshPromise;
}

export interface PortalRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
  skipAuthRefresh?: boolean;
  timeoutMs?: number;
}

export async function portalFetch<T>(
  path: string,
  options: PortalRequestOptions = {}
): Promise<T> {
  const {
    method = "GET",
    body,
    idempotencyKey,
    signal,
    skipAuthRefresh = false,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = options;

  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const url = withApiPath(`${BASE_PREFIX}${cleanPath}`);

  const execute = async (attempt: number): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (signal) {
      signal.addEventListener("abort", () => controller.abort(), { once: true });
    }

    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }

    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      });
    } catch {
      clearTimeout(timer);
      throw normalizeApiError(0, null);
    } finally {
      clearTimeout(timer);
    }

    // Single-flight 401 refresh + retry once
    if (
      res.status === 401 &&
      !skipAuthRefresh &&
      attempt === 0 &&
      !cleanPath.includes("/auth/refresh") &&
      !cleanPath.includes("/auth/otp/") &&
      !cleanPath.includes("/auth/microsoft/")
    ) {
      const refreshed = await attemptSingleFlightRefresh();
      if (refreshed) {
        return execute(attempt + 1);
      }
      runAllSessionCleanups();
      broadcastSessionEvent("SESSION_EXPIRED");
    }

    // Bounded 429 retry for idempotent GET requests
    if (res.status === 429 && method === "GET" && attempt < 2) {
      const retryAfterSec = Math.min(
        5,
        Number.parseInt(res.headers.get("Retry-After") ?? "1", 10) || 1
      );
      await new Promise((r) => setTimeout(r, retryAfterSec * 1000));
      return execute(attempt + 1);
    }

    if (res.status === 204) {
      return undefined as unknown as T;
    }

    const contentType = res.headers.get("content-type") ?? "";
    const parsed = contentType.includes("json")
      ? await res.json().catch(() => null)
      : null;

    if (!res.ok) {
      throw normalizeApiError(res.status, parsed);
    }
    return parsed as T;
  };

  return execute(0);
}

export function encodeSafeSegment(segment: string): string {
  const cleaned = segment.trim();
  if (!cleaned || cleaned === "." || cleaned === ".." || cleaned.includes("/")) {
    throw new PortalApiError({
      status: 400,
      code: "invalid_path_segment",
      title: "Invalid Identifier",
      message: "Invalid resource identifier.",
      fieldErrors: {},
    });
  }
  return encodeURIComponent(cleaned);
}
