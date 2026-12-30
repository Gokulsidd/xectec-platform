"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Skeleton } from "@xectec/ui";
import { getPortalRouteAccess } from "@/config/route-manifest";
import { usePortalAuthStore } from "@/store/portal-auth-store";

/**
 * Fail-closed Route Guard:
 * - Executes all hooks unconditionally before any early return
 * - Never renders protected children unless status === "authenticated"
 */
export function PortalAuthGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();
  const router = useRouter();
  const status = usePortalAuthStore((s) => s.status);
  const access = getPortalRouteAccess(pathname);

  React.useEffect(() => {
    if (access === "protected" && status === "unauthenticated") {
      const qs = searchParams.toString();
      const nextTarget = qs ? `${pathname}?${qs}` : pathname;
      router.replace(`/login?next=${encodeURIComponent(nextTarget)}`);
    }
  }, [access, status, pathname, searchParams, router]);

  if (access !== "protected") {
    return <>{children}</>;
  }

  if (status !== "authenticated") {
    return (
      <section className="xt-page-canvas min-h-[calc(100vh-8rem)] py-10">
        <div className="xt-page-container space-y-6">
          <div className="space-y-2">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-8 w-64" />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      </section>
    );
  }

  return <>{children}</>;
}
