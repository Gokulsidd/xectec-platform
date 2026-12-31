"use client";

import * as React from "react";
import { QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { WifiOff } from "lucide-react";
import { TooltipProvider, XecTecToaster, toast } from "@xectec/ui";
import { createPortalQueryClient } from "@/lib/query-client";
import { portalQueryKeys } from "@/lib/query-keys";
import { getRuntimeIdleTimeoutMs, loadRuntimeConfig } from "@/lib/runtime-config";
import {
  broadcastSessionEvent,
  registerSessionCleanup,
  runAllSessionCleanups,
  subscribeSessionEvents,
} from "@/lib/session-sync";
import { portalApi } from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";

function NetworkStatusBanner() {
  const [offline, setOffline] = React.useState(false);

  React.useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="xt-banner-danger flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold"
    >
      <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
      <span>You appear to be offline. Changes will pause until your connection returns.</span>
    </div>
  );
}

function SessionHydrator({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const status = usePortalAuthStore((s) => s.status);
  const setAuthenticated = usePortalAuthStore((s) => s.setAuthenticated);
  const setUnauthenticated = usePortalAuthStore((s) => s.setUnauthenticated);

  // Eagerly fetch runtime /config.json on mount (cache: no-store)
  React.useEffect(() => {
    void loadRuntimeConfig();
  }, []);

  // Register TanStack Query cache purge on logout without circular imports
  React.useEffect(() => {
    return registerSessionCleanup("portal-query-cache", () => {
      queryClient.clear();
    });
  }, [queryClient]);

  // Single deduplicated session check via TanStack Query (StrictMode safe!)
  const meQuery = useQuery({
    queryKey: portalQueryKeys.me,
    queryFn: () => portalApi.getMe(),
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

  // Cross-tab logout & session expiry sync
  React.useEffect(() => {
    return subscribeSessionEvents((eventType) => {
      if (eventType === "LOGOUT" || eventType === "SESSION_EXPIRED") {
        runAllSessionCleanups();
        if (eventType === "SESSION_EXPIRED") {
          toast.info("Your session ended in another tab. Please sign in again.");
        }
      }
    });
  }, []);

  // Idle session timeout when authenticated
  React.useEffect(() => {
    if (status !== "authenticated") return;
    const timeoutMs = getRuntimeIdleTimeoutMs(30);
    let timer = window.setTimeout(handleIdleExpire, timeoutMs);

    function handleIdleExpire() {
      void portalApi.logout().catch(() => {});
      runAllSessionCleanups();
      broadcastSessionEvent("SESSION_EXPIRED");
      toast.info("Signed out after inactivity.");
    }

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(handleIdleExpire, timeoutMs);
    };

    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [status]);

  return <>{children}</>;
}

export function PortalProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(() => createPortalQueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <NetworkStatusBanner />
        <SessionHydrator>{children}</SessionHydrator>
        <XecTecToaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
