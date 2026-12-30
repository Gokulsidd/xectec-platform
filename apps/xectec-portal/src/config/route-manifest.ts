import { APP_BASE_PATH } from "@/lib/base-path";

export type RouteAccess = "public" | "guest_only" | "protected";

export interface RoutePolicy {
  prefix: string;
  access: RouteAccess;
}

/**
 * Single source of truth for xectec-portal route access policies.
 */
export const PORTAL_ROUTE_MANIFEST: readonly RoutePolicy[] = [
  { prefix: "/console", access: "protected" },
  { prefix: "/billing", access: "protected" },
  { prefix: "/pricing", access: "public" },
  { prefix: "/product", access: "public" },
  { prefix: "/solutions", access: "public" },
  { prefix: "/resources", access: "public" },
  { prefix: "/signup", access: "public" },
  { prefix: "/login", access: "public" },
  { prefix: "/join", access: "public" },
  { prefix: "/contact-sales", access: "public" },
] as const;

export function getPortalRouteAccess(pathname: string): RouteAccess {
  const normalized = pathname.trim() || "/";
  const match = PORTAL_ROUTE_MANIFEST.find(
    (entry) =>
      normalized === entry.prefix || normalized.startsWith(`${entry.prefix}/`)
  );
  return match?.access ?? "public";
}

export function safeSameOriginPath(raw: string | null | undefined, fallback = "/console"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  // Avoid double-prefixing if caller passed a path that already includes APP_BASE_PATH
  if (
    APP_BASE_PATH &&
    (trimmed === APP_BASE_PATH || trimmed.startsWith(`${APP_BASE_PATH}/`))
  ) {
    const stripped = trimmed.slice(APP_BASE_PATH.length);
    return stripped || "/";
  }
  return trimmed;
}
