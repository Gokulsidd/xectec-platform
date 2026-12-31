"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  ChevronsUpDown,
  Clock,
  ExternalLink,
  HardDrive,
  Layers,
  Minus,
  PhoneCall,
  RefreshCw,
  Server,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  Badge,
  Button,
  CopyChip,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Skeleton,
  StatusBadge,
  SubscriptionBanner,
  Tabs,
  TabsContent,
  UsageMeter,
  cn,
  toast,
} from "@xectec/ui";
import { getErrorMessage } from "@/lib/api-error";
import {
  formatShortDate,
  formatStorageBytes,
  safeExternalUrl,
} from "@/lib/money-helpers";
import { portalQueryKeys } from "@/lib/query-keys";
import { portalApi } from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";
import { BillingPanel } from "./billing-panel";
import { TeamPanel } from "./team-panel";

const FEATURE_LABELS: Record<string, string> = {
  workspace_core: "Workspace Core",
  workspace_advanced: "Collections & Sharing",
  ocr_keyword_search: "OCR & Keyword Search",
  document_chat: "AI Document Chat",
  reporting: "Reporting & Export",
  ai_classification: "AI Auto-Filing",
  school_integrations: "Student Pack & IDP",
  lms: "LMS & Knowledge Pack",
  public_chat: "Public Chat",
};

type ConsoleTab = "overview" | "billing" | "team" | "settings";

interface CustomerConsoleProps {
  initialTab?: ConsoleTab;
}

export function CustomerConsole({ initialTab = "overview" }: CustomerConsoleProps) {
  const queryClient = useQueryClient();
  const activeWorkspaceId = usePortalAuthStore((s) => s.activeWorkspaceId);
  const setActiveWorkspaceId = usePortalAuthStore((s) => s.setActiveWorkspaceId);

  const [tab, setTab] = React.useState<ConsoleTab>(initialTab);

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const overviewQuery = useQuery({
    queryKey: portalQueryKeys.consoleOverview(activeWorkspaceId ?? undefined),
    queryFn: () => portalApi.getConsoleOverview(activeWorkspaceId ?? undefined),
    refetchOnMount: "always",
    refetchInterval: (query) =>
      query.state.data?.workspace.status === "queued_registration" ? 15000 : false,
  });

  const handleRefreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["portal", "console"] });
    void overviewQuery.refetch();
    toast.info("Workspace data refreshed");
  };

  if (overviewQuery.isLoading) {
    return (
      <div className="xt-console-canvas min-h-[calc(100vh-8rem)]">
        <div className="xt-console-header">
          <div className="xt-page-container flex h-12 items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Skeleton className="h-5 w-36" />
              <div className="hidden items-center gap-3 lg:flex">
                <Skeleton className="h-4 w-14" />
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-4 w-14" />
              </div>
            </div>
            <div className="flex gap-1.5">
              <Skeleton className="h-7 w-7" />
              <Skeleton className="h-7 w-28" />
            </div>
          </div>
        </div>
        <div className="xt-page-container space-y-4 py-4">
          <Skeleton className="h-[72px] w-full rounded-lg" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Skeleton className="h-56 w-full rounded-lg lg:col-span-7" />
            <Skeleton className="h-56 w-full rounded-lg lg:col-span-5" />
          </div>
        </div>
      </div>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <section className="xt-console-canvas flex min-h-[calc(100vh-8rem)] items-center justify-center px-4 py-6">
        <div className="xt-console-panel w-full max-w-[400px] overflow-hidden rounded-lg">
          <div aria-hidden="true" className="h-[2px] w-full bg-[#0f6cbd]" />
          <div className="space-y-4 p-5">
            <div className="space-y-1">
              <h1 className="font-heading text-[17px] font-bold tracking-[-0.02em] text-[#0f172a]">
                No active workspace
              </h1>
              <p className="text-[12.5px] leading-relaxed text-[#475569]">
                {getErrorMessage(overviewQuery.error)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild size="sm" className="flex-1">
                <Link href="/signup">Register</Link>
              </Button>
              <Button variant="secondary" size="sm" onClick={handleRefreshAll}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/pricing">Pricing</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const data = overviewQuery.data;
  const { workspace, subscription, usage, invoices, myRole } = data;

  // Compact Pending Verification state (matte, clean, responsive)
  if (workspace.status === "queued_registration") {
    return (
      <section className="xt-console-canvas flex min-h-[calc(100vh-8rem)] items-center justify-center px-4 py-6">
        <div className="xt-console-panel w-full max-w-[448px] overflow-hidden rounded-lg">
          <div aria-hidden="true" className="h-[2px] w-full bg-[#0f6cbd]" />
          <div className="space-y-4 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/xectec-icon.png"
                  alt="XecTec"
                  width={148}
                  height={142}
                  className="xt-brand-icon-crop h-5 w-5 object-contain"
                />
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0f6cbd]">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  Pending Verification
                </span>
              </div>
              <StatusBadge status={workspace.status} />
            </div>

            <div className="space-y-1">
              <h1 className="font-heading text-[18px] font-bold tracking-[-0.02em] text-[#0f172a]">
                {workspace.organizationName}
              </h1>
              <p className="text-[12.5px] leading-snug text-[#475569]">
                In onboarding queue. Refreshes automatically once activated.
              </p>
            </div>

            <div className="flex items-center gap-2 rounded-md border border-[#bfdbfe] bg-[#eff6ff] px-3 py-2 text-[12px] text-[#1e3a5f]">
              <PhoneCall className="h-3.5 w-3.5 shrink-0 text-[#0f6cbd]" aria-hidden="true" />
              <span className="truncate">
                Callback:{" "}
                <strong className="font-mono text-[#0f172a]">
                  {workspace.contactPhone ?? "—"}
                </strong>
              </span>
            </div>

            <dl className="divide-y divide-[#e2e8f0] overflow-hidden rounded-md border border-[#e2e8f0] bg-[#f8fafc] text-[12px]">
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-[#64748b]">Email</dt>
                <dd className="inline-flex min-w-0 items-center gap-1 font-mono text-[11.5px] text-[#0f172a]">
                  <ShieldCheck className="h-3 w-3 shrink-0 text-[#107c10]" />
                  <span className="truncate">{workspace.ownerEmail}</span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-[#64748b]">Region</dt>
                <dd className="font-mono font-medium text-[#0f172a]">
                  {workspace.countryCode}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-[#64748b]">Account</dt>
                <dd className="capitalize font-medium text-[#0f172a]">
                  {workspace.orgType}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-[#64748b]">Plan</dt>
                <dd className="capitalize font-semibold text-[#0f172a]">
                  {workspace.requestedPlanCode ?? subscription.planName}
                </dd>
              </div>
            </dl>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[#475569] hover:text-[#0f6cbd]"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Pricing
              </Link>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleRefreshAll}
                disabled={overviewQuery.isFetching}
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", overviewQuery.isFetching && "animate-spin")}
                  aria-hidden="true"
                />
                Check status
              </Button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // Rejected registration state
  if (workspace.status === "rejected") {
    return (
      <section className="xt-console-canvas flex min-h-[calc(100vh-8rem)] items-center justify-center px-4 py-6">
        <div className="xt-console-panel w-full max-w-[400px] overflow-hidden rounded-lg">
          <div aria-hidden="true" className="h-[2px] w-full bg-[#c42b1c]" />
          <div className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <h1 className="flex items-center gap-2 font-heading text-[16px] font-bold text-[#0f172a]">
                <AlertCircle className="h-4 w-4 text-[#c42b1c]" />
                Registration closed
              </h1>
              <StatusBadge status="rejected" />
            </div>
            <p className="text-[12.5px] leading-relaxed text-[#475569]">
              {workspace.rejectedReason || "Closed by our onboarding team."}
            </p>
            <Button asChild variant="secondary" size="sm">
              <Link href="/pricing">Back to pricing</Link>
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const canManage = myRole === "org_owner" || myRole === "org_admin";
  const safeLaunchUrl = safeExternalUrl(workspace.launchUrl);
  const canLaunch =
    Boolean(safeLaunchUrl) &&
    (workspace.status === "active" ||
      workspace.status === "trialing" ||
      workspace.status === "trial_expired" ||
      workspace.status === "grace_read_only");

  const storageUsedBytes = usage?.storageUsedBytes ?? 0;
  const storagePct =
    usage?.storagePct ??
    Math.round((storageUsedBytes / Math.max(1, workspace.storageQuotaBytes)) * 100);
  const seatPct = Math.round(
    (workspace.activeSeats / Math.max(1, workspace.seatLimit)) * 100
  );

  const featureEntries = Object.entries(FEATURE_LABELS);
  const enabledFeatureCount = featureEntries.filter(([k]) =>
    Boolean(subscription.features[k])
  ).length;

  let banner: { tone: "info" | "warning" | "danger"; message: string; cta?: string } | null =
    null;
  if (workspace.status === "suspended") {
    banner = {
      tone: "danger",
      message: "Workspace suspended. Contact billing to restore access.",
      cta: invoices.length > 0 ? "Invoices" : undefined,
    };
  } else if (workspace.status === "trial_expired") {
    banner = {
      tone: "warning",
      message: "Trial ended. Coordinate with billing to activate your subscription.",
      cta: invoices.length > 0 ? "Invoices" : undefined,
    };
  } else if (
    subscription.status === "trialing" &&
    typeof subscription.daysRemaining === "number" &&
    subscription.daysRemaining <= 7
  ) {
    banner = {
      tone: "info",
      message: `Trial ends in ${subscription.daysRemaining}d (${formatShortDate(subscription.trialEndsAt)}).`,
      cta: invoices.length > 0 ? "Invoices" : undefined,
    };
  } else if (storagePct >= 85) {
    banner = {
      tone: storagePct >= 100 ? "danger" : "warning",
      message: `Storage at ${storagePct}% (${formatStorageBytes(storageUsedBytes)} / ${formatStorageBytes(workspace.storageQuotaBytes)}).`,
    };
  }

  const navTabs: Array<{ id: ConsoleTab; label: string; count?: string }> = [
    { id: "overview", label: "Overview" },
    { id: "billing", label: "Invoices", count: String(invoices.length) },
    ...(workspace.orgType !== "individual"
      ? [
          {
            id: "team" as const,
            label: "Team",
            count: `${workspace.activeSeats}/${workspace.seatLimit}`,
          },
        ]
      : []),
    { id: "settings", label: "Settings" },
  ];

  const kpis: Array<{
    label: string;
    value: string;
    sub: string;
    icon: React.ComponentType<{ className?: string }>;
    tone: string;
    onClick?: () => void;
  }> = [
    {
      label: "Plan",
      value: subscription.planName,
      sub: subscription.billingCycle,
      icon: Layers,
      tone:
        workspace.status === "active"
          ? "text-[#107c10]"
          : workspace.status === "suspended"
            ? "text-[#c42b1c]"
            : "text-[#0f6cbd]",
    },
    {
      label: subscription.status === "trialing" ? "Trial" : "Period",
      value:
        subscription.status === "trial_expired"
          ? "Ended"
          : typeof subscription.daysRemaining === "number"
            ? `${subscription.daysRemaining}d left`
            : "Active",
      sub: subscription.trialEndsAt
        ? formatShortDate(subscription.trialEndsAt)
        : formatShortDate(subscription.periodEndAt),
      icon: CalendarClock,
      tone:
        subscription.status === "trial_expired"
          ? "text-[#b45309]"
          : "text-[#64748b]",
    },
    {
      label: "Seats",
      value: `${workspace.activeSeats}/${workspace.seatLimit}`,
      sub: `${seatPct}% allocated`,
      icon: Users,
      tone: seatPct >= 90 ? "text-[#b45309]" : "text-[#64748b]",
      onClick: workspace.orgType !== "individual" ? () => setTab("team") : undefined,
    },
    {
      label: "Storage",
      value: formatStorageBytes(storageUsedBytes),
      sub: `of ${formatStorageBytes(workspace.storageQuotaBytes)}`,
      icon: HardDrive,
      tone:
        storagePct >= 100
          ? "text-[#c42b1c]"
          : storagePct >= 85
            ? "text-[#b45309]"
            : "text-[#64748b]",
    },
  ];

  return (
    <div className="flex flex-col">
      {banner && (
        <SubscriptionBanner
          tone={banner.tone}
          message={banner.message}
          actionLabel={banner.cta}
          onActionClick={banner.cta ? () => setTab("billing") : undefined}
        />
      )}

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as ConsoleTab)}
        className="xt-console-canvas flex min-h-[calc(100vh-8rem)] flex-col"
      >
        {/* Dense Single-Row Header & Tabs Bar (48px on lg+, compact 2-line on <lg) */}
        <div className="xt-console-header">
          <div className="xt-page-container">
            <div className="flex flex-col lg:h-12 lg:flex-row lg:items-center lg:justify-between lg:gap-4">
              {/* Left: Identity / Workspace Switcher + Inline Tabs (lg+) */}
              <div className="flex h-11 min-w-0 items-center justify-between gap-2 lg:h-full lg:justify-start lg:gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  {data.availableWorkspaces.length > 1 ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label="Switch workspace"
                          className="inline-flex h-8 max-w-[200px] items-center gap-1.5 rounded-md border border-[#cfd8e3] bg-[#f8fafc] px-2 text-[13px] font-semibold text-[#0f172a] transition-colors hover:border-[#94a3b8] hover:bg-[#f1f5f9] sm:max-w-[240px]"
                        >
                          <Building2
                            className="h-3.5 w-3.5 shrink-0 text-[#64748b]"
                            aria-hidden="true"
                          />
                          <h1 className="truncate font-heading text-[13px] font-bold tracking-[-0.015em]">
                            {workspace.organizationName}
                          </h1>
                          <ChevronsUpDown
                            className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]"
                            aria-hidden="true"
                          />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="start"
                        className="w-[260px] max-w-[calc(100vw-2rem)]"
                      >
                        <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#64748b]">
                          Workspaces ({data.availableWorkspaces.length})
                        </div>
                        <DropdownMenuSeparator />
                        {data.availableWorkspaces.map((w) => {
                          const isCurrent = w.workspaceId === workspace.id;
                          return (
                            <DropdownMenuItem
                              key={w.workspaceId}
                              onSelect={() => setActiveWorkspaceId(w.workspaceId)}
                              className="items-center justify-between gap-2 py-2"
                            >
                              <div className="min-w-0">
                                <div
                                  className={cn(
                                    "truncate text-[12.5px] text-[#0f172a]",
                                    isCurrent ? "font-semibold" : "font-medium"
                                  )}
                                >
                                  {w.organizationName}
                                </div>
                                <div className="flex items-center gap-1.5 font-mono text-[10.5px] text-[#64748b]">
                                  <span className="capitalize">
                                    {w.role.replace(/_/g, " ")}
                                  </span>
                                  <span>·</span>
                                  <span className="capitalize">
                                    {w.status.replace(/_/g, " ")}
                                  </span>
                                </div>
                              </div>
                              {isCurrent && (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-[#0f6cbd] stroke-[2.5]"
                                  aria-hidden="true"
                                />
                              )}
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <h1 className="max-w-[190px] truncate font-heading text-[15px] font-bold tracking-[-0.02em] text-[#0f172a] sm:max-w-[260px]">
                      {workspace.organizationName}
                    </h1>
                  )}

                  <StatusBadge
                    status={workspace.status}
                    className="shrink-0 px-2 py-0.5 text-[10.5px]"
                  />
                </div>

                {/* Right Controls (shown inline on top line for <lg) */}
                <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
                  <button
                    type="button"
                    onClick={handleRefreshAll}
                    disabled={overviewQuery.isFetching}
                    aria-label="Refresh workspace"
                    title="Refresh"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#cfd8e3] bg-white text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={cn("h-3.5 w-3.5", overviewQuery.isFetching && "animate-spin")}
                      aria-hidden="true"
                    />
                  </button>
                  {canLaunch && safeLaunchUrl && (
                    <a
                      href={safeLaunchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-[#0f6cbd] px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-[#0d5fa8]"
                    >
                      <span className="hidden sm:inline">Open Workspace</span>
                      <span className="sm:hidden">Open</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>

                {/* Vertical Divider (lg+) */}
                <span
                  aria-hidden="true"
                  className="hidden h-4 w-px shrink-0 bg-[#d8e0ea] lg:inline-block"
                />

                {/* Inline Flush Underline Tabs (lg+) */}
                <nav
                  aria-label="Console sections"
                  className="hidden h-full items-center gap-0.5 lg:flex"
                  role="tablist"
                >
                  {navTabs.map((item) => {
                    const active = tab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setTab(item.id)}
                        className={cn(
                          "relative inline-flex h-full shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-[12.5px] transition-colors",
                          active
                            ? "font-semibold text-[#0f172a]"
                            : "font-medium text-[#64748b] hover:text-[#0f172a]"
                        )}
                      >
                        <span>{item.label}</span>
                        {item.count !== undefined && (
                          <span
                            className={cn(
                              "rounded px-1 py-0.5 font-mono text-[10px] font-medium leading-none tabular-nums",
                              active
                                ? "bg-[#e8f1fb] text-[#0f6cbd]"
                                : "bg-[#f1f5f9] text-[#64748b]"
                            )}
                          >
                            {item.count}
                          </span>
                        )}
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-1 bottom-0 h-[2px] bg-[#0f6cbd]"
                          />
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>

              {/* Right: Meta + Matched-Height Actions (lg+) */}
              <div className="hidden shrink-0 items-center gap-2 lg:flex">
                <span className="hidden rounded border border-[#e2e8f0] bg-[#f8fafc] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#475569] xl:inline">
                  {workspace.countryCode} · {myRole.replace(/_/g, " ")}
                </span>
                <button
                  type="button"
                  onClick={handleRefreshAll}
                  disabled={overviewQuery.isFetching}
                  aria-label="Refresh workspace"
                  title="Refresh"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#cfd8e3] bg-white text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:opacity-50"
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", overviewQuery.isFetching && "animate-spin")}
                    aria-hidden="true"
                  />
                </button>
                {canLaunch && safeLaunchUrl && (
                  <a
                    href={safeLaunchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-7 items-center gap-1.5 rounded-md bg-[#0f6cbd] px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-[#0d5fa8]"
                  >
                    <span>Open Workspace</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>

              {/* Compact Scroll-Safe Underline Tabs (< lg) */}
              <nav
                aria-label="Console sections"
                className="xt-no-scrollbar -mb-px flex h-9 items-center gap-1 overflow-x-auto border-t border-[#eef2f6] lg:hidden"
                role="tablist"
              >
                {navTabs.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(item.id)}
                      className={cn(
                        "relative inline-flex h-full shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-[12.5px] transition-colors",
                        active
                          ? "font-semibold text-[#0f172a]"
                          : "font-medium text-[#64748b] hover:text-[#0f172a]"
                      )}
                    >
                      <span>{item.label}</span>
                      {item.count !== undefined && (
                        <span
                          className={cn(
                            "rounded px-1 py-0.5 font-mono text-[10px] font-medium leading-none tabular-nums",
                            active
                              ? "bg-[#e8f1fb] text-[#0f6cbd]"
                              : "bg-[#f1f5f9] text-[#64748b]"
                          )}
                        >
                          {item.count}
                        </span>
                      )}
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-1 bottom-0 h-[2px] bg-[#0f6cbd]"
                        />
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>
        </div>

        {/* Main Workspace Container */}
        <div className="xt-page-container flex-1 py-4 sm:py-5">
          {/* TAB 1: OVERVIEW */}
          <TabsContent value="overview" className="mt-0 space-y-4">
            {/* Connected 4-Metric KPI Strip (single panel, crisp dividers) */}
            <div className="xt-console-panel grid grid-cols-2 overflow-hidden rounded-lg lg:grid-cols-4">
              {kpis.map((kpi, idx) => {
                const Icon = kpi.icon;
                const clickable = Boolean(kpi.onClick);
                return (
                  <div
                    key={kpi.label}
                    onClick={kpi.onClick}
                    onKeyDown={
                      kpi.onClick
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              kpi.onClick?.();
                            }
                          }
                        : undefined
                    }
                    role={clickable ? "button" : undefined}
                    tabIndex={clickable ? 0 : undefined}
                    className={cn(
                      "px-4 py-3 transition-colors",
                      idx % 2 === 1 && "border-l border-[#e2e8f0]",
                      idx >= 2 && "border-t border-[#e2e8f0] lg:border-t-0",
                      idx === 2 && "lg:border-l lg:border-[#e2e8f0]",
                      clickable && "cursor-pointer hover:bg-[#f8fafc]"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#64748b]">
                        {kpi.label}
                      </span>
                      <Icon className={cn("h-3.5 w-3.5 shrink-0", kpi.tone)} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                      <span className="font-heading text-[18px] font-bold leading-tight tracking-[-0.025em] text-[#0f172a] tabular-nums sm:text-[20px]">
                        {kpi.value}
                      </span>
                      <span className="truncate font-mono text-[10.5px] capitalize text-[#64748b]">
                        {kpi.sub}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Balanced 2-Column Main Area */}
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
              {/* Left: Quotas, Access & Telemetry */}
              <div className="xt-console-panel overflow-hidden rounded-lg lg:col-span-7">
                <div className="flex items-center justify-between gap-2 border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-2.5">
                  <h2 className="font-heading text-[13px] font-bold tracking-[-0.01em] text-[#0f172a]">
                    Quotas &amp; Access
                  </h2>
                  <span className="rounded border border-[#e2e8f0] bg-white px-1.5 py-0.5 font-mono text-[10.5px] text-[#475569]">
                    {workspace.appNodeCode ?? "unassigned"}
                  </span>
                </div>

                <div className="space-y-4 p-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <UsageMeter
                      label="Storage"
                      usedLabel={formatStorageBytes(storageUsedBytes)}
                      limitLabel={formatStorageBytes(workspace.storageQuotaBytes)}
                      percent={storagePct}
                    />
                    <UsageMeter
                      label="Seats"
                      usedLabel={`${workspace.activeSeats} active`}
                      limitLabel={`${workspace.seatLimit} max`}
                      percent={seatPct}
                    />
                  </div>

                  {/* Workspace Endpoint Row */}
                  <div className="flex flex-col gap-2 rounded-md border border-[#e2e8f0] bg-[#f4f6f9] px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-2 font-mono text-[12px] text-[#0f172a]">
                      <Server
                        className="h-3.5 w-3.5 shrink-0 text-[#0f6cbd]"
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {workspace.launchUrl ?? "Workspace URL pending"}
                      </span>
                    </div>
                    {workspace.launchUrl && (
                      <CopyChip value={workspace.launchUrl} className="shrink-0 self-start sm:self-auto" />
                    )}
                  </div>

                  {/* Compact Telemetry Strip */}
                  {usage && (
                    <div className="grid grid-cols-3 divide-x divide-[#e2e8f0] overflow-hidden rounded-md border border-[#e2e8f0] bg-[#f8fafc]">
                      <div className="px-3 py-2">
                        <div className="text-[10.5px] font-medium uppercase tracking-[0.05em] text-[#64748b]">
                          Files
                        </div>
                        <div className="mt-0.5 font-mono text-[14px] font-semibold text-[#0f172a] tabular-nums">
                          {usage.fileCount.toLocaleString()}
                        </div>
                      </div>
                      <div className="px-3 py-2">
                        <div className="text-[10.5px] font-medium uppercase tracking-[0.05em] text-[#64748b]">
                          OCR / mo
                        </div>
                        <div className="mt-0.5 font-mono text-[14px] font-semibold text-[#0f172a] tabular-nums">
                          {usage.ocrPagesMonth.toLocaleString()}
                        </div>
                      </div>
                      <div className="px-3 py-2">
                        <div className="text-[10.5px] font-medium uppercase tracking-[0.05em] text-[#64748b]">
                          AI queries
                        </div>
                        <div className="mt-0.5 font-mono text-[14px] font-semibold text-[#0f172a] tabular-nums">
                          {usage.aiQueriesMonth.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Entitled Capabilities Matrix */}
              <div className="xt-console-panel overflow-hidden rounded-lg lg:col-span-5">
                <div className="flex items-center justify-between gap-2 border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-2.5">
                  <h2 className="font-heading text-[13px] font-bold tracking-[-0.01em] text-[#0f172a]">
                    Entitlements
                  </h2>
                  <span className="font-mono text-[10.5px] font-medium text-[#64748b] tabular-nums">
                    {enabledFeatureCount}/{featureEntries.length} active
                  </span>
                </div>

                <ul className="divide-y divide-[#eef2f6] text-[12.5px]">
                  {featureEntries.map(([key, label]) => {
                    const enabled = Boolean(subscription.features[key]);
                    return (
                      <li
                        key={key}
                        className="flex items-center justify-between gap-2 px-4 py-2"
                      >
                        <span
                          className={
                            enabled ? "font-medium text-[#0f172a]" : "text-[#94a3b8]"
                          }
                        >
                          {label}
                        </span>
                        {enabled ? (
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#edf7ed] text-[#107c10]">
                            <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
                          </span>
                        ) : (
                          <Minus
                            className="h-3.5 w-3.5 shrink-0 text-[#cbd5e1]"
                            aria-hidden="true"
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </TabsContent>

          {/* TAB 2: INVOICES */}
          <TabsContent value="billing" className="mt-0">
            <BillingPanel workspaceId={workspace.id} invoices={invoices} />
          </TabsContent>

          {/* TAB 3: TEAM */}
          {workspace.orgType !== "individual" && (
            <TabsContent value="team" className="mt-0">
              <TeamPanel workspaceId={workspace.id} canManageTeam={canManage} />
            </TabsContent>
          )}

          {/* TAB 4: SETTINGS (Clean key-value specification sheet) */}
          <TabsContent value="settings" className="mt-0">
            <div className="xt-console-panel overflow-hidden rounded-lg">
              <div className="flex items-center justify-between gap-2 border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-2.5">
                <h2 className="font-heading text-[13px] font-bold tracking-[-0.01em] text-[#0f172a]">
                  Account Details
                </h2>
                <span className="font-mono text-[10.5px] uppercase text-[#64748b]">
                  {workspace.orgType}
                </span>
              </div>

              <dl className="divide-y divide-[#eef2f6] text-[13px]">
                {[
                  {
                    label: "Account name",
                    value: (
                      <span className="font-semibold text-[#0f172a]">
                        {workspace.organizationName}
                      </span>
                    ),
                  },
                  {
                    label: "Workspace ID",
                    value: (
                      <CopyChip
                        value={workspace.id}
                        label={workspace.id}
                        className="max-w-full truncate"
                      />
                    ),
                  },
                  {
                    label: "Contact phone",
                    value: (
                      <span className="inline-flex flex-wrap items-center gap-2 font-mono text-[12.5px] text-[#0f172a]">
                        <span>{workspace.contactPhone || "—"}</span>
                        {workspace.phoneVerified && (
                          <Badge variant="success">Verified</Badge>
                        )}
                      </span>
                    ),
                  },
                  {
                    label: "Region",
                    value: (
                      <span className="font-mono font-semibold text-[#0f172a]">
                        {workspace.countryCode}
                      </span>
                    ),
                  },
                  {
                    label: "Tax ID / VAT / GST",
                    value: (
                      <span className="font-mono text-[12.5px] text-[#0f172a]">
                        {workspace.taxId || "—"}
                      </span>
                    ),
                  },
                  {
                    label: "App node",
                    value: (
                      <span className="font-mono text-[12.5px] text-[#0f172a]">
                        {workspace.appNodeCode || "Pending assignment"}
                      </span>
                    ),
                  },
                  {
                    label: "Workspace URL",
                    value: workspace.launchUrl ? (
                      <CopyChip
                        value={workspace.launchUrl}
                        className="max-w-full truncate"
                      />
                    ) : (
                      <span className="text-[#64748b]">Pending assignment</span>
                    ),
                  },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="grid grid-cols-1 gap-1 px-4 py-2.5 sm:grid-cols-[200px_minmax(0,1fr)] sm:items-center sm:gap-4"
                  >
                    <dt className="text-[12px] font-medium text-[#64748b]">
                      {row.label}
                    </dt>
                    <dd className="min-w-0">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
