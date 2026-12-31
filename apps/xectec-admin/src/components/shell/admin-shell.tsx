"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  CreditCard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Terminal,
  Users,
} from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Skeleton,
  cn,
  toast,
} from "@xectec/ui";
import { getAdminRoutePolicy } from "@/config/route-manifest";
import { broadcastAdminSessionEvent, runAdminCleanups } from "@/lib/admin-session-sync";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";
import { ActionTooltip } from "./action-tooltip";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Activity;
  badgeKey?: "queuedRegistrations" | "pendingInvoices" | "failedOutboxEvents";
}

const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Action Queue", icon: Activity },
  {
    href: "/customers",
    label: "Customers",
    icon: Users,
    badgeKey: "queuedRegistrations",
  },
  {
    href: "/payments",
    label: "Payments",
    icon: CreditCard,
    badgeKey: "pendingInvoices",
  },
  {
    href: "/activity",
    label: "API Activity",
    icon: Terminal,
  },
  {
    href: "/settings",
    label: "Settings",
    icon: Settings,
    badgeKey: "failedOutboxEvents",
  },
];

export function AdminShellGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const queryClient = useQueryClient();
  const fetchingCount = useIsFetching({ queryKey: ["admin"] });
  const status = useAdminAuthStore((s) => s.status);
  const admin = useAdminAuthStore((s) => s.admin);
  const collapsed = useAdminAuthStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useAdminAuthStore((s) => s.toggleSidebar);

  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [cmdQuery, setCmdQuery] = React.useState("");

  const policy = getAdminRoutePolicy(pathname);

  const overviewQuery = useQuery({
    queryKey: adminQueryKeys.overview,
    queryFn: () => adminApi.getOverview(),
    enabled: status === "authenticated" && !policy.isPublic,
    staleTime: 20_000,
  });

  React.useEffect(() => {
    if (!policy.isPublic && status === "unauthenticated") {
      router.replace("/login");
    }
  }, [policy.isPublic, status, router]);

  React.useEffect(() => {
    if (policy.isPublic || status !== "authenticated") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (
        e.key === "[" &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [policy.isPublic, status, toggleSidebar]);

  const handleSignOut = async () => {
    try {
      await adminApi.logout();
    } catch {
      // proceed
    }
    runAdminCleanups();
    broadcastAdminSessionEvent("LOGOUT");
    toast.success("Signed out of XecTec Ops Console.");
    router.replace("/login");
  };

  if (policy.isPublic) {
    return <>{children}</>;
  }

  if (status !== "authenticated" || !admin) {
    return (
      <div className="xt-admin-canvas flex h-screen items-center justify-center p-6">
        <div className="w-full max-w-md space-y-3">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-28 w-full" />
        </div>
      </div>
    );
  }

  if (policy.allowedRoles && !policy.allowedRoles.includes(admin.role)) {
    return (
      <div className="xt-admin-canvas flex h-screen items-center justify-center p-6">
        <div className="xt-admin-panel max-w-md rounded-lg p-6 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-[#c42b1c]" />
          <h1 className="mt-3 font-heading text-base font-bold text-[#0f172a]">
            403 · Access Denied
          </h1>
          <p className="mt-1 text-xs text-[#475569]">
            Role <span className="font-mono">{admin.role}</span> cannot access this page.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => router.push("/")}>
              Action Queue
            </Button>
            <Button size="sm" variant="danger-outline" onClick={handleSignOut}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const ov = overviewQuery.data;
  const filteredCmds = NAV_ITEMS.filter((n) =>
    n.label.toLowerCase().includes(cmdQuery.trim().toLowerCase())
  );

  return (
    <div className="xt-admin-canvas flex h-screen w-full overflow-hidden">
      {/* Compact Collapsible Sidebar Rail */}
      <aside
        className={cn(
          "flex h-full shrink-0 flex-col border-r border-[#cfd8e3] bg-white transition-[width] duration-150",
          collapsed ? "w-14" : "w-56"
        )}
      >
        <div className="flex h-11 items-center justify-between border-b border-[#cfd8e3] px-2.5">
          <Link href="/" className="flex min-w-0 items-center gap-2 overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/xectec-icon.png"
              alt="XecTec"
              width={148}
              height={142}
              className="xt-brand-icon-crop h-5 w-5 shrink-0 object-contain"
            />
            {!collapsed && (
              <span className="truncate font-heading text-[14px] font-bold tracking-[-0.02em] text-[#0f172a]">
                XecTec Ops
              </span>
            )}
          </Link>
          <ActionTooltip
            label={collapsed ? "Expand sidebar ([)" : "Collapse sidebar ([)"}
            side="right"
          >
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Toggle sidebar"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-3.5 w-3.5" />
              ) : (
                <PanelLeftClose className="h-3.5 w-3.5" />
              )}
            </button>
          </ActionTooltip>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Admin navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const badgeCount = item.badgeKey && ov ? ov[item.badgeKey] : 0;

            const linkEl = (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex h-8.5 items-center justify-between rounded-md px-2 text-[12.5px] transition-colors",
                  active
                    ? "bg-[#e8f1fb] font-semibold text-[#0c4e8c]"
                    : "font-medium text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-[#0f6cbd]" : "text-[#64748b]"
                    )}
                    aria-hidden="true"
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && badgeCount > 0 && (
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums",
                      item.badgeKey === "failedOutboxEvents"
                        ? "bg-[#fde7e9] text-[#c42b1c]"
                        : "bg-[#fef3c7] text-[#b45309]"
                    )}
                  >
                    {badgeCount}
                  </span>
                )}
              </Link>
            );

            return collapsed ? (
              <ActionTooltip
                key={item.href}
                label={badgeCount > 0 ? `${item.label} (${badgeCount})` : item.label}
                side="right"
              >
                {linkEl}
              </ActionTooltip>
            ) : (
              linkEl
            );
          })}
        </nav>

        {/* Compact Staff Footer */}
        <div className="border-t border-[#e2e8f0] p-2">
          {!collapsed && (
            <div className="mb-2 space-y-1 px-1">
              <div className="truncate text-[12px] font-semibold text-[#0f172a]">
                {admin.fullName}
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate font-mono text-[10px] text-[#64748b]">
                  {admin.email}
                </span>
              </div>
              <Badge variant="info" className="text-[10px]">
                {admin.role.replace(/_/g, " ")}
              </Badge>
            </div>
          )}
          <ActionTooltip
            label="Sign out of Ops Console"
            side={collapsed ? "right" : "top"}
          >
            <Button
              variant="secondary"
              size="sm"
              className={cn("h-7.5 w-full text-[12px]", collapsed && "px-0")}
              onClick={handleSignOut}
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              {!collapsed && <span>Sign out</span>}
            </Button>
          </ActionTooltip>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[#cfd8e3] bg-white px-4">
          <ActionTooltip label="Jump to any section (Ctrl+K)" side="bottom" align="start">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="inline-flex h-7 w-48 items-center justify-between rounded-md border border-[#d1d9e4] bg-[#f8fafc] px-2.5 text-[12px] text-[#64748b] transition-colors hover:border-[#94a3b8] hover:text-[#0f172a] sm:w-64"
            >
              <span className="inline-flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5" />
                <span>Jump to...</span>
              </span>
              <kbd className="rounded border border-[#d8e0ea] bg-white px-1 py-0.5 font-mono text-[9.5px] leading-none text-[#64748b]">
                Ctrl K
              </kbd>
            </button>
          </ActionTooltip>

          <div className="flex items-center gap-1.5">
            <ActionTooltip label="Refresh active data across console" side="bottom" align="end">
              <button
                type="button"
                onClick={() => {
                  void queryClient.invalidateQueries({ queryKey: ["admin"] });
                  toast.info("Refreshing live data...");
                }}
                disabled={fetchingCount > 0}
                aria-label="Refresh all data"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#cfd8e3] bg-white text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:opacity-50"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", fetchingCount > 0 && "animate-spin")}
                  aria-hidden="true"
                />
              </button>
            </ActionTooltip>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="mx-auto max-w-[1600px]">{children}</div>
        </main>
      </div>

      {/* Quick Jump Command Dialog */}
      <Dialog open={cmdOpen} onOpenChange={setCmdOpen}>
        <DialogContent className="max-w-sm rounded-lg p-3">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-[14px]">Quick Jump</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            placeholder="Search section..."
            value={cmdQuery}
            onChange={(e) => setCmdQuery(e.target.value)}
            className="h-8.5 text-[12.5px]"
          />
          <div className="mt-2 divide-y divide-[#eef2f6] rounded-md border border-[#d8e0ea]">
            {filteredCmds.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.href}
                  type="button"
                  onClick={() => {
                    setCmdOpen(false);
                    setCmdQuery("");
                    router.push(item.href);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12.5px] font-medium text-[#0f172a] hover:bg-[#f1f5f9]"
                >
                  <Icon className="h-3.5 w-3.5 text-[#0f6cbd]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
