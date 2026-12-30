"use client";

import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider, XecTecToaster } from "@xectec/ui";

export function WorkspaceProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10_000,
            retry: 1,
            refetchOnWindowFocus: true,
          },
        },
      })
  );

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

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        {offline && (
          <div
            role="status"
            className="border-b border-[var(--xt-warning-border)] bg-[var(--xt-warning-soft)] px-4 py-2 text-center text-xs font-medium text-[var(--xt-warning)]"
          >
            Network offline — local Ed25519 entitlements remain verifiable from cached JWKS.
          </div>
        )}
        {children}
        <XecTecToaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
