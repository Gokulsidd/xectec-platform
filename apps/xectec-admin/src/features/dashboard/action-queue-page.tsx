"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CreditCard,
  HardDrive,
  PhoneCall,
  RefreshCw,
  Send,
  Terminal,
  Users,
} from "lucide-react";
import { Button, Skeleton, cn, toast } from "@xectec/ui";
import { ActionTooltip } from "@/components/shell/action-tooltip";
import { AdminPageBar } from "@/components/shell/admin-page-bar";
import { canPerformOpsMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

interface MetricCell {
  label: string;
  value: string | number;
  sub: string;
  tooltip: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
  href: string;
}

export function ActionQueueDashboard() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const canOps = canPerformOpsMutation(admin?.role);

  const overviewQuery = useQuery({
    queryKey: adminQueryKeys.overview,
    queryFn: () => adminApi.getOverview(),
  });

  const sweepMutation = useMutation({
    mutationFn: () => adminApi.runLifecycleSweep(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(
        `Sweep complete: ${res.trialsToGrace} trial(s) expired, ${res.expiredOverridesRecomputed} override(s) revoked.`
      );
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const relayMutation = useMutation({
    mutationFn: () => adminApi.relayOutboxNow(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(
        `Outbox flushed: ${res.delivered} delivered, ${res.failed} failed, ${res.deadLetter} dead-letter.`
      );
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const ov = overviewQuery.data;

  const attentionMetrics: MetricCell[] = ov
    ? [
        {
          label: "Queued",
          value: ov.queuedRegistrations,
          sub: "awaiting call",
          tooltip: "Open registrations waiting for verification call & trial start",
          icon: PhoneCall,
          tone: ov.queuedRegistrations > 0 ? "text-[#0f6cbd]" : "text-[#107c10]",
          href: "/customers?status=queued_registration",
        },
        {
          label: "Trial Expired",
          value: ov.trialExpiredWorkspaces,
          sub: "follow up",
          tooltip: "Trials past end date flagged for manual follow-up",
          icon: CalendarClock,
          tone: ov.trialExpiredWorkspaces > 0 ? "text-[#b45309]" : "text-[#64748b]",
          href: "/customers?status=trial_expired",
        },
        {
          label: "Pending Invoices",
          value: ov.pendingInvoices,
          sub: "unsettled",
          tooltip: "View pending invoices awaiting payment settlement",
          icon: CreditCard,
          tone: ov.pendingInvoices > 0 ? "text-[#b45309]" : "text-[#107c10]",
          href: "/payments?status=pending",
        },
        {
          label: "Failed Outbox",
          value: ov.failedOutboxEvents,
          sub: "sync errors",
          tooltip: "Inspect failed App Node webhook delivery events",
          icon: AlertTriangle,
          tone: ov.failedOutboxEvents > 0 ? "text-[#c42b1c]" : "text-[#107c10]",
          href: "/settings?tab=outbox",
        },
      ]
    : [];

  const summaryMetrics: MetricCell[] = ov
    ? [
        {
          label: "Active Paid",
          value: ov.activeWorkspaces,
          sub: `of ${ov.totalWorkspaces} total`,
          tooltip: "Filter customers to active paid subscriptions",
          icon: Building2,
          tone: "text-[#107c10]",
          href: "/customers?status=active",
        },
        {
          label: "Free Trials",
          value: ov.trialingWorkspaces,
          sub: `${ov.expiringIn14Days} due ≤14d`,
          tooltip: "Filter customers currently in active free trial",
          icon: CalendarClock,
          tone: "text-[#0f6cbd]",
          href: "/customers?status=trialing",
        },
        {
          label: "Storage ≥85%",
          value: ov.highStorageWorkspaces,
          sub: "near quota",
          tooltip: "View customers approaching assigned storage quota",
          icon: HardDrive,
          tone: ov.highStorageWorkspaces > 0 ? "text-[#b45309]" : "text-[#64748b]",
          href: "/customers",
        },
        {
          label: "Licensed Seats",
          value: ov.totalLicensedSeats.toLocaleString(),
          sub: "provisioned",
          tooltip: "Total licensed seats across all provisioned workspaces",
          icon: Users,
          tone: "text-[#64748b]",
          href: "/customers",
        },
      ]
    : [];

  const renderMetricGrid = (title: string, cells: MetricCell[]) => (
    <div className="xt-admin-panel overflow-hidden rounded-lg">
      <div className="border-b border-[#e2e8f0] bg-[#f8fafc] px-4 py-1.5">
        <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#64748b]">
          {title}
        </span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4">
        {cells.map((cell, idx) => {
          const Icon = cell.icon;
          return (
            <ActionTooltip key={cell.label} label={cell.tooltip} side="bottom">
              <button
                type="button"
                onClick={() => router.push(cell.href)}
                className={cn(
                  "flex flex-col px-4 py-3 text-left transition-colors hover:bg-[#f8fafc]",
                  idx % 2 === 1 && "border-l border-[#e2e8f0]",
                  idx >= 2 && "border-t border-[#e2e8f0] lg:border-t-0",
                  idx === 2 && "lg:border-l lg:border-[#e2e8f0]"
                )}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#64748b]">
                    {cell.label}
                  </span>
                  <Icon className={cn("h-3.5 w-3.5 shrink-0", cell.tone)} />
                </div>
                <div className="mt-1.5 flex w-full flex-wrap items-baseline justify-between gap-x-2">
                  <span className="font-heading text-[22px] font-bold leading-none tracking-[-0.03em] text-[#0f172a] tabular-nums">
                    {cell.value}
                  </span>
                  <span className="font-mono text-[10.5px] text-[#64748b]">
                    {cell.sub}
                  </span>
                </div>
              </button>
            </ActionTooltip>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-3.5">
      <AdminPageBar
        title="Action Queue"
        meta={
          ov && (
            <span className="rounded border border-[#d8e0ea] bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#475569] tabular-nums">
              {ov.totalWorkspaces} workspaces
            </span>
          )
        }
        actions={
          <>
            <ActionTooltip label="Inspect live Control Plane API calls">
              <Button
                variant="secondary"
                size="sm"
                className="h-7.5 px-2.5 text-[12px]"
                onClick={() => router.push("/activity")}
              >
                <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                API Activity
              </Button>
            </ActionTooltip>
            <ActionTooltip label="Refresh Action Queue metrics">
              <Button
                variant="secondary"
                size="sm"
                className="h-7.5 w-7.5 p-0"
                onClick={() => void overviewQuery.refetch()}
                disabled={overviewQuery.isFetching}
                aria-label="Refresh metrics"
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", overviewQuery.isFetching && "animate-spin")}
                  aria-hidden="true"
                />
              </Button>
            </ActionTooltip>
          </>
        }
      />

      {overviewQuery.isError ? (
        <div className="xt-admin-panel flex flex-col items-center justify-center rounded-lg py-10 text-center">
          <AlertTriangle className="h-7 w-7 text-[#c42b1c]" aria-hidden="true" />
          <p className="mt-2 font-heading text-sm font-bold text-[#0f172a]">
            Unable to load overview
          </p>
          <p className="mt-1 max-w-md text-xs text-[#64748b]">
            {getAdminErrorMessage(overviewQuery.error)}
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() => void overviewQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : overviewQuery.isLoading || !ov ? (
        <div className="space-y-3.5">
          <Skeleton className="h-[104px] w-full rounded-lg" />
          <Skeleton className="h-[104px] w-full rounded-lg" />
        </div>
      ) : (
        <>
          {renderMetricGrid("Needs Attention", attentionMetrics)}
          {renderMetricGrid("Portfolio", summaryMetrics)}

          {canOps && (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="xt-admin-panel flex items-center justify-between gap-3 rounded-lg px-4 py-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#0f172a]">
                    Lifecycle Sweep
                  </div>
                  <div className="truncate text-[11.5px] text-[#64748b]">
                    Flag expired trials &amp; revoke lapsed overrides.
                  </div>
                </div>
                <ActionTooltip label="Run trial expiration & override cleanup now (no auto-lockout)">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-8 shrink-0 text-[12px]"
                    disabled={sweepMutation.isPending}
                    onClick={() => sweepMutation.mutate()}
                  >
                    <RefreshCw
                      className={cn("h-3.5 w-3.5", sweepMutation.isPending && "animate-spin")}
                      aria-hidden="true"
                    />
                    {sweepMutation.isPending ? "Running..." : "Run Sweep"}
                  </Button>
                </ActionTooltip>
              </div>

              <div className="xt-admin-panel flex items-center justify-between gap-3 rounded-lg px-4 py-3">
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#0f172a]">
                    Outbox Relay
                  </div>
                  <div className="truncate text-[11.5px] text-[#64748b]">
                    Push queued signed events to regional App Nodes.
                  </div>
                </div>
                <ActionTooltip label="Deliver pending HMAC webhooks and Ed25519 entitlements to App Nodes">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-8 shrink-0 text-[12px]"
                    disabled={relayMutation.isPending}
                    onClick={() => relayMutation.mutate()}
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    {relayMutation.isPending ? "Relaying..." : "Flush Outbox"}
                  </Button>
                </ActionTooltip>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
