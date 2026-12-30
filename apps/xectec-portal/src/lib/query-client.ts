"use client";

import { QueryClient } from "@tanstack/react-query";
import { PortalApiError } from "./api-error";

export function createPortalQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 20_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (error instanceof PortalApiError) {
            if (error.status >= 400 && error.status < 500 && error.status !== 429) {
              return false;
            }
          }
          return failureCount < 2;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}
