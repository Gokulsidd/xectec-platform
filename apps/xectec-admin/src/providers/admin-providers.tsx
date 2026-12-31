"use client";

import * as React from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { TooltipProvider, XecTecToaster, toast } from "@xectec/ui";
import { AdminApiError } from "@/lib/admin-error";
import {
  broadcastAdminSessionEvent,
  registerAdminCleanup,
  runAdminCleanups,
  subscribeAdminSessionEvents,
} from "@/lib/admin-session-sync";
import { adminQueryKeys } from "@/lib/query-keys";
import { getRuntimeIdleTimeoutMs, loadRuntimeConfig } from "@/lib/runtime-config";
import { adminApi } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

function AdminSessionHydrator({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const status = useAdminAuthStore((s) => s.status);
  const setAuthenticated = useAdminAuthStore((s) => s.setAuthenticated);
  const setUnauthenticated = useAdminAuthStore((s) => s.setUnauthenticated);

  React.useEffect(() => {
    void loadRuntimeConfig();
  }, []);

  React.useEffect(() => {
    return registerAdminCleanup("admin-query-cache", () => {
      queryClient.clear();
    });
  }, [queryClient]);

  const meQuery = useQuery({
    queryKey: adminQueryKeys.me,
    queryFn: () => adminApi.getMe(),
    retry: false,
    staleTime: 60_000,
  });

  React.useEffect(() => {
    if (meQuery.isSuccess && meQuery.data) {
      setAuthenticated(meQuery.data);
    } else if (meQuery.isError) {
      setUnauthenticated();
    }
  }, [meQuery.isSuccess, meQuery.isError, meQuery.data, setAuthenticated, setUnauthenticated]);

  React.useEffect(() => {
    return subscribeAdminSessionEvents((ev) => {
      if (ev === "LOGOUT" || ev === "SESSION_EXPIRED") {
        runAdminCleanups();
        if (ev === "SESSION_EXPIRED") {
          toast.info("Admin session ended in another tab.");
        }
      }
    });
  }, []);

  React.useEffect(() => {
    if (status !== "authenticated") return;
    const timeoutMs = getRuntimeIdleTimeoutMs(20);
    let timer = window.setTimeout(expire, timeoutMs);

    function expire() {
      void adminApi.logout().catch(() => {});
      runAdminCleanups();
      broadcastAdminSessionEvent("SESSION_EXPIRED");
      toast.info("Admin session timed out due to inactivity.");
    }

    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(expire, timeoutMs);
    };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [status]);

  return <>{children}</>;
}

export function AdminProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            gcTime: 5 * 60_000,
            refetchOnWindowFocus: false,
            retry: (count, err) => {
              if (err instanceof AdminApiError && err.status >= 400 && err.status < 500) {
                return false;
              }
              return count < 1;
            },
          },
          mutations: { retry: false },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <AdminSessionHydrator>{children}</AdminSessionHydrator>
        <XecTecToaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
