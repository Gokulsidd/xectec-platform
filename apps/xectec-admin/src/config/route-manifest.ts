export type AdminRole =
  | "super_admin"
  | "ops_admin"
  | "finance_admin"
  | "support_readonly";

export interface AdminRoutePolicy {
  prefix: string;
  isPublic?: boolean;
  allowedRoles?: readonly AdminRole[];
}

const ALL_STAFF: readonly AdminRole[] = [
  "super_admin",
  "ops_admin",
  "finance_admin",
  "support_readonly",
];

/**
 * Single source of truth for xectec-admin route RBAC & chrome visibility.
 */
export const ADMIN_ROUTE_MANIFEST: readonly AdminRoutePolicy[] = [
  { prefix: "/login", isPublic: true },
  { prefix: "/customers", allowedRoles: ALL_STAFF },
  { prefix: "/workspaces", allowedRoles: ALL_STAFF },
  { prefix: "/payments", allowedRoles: ALL_STAFF },
  { prefix: "/activity", allowedRoles: ALL_STAFF },
  { prefix: "/settings", allowedRoles: ALL_STAFF },
  { prefix: "/", allowedRoles: ALL_STAFF },
] as const;

export function getAdminRoutePolicy(pathname: string): AdminRoutePolicy {
  const clean = pathname.trim() || "/";
  return (
    ADMIN_ROUTE_MANIFEST.find((r) =>
      r.prefix === "/"
        ? clean === "/"
        : clean === r.prefix || clean.startsWith(`${r.prefix}/`)
    ) ?? { prefix: "/", allowedRoles: ALL_STAFF }
  );
}

export function canPerformOpsMutation(role?: string | null): boolean {
  return role === "super_admin" || role === "ops_admin";
}

export function canPerformFinanceMutation(role?: string | null): boolean {
  return (
    role === "super_admin" || role === "ops_admin" || role === "finance_admin"
  );
}

export function isSuperAdmin(role?: string | null): boolean {
  return role === "super_admin";
}
