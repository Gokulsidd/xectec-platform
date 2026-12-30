"use client";

import { create } from "zustand";
import { devtools } from "zustand/middleware";
import type { AdminUser } from "@/services/domains/admin.api";
import { registerAdminCleanup } from "@/lib/admin-session-sync";

export type AdminAuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AdminAuthState {
  status: AdminAuthStatus;
  admin: AdminUser | null;
  sidebarCollapsed: boolean;
  setAuthenticated: (admin: AdminUser) => void;
  setUnauthenticated: () => void;
  toggleSidebar: () => void;
}

export const useAdminAuthStore = create<AdminAuthState>()(
  devtools(
    (set) => ({
      status: "loading",
      admin: null,
      sidebarCollapsed: false,
      setAuthenticated: (admin) =>
        set({ status: "authenticated", admin }, false, "adminAuth/setAuthenticated"),
      setUnauthenticated: () =>
        set({ status: "unauthenticated", admin: null }, false, "adminAuth/setUnauthenticated"),
      toggleSidebar: () =>
        set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed }), false, "adminUi/toggleSidebar"),
    }),
    {
      name: "xectec-admin-auth",
      enabled: process.env.NODE_ENV === "development",
    }
  )
);

registerAdminCleanup("admin-auth-store", () => {
  useAdminAuthStore.getState().setUnauthenticated();
});
