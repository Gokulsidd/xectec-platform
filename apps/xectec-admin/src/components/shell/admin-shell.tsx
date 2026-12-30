"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  Building2,
  CreditCard,
  Inbox,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Terminal,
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
  XecTecLogo,
  cn,
  toast,
} from "@xectec/ui";
import { getAdminRoutePolicy } from "@/config/route-manifest";
import {
  broadcastAdminSessionEvent,
  runAdminCleanups,
} from "@/lib/admin-session-sync";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Activity;
  badgeKey?: "pendingPayments" | "openInquiries" | "failedOutboxEvents";
}

const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Action Queue", icon: Activity },
  { href: "/workspaces", label: "Workspaces & Plans", icon: Building2 },
  {
    href: "/payments",
    label: "Invoices & Payments",
    icon: CreditCard,
    badgeKey: "pendingPayments",
  },
  {
    href: "/inquiries",
    label: "Gold Inquiries",
    icon: Inbox,
    badgeKey: "openInquiries",
  },
  {
    href: "/activity",
    label: "Live API Activity",
    icon: Terminal,
  },
  {
    href: "/settings",
    label: "Nodes, Catalog & Audit",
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

  // Redirect unauthenticated users to /login on protected routes
  React.useEffect(() => {
    if (!policy.isPublic && status === "unauthenticated") {
      router.replace("/login");
    }
  }, [policy.isPublic, status, router]);

  // Keyboard shortcuts: Cmd/Ctrl+K for quick jump, `[` to toggle sidebar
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

  // Fail-closed loading state
  if (status !== "authenticated" || !admin) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--xt-surface-subtle)] p-6">
        <div className="w-full max-w-md space-y-4">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    );
  }

  // Explicit 403 Access Denied view if role disallowed
  if (policy.allowedRoles && !policy.allowedRoles.includes(admin.role)) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--xt-surface-subtle)] p-6">
        <div className="xt-surface-card max-w-md p-6 text-center">
          <ShieldAlert className="mx-auto h-9 w-9 text-[var(--xt-danger)]" />
          <h1 className="mt-3 font-heading text-lg font-bold text-[var(--xt-ink)]">
            403 · Access Denied
          </h1>
          <p className="mt-1.5 text-xs text-[var(--xt-ink-secondary)]">
            Your role (<span className="font-mono">{admin.role}</span>) does not have access to this page.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Button variant="secondary" onClick={() => router.push("/")}>
              Back to Action Queue
            </Button>
            <Button variant="danger-outline" onClick={handleSignOut}>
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
    <div className="flex h-screen w-full overflow-hidden bg-[var(--xt-surface-subtle)]">
      {/* Collapsible Fluent-2 Sidebar Rail */}
      <aside
        className={cn(
          "flex h-full shrink-0 flex-col border-r border-[var(--xt-border)] bg-white transition-[width] duration-150",
          collapsed ? "w-16" : "w-60"
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-[var(--xt-border)] px-3.5">
          <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
            <XecTecLogo className="h-7 w-7 shrink-0" />
            {!collapsed && (
              <div className="min-w-0">
                <div className="truncate font-heading text-[15px] font-bold tracking-[-0.02em] text-[var(--xt-ink)]">
                  XecTec Ops
                </div>
                <div className="truncate font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--xt-ink-muted)]">
                  Control Plane
                </div>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={toggleSidebar}
            title="Toggle sidebar ([)"
            aria-label="Toggle sidebar"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--xt-ink-muted)] hover:bg-[var(--xt-surface-subtle)] hover:text-[var(--xt-ink)]"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5" aria-label="Admin navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const badgeCount =
              item.badgeKey && ov ? ov[item.badgeKey] : 0;

            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center justify-between rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors",
                  active
                    ? "bg-[var(--xt-brand-soft)] font-semibold text-[var(--xt-brand-deep)]"
                    : "text-[var(--xt-ink-secondary)] hover:bg-[var(--xt-surface-subtle)] hover:text-[var(--xt-ink)]"
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={cn(
                      "h-4 w-4 shrink-0",
                      active ? "text-[var(--xt-brand)]" : "text-[var(--xt-ink-muted)]"
                    )}
                    aria-hidden="true"
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && badgeCount > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums",
                      item.badgeKey === "failedOutboxEvents"
                        ? "bg-[var(--xt-danger-soft)] text-[var(--xt-danger)]"
                        : "bg-[var(--xt-warning-soft)] text-[var(--xt-warning)]"
                    )}
                  >
                    {badgeCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Staff Footer */}
        <div className="border-t border-[var(--xt-border)] p-3">
          {!collapsed && (
            <div className="mb-2.5 space-y-1">
              <div className="truncate text-xs font-semibold text-[var(--xt-ink)]">
                {admin.fullName}
              </div>
              <div className="flex items-center justify-between gap-1">
                <span className="truncate font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                  {admin.email}
                </span>
              </div>
              <Badge variant="info">{admin.role.replace(/_/g, " ")}</Badge>
            </div>
          )}
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={handleSignOut}
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            {!collapsed && <span>Sign out</span>}
          </Button>
        </div>
      </aside>

      {/* Main Scrollable Content Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--xt-border)] bg-white px-5">
          <div className="flex items-center gap-2.5">
            {pathname !== "/" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => router.back()}
                title="Go back to previous page"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back
              </Button>
            )}
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="inline-flex h-8 w-56 items-center justify-between rounded-md border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] px-3 text-xs text-[var(--xt-ink-muted)] transition-colors hover:border-[var(--xt-border-strong)] hover:text-[var(--xt-ink)] sm:w-64"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="h-3.5 w-3.5" />
                <span>Quick jump...</span>
              </span>
              <kbd className="rounded border border-[var(--xt-border)] bg-white px-1.5 py-0.5 font-mono text-[10px]">
                Ctrl K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                void queryClient.invalidateQueries({ queryKey: ["admin"] });
                toast.info("Refreshing live Control Plane data...");
              }}
              disabled={fetchingCount > 0}
              title="Refresh all data on this screen"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", fetchingCount > 0 && "animate-spin")}
                aria-hidden="true"
              />
              Refresh
            </Button>
            <span className="hidden items-center gap-1.5 rounded-full border border-[var(--xt-success-border)] bg-[var(--xt-success-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--xt-success)] sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--xt-success)]" />
              Control Plane Live
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>

      {/* Quick Jump Command Dialog */}
      <Dialog open={cmdOpen} onOpenChange={setCmdOpen}>
        <DialogContent className="max-w-md p-4">
          <DialogHeader>
            <DialogTitle className="text-base">Quick Jump</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            placeholder="Type a section (Workspaces, Invoices, Inquiries, Activity, Settings)..."
            value={cmdQuery}
            onChange={(e) => setCmdQuery(e.target.value)}
          />
          <div className="mt-2 divide-y divide-[var(--xt-border)] rounded-md border border-[var(--xt-border)]">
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
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs font-medium text-[var(--xt-ink)] hover:bg-[var(--xt-brand-soft)]"
                >
                  <Icon className="h-4 w-4 text-[var(--xt-brand)]" />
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
