"use client";

import { create } from "zustand";
import { devtools } from "zustand/middleware";
import type { CustomerUser } from "@/services/domains/portal.api";
import { registerSessionCleanup } from "@/lib/session-sync";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface PortalAuthState {
  status: AuthStatus;
  user: CustomerUser | null;
  activeWorkspaceId: string | null;
  setAuthenticated: (user: CustomerUser) => void;
  setUnauthenticated: () => void;
  setActiveWorkspaceId: (id: string | null) => void;
}

export const usePortalAuthStore = create<PortalAuthState>()(
  devtools(
    (set) => ({
      status: "loading",
      user: null,
      activeWorkspaceId: null,
      setAuthenticated: (user) =>
        set({ status: "authenticated", user }, false, "auth/setAuthenticated"),
      setUnauthenticated: () =>
        set(
          { status: "unauthenticated", user: null, activeWorkspaceId: null },
          false,
          "auth/setUnauthenticated"
        ),
      setActiveWorkspaceId: (id) =>
        set({ activeWorkspaceId: id }, false, "auth/setActiveWorkspaceId"),
    }),
    {
      name: "xectec-portal-auth",
      enabled: process.env.NODE_ENV === "development",
    }
  )
);

registerSessionCleanup("portal-auth-store", () => {
  usePortalAuthStore.getState().setUnauthenticated();
});
