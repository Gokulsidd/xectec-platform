"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  PhoneCall,
  RefreshCw,
  User,
} from "lucide-react";
import {
  Badge,
  Button,
  DataTableFrame,
  FilterToolbar,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
} from "@xectec/ui";
import { ActionTooltip } from "@/components/shell/action-tooltip";
import { AdminPageBar } from "@/components/shell/admin-page-bar";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatBytes, formatShortDate } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "queued_registration", label: "Queued" },
  { value: "trialing", label: "Trial" },
  { value: "trial_expired", label: "Expired" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
  { value: "rejected", label: "Rejected" },
];

export function CustomersPageView() {
  const searchParams = useSearchParams();
  const initialStatus = searchParams.get("status") ?? "all";

  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState(initialStatus);

  React.useEffect(() => {
    const paramStatus = searchParams.get("status");
    if (paramStatus) setStatusFilter(paramStatus);
  }, [searchParams]);

  const customersQuery = useQuery({
    queryKey: adminQueryKeys.workspaces({ search, status: statusFilter }),
    queryFn: () =>
      adminApi.listCustomers({
        search: search.trim() || undefined,
        status: statusFilter,
      }),
  });

  const items = customersQuery.data ?? [];
  const queuedCount = items.filter(
    (i) => i.workspace.status === "queued_registration"
  ).length;

  return (
    <div className="space-y-3">
      <AdminPageBar
        title="Customers"
        meta={
          <span className="rounded border border-[#d8e0ea] bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#475569] tabular-nums">
            {items.length}
          </span>
        }
        actions={
          <>
            {queuedCount > 0 && statusFilter !== "queued_registration" && (
              <ActionTooltip label="Filter to registrations awaiting verification call">
                <Button
                  variant="brand-outline"
                  size="sm"
                  className="h-7.5 px-2.5 text-[12px]"
                  onClick={() => setStatusFilter("queued_registration")}
                >
                  <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                  {queuedCount} Queued
                </Button>
              </ActionTooltip>
            )}
            <ActionTooltip label="Refresh customer list">
              <Button
                variant="secondary"
                size="sm"
                className="h-7.5 w-7.5 p-0"
                onClick={() => void customersQuery.refetch()}
                disabled={customersQuery.isFetching}
                aria-label="Refresh customers"
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5",
                    customersQuery.isFetching && "animate-spin"
                  )}
                  aria-hidden="true"
                />
              </Button>
            </ActionTooltip>
          </>
        }
      />

      <DataTableFrame
        className="border-[#cfd8e3] shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        isLoading={customersQuery.isLoading}
        error={
          customersQuery.isError ? getAdminErrorMessage(customersQuery.error) : null
        }
        onRetry={() => void customersQuery.refetch()}
        isEmpty={items.length === 0}
        emptyTitle="No matching customers"
        emptyDescription="Adjust your search term or status filter."
        onResetFilters={() => {
          setSearch("");
          setStatusFilter("all");
        }}
        skeletonColumns={10}
        toolbar={
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search name, email, phone, or tax ID..."
            filters={STATUS_FILTERS}
            activeFilter={statusFilter}
            onFilterChange={setStatusFilter}
          />
        }
      >
        <Table className="text-[12px]">
          <TableHeader>
            <TableRow className="bg-[#f8fafc] hover:bg-[#f8fafc]">
              <TableHead className="h-8 whitespace-nowrap px-3">Customer</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Type</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">CC</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Email</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Phone</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Plan</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Key Date</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Status</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Node</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5 text-right">Seats</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5 text-right">Storage</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-3 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map(({ workspace, subscription, usage, statusDetail }) => {
              const isQueued = workspace.status === "queued_registration";
              const isIndividual = workspace.orgType === "individual";
              const seatPct = Math.min(
                100,
                Math.round((workspace.activeSeats / Math.max(1, workspace.seatLimit)) * 100)
              );
              const storagePct = usage
                ? Math.min(
                    100,
                    Math.round(
                      (usage.storageUsedBytes / Math.max(1, workspace.storageQuotaBytes)) * 100
                    )
                  )
                : 0;
              const planLabel = isQueued
                ? workspace.requestedPlanCode || subscription.planName
                : subscription.planName;
              const cycleShort = subscription.billingCycle === "monthly" ? "mo" : "yr";

              const keyDateLabel = isQueued
                ? formatShortDate(workspace.createdAt)
                : subscription.trialEndsAt
                  ? formatShortDate(subscription.trialEndsAt)
                  : subscription.periodEndAt
                    ? formatShortDate(subscription.periodEndAt)
                    : "—";

              const keyDateTag = isQueued
                ? "Reg"
                : subscription.trialEndsAt
                  ? "Trial"
                  : subscription.periodEndAt
                    ? "End"
                    : "";

              const keyDateTooltip = isQueued
                ? `Registered ${formatShortDate(workspace.createdAt)}`
                : subscription.trialEndsAt
                  ? `Free trial ends ${formatShortDate(subscription.trialEndsAt)}`
                  : subscription.periodEndAt
                    ? `Current period ends ${formatShortDate(subscription.periodEndAt)}`
                    : "No date scheduled";

              return (
                <TableRow
                  key={workspace.id}
                  className={cn(
                    "hover:bg-[#f8fafc]",
                    isQueued && "bg-[#eff6ff]/45 hover:bg-[#eff6ff]/80"
                  )}
                >
                  {/* Customer Name */}
                  <TableCell className="max-w-[190px] px-3 py-2">
                    <div className="flex items-center gap-2">
                      {isIndividual ? (
                        <User
                          className="h-3.5 w-3.5 shrink-0 text-[#64748b]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Building2
                          className="h-3.5 w-3.5 shrink-0 text-[#0f6cbd]"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0">
                        <Link
                          href={`/customers/${workspace.id}`}
                          className="block truncate font-semibold text-[#0f172a] hover:text-[#0f6cbd] hover:underline"
                          title={workspace.organizationName}
                        >
                          {workspace.organizationName}
                        </Link>
                        {workspace.taxId && (
                          <span className="block truncate font-mono text-[10px] text-[#64748b]">
                            {workspace.taxId}
                          </span>
                        )}
                      </div>
                    </div>
                  </TableCell>

                  {/* Type */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2 text-[11px] font-medium text-[#475569]">
                    {isIndividual ? "Solo" : "Org"}
                  </TableCell>

                  {/* Region */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2 font-mono text-[11px] font-medium text-[#334155]">
                    {workspace.countryCode}
                  </TableCell>

                  {/* Email */}
                  <TableCell className="max-w-[190px] px-2.5 py-2">
                    <div className="flex items-center gap-1">
                      <span
                        className="truncate font-mono text-[11px] text-[#0f172a]"
                        title={workspace.ownerEmail ?? undefined}
                      >
                        {workspace.ownerEmail ?? "—"}
                      </span>
                      {workspace.ownerEmailVerified && (
                        <ActionTooltip label="Email verified via OTP">
                          <CheckCircle2
                            className="h-3 w-3 shrink-0 text-[#107c10]"
                            aria-label="Email verified"
                          />
                        </ActionTooltip>
                      )}
                    </div>
                  </TableCell>

                  {/* Phone */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2">
                    <div className="flex items-center gap-1 font-mono text-[11px] text-[#334155] tabular-nums">
                      <span>{workspace.contactPhone ?? "—"}</span>
                      {workspace.phoneVerified && (
                        <ActionTooltip label="Phone verified">
                          <CheckCircle2
                            className="h-3 w-3 shrink-0 text-[#107c10]"
                            aria-label="Phone verified"
                          />
                        </ActionTooltip>
                      )}
                    </div>
                  </TableCell>

                  {/* Plan */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2">
                    <div className="inline-flex items-center gap-1">
                      <Badge variant="info" className="px-1.5 py-0 text-[10.5px] capitalize">
                        {planLabel}
                      </Badge>
                      {!isQueued && (
                        <span className="font-mono text-[10px] text-[#64748b]">
                          /{cycleShort}
                        </span>
                      )}
                    </div>
                  </TableCell>

                  {/* Key Date */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2">
                    <ActionTooltip label={keyDateTooltip}>
                      <div className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
                        {keyDateTag && (
                          <span className="text-[10px] text-[#64748b]">
                            {keyDateTag}
                          </span>
                        )}
                        <span className="text-[#0f172a]">{keyDateLabel}</span>
                      </div>
                    </ActionTooltip>
                  </TableCell>

                  {/* Status (full statusDetail moved to tooltip!) */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2">
                    {statusDetail ? (
                      <ActionTooltip label={statusDetail}>
                        <span className="inline-flex">
                          <StatusBadge
                            status={workspace.status}
                            className="px-2 py-0.5 text-[10.5px]"
                          />
                        </span>
                      </ActionTooltip>
                    ) : (
                      <StatusBadge
                        status={workspace.status}
                        className="px-2 py-0.5 text-[10.5px]"
                      />
                    )}
                  </TableCell>

                  {/* Node */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2 font-mono text-[11px] text-[#475569]">
                    {workspace.launchUrl
                      ? workspace.appNodeCode ?? "manual"
                      : <span className="text-[#94a3b8]">—</span>}
                  </TableCell>

                  {/* Seats */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2 text-right">
                    {workspace.launchUrl ? (
                      <ActionTooltip label={`${seatPct}% of ${workspace.seatLimit} seats allocated`}>
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className="font-mono text-[11px] font-medium text-[#0f172a] tabular-nums">
                            {workspace.activeSeats}/{workspace.seatLimit}
                          </span>
                          <span className="h-1 w-10 overflow-hidden rounded-full bg-[#e2e8f0]">
                            <span
                              className={cn(
                                "block h-full rounded-full",
                                seatPct >= 95
                                  ? "bg-[#c42b1c]"
                                  : seatPct >= 80
                                    ? "bg-[#b45309]"
                                    : "bg-[#0f6cbd]"
                              )}
                              style={{ width: `${seatPct}%` }}
                            />
                          </span>
                        </div>
                      </ActionTooltip>
                    ) : (
                      <span className="font-mono text-[11px] text-[#94a3b8]">—</span>
                    )}
                  </TableCell>

                  {/* Storage */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2 text-right">
                    {workspace.launchUrl && usage ? (
                      <ActionTooltip
                        label={`${formatBytes(usage.storageUsedBytes)} of ${formatBytes(workspace.storageQuotaBytes)} (${storagePct}%)`}
                      >
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className="font-mono text-[11px] font-medium text-[#0f172a] tabular-nums">
                            {formatBytes(usage.storageUsedBytes)}
                          </span>
                          <span className="h-1 w-10 overflow-hidden rounded-full bg-[#e2e8f0]">
                            <span
                              className={cn(
                                "block h-full rounded-full",
                                storagePct >= 95
                                  ? "bg-[#c42b1c]"
                                  : storagePct >= 85
                                    ? "bg-[#b45309]"
                                    : "bg-[#107c10]"
                              )}
                              style={{ width: `${storagePct}%` }}
                            />
                          </span>
                        </div>
                      </ActionTooltip>
                    ) : (
                      <span className="font-mono text-[11px] text-[#94a3b8]">—</span>
                    )}
                  </TableCell>

                  {/* Action */}
                  <TableCell className="whitespace-nowrap px-3 py-2 text-right">
                    <ActionTooltip
                      label={
                        isQueued
                          ? "Review registration, verify phone, and start trial"
                          : "Open customer subscription & workspace controls"
                      }
                      side="left"
                    >
                      <Button
                        asChild
                        size="xs"
                        variant={isQueued ? "primary" : "secondary"}
                        className="h-7 px-2 text-[11.5px]"
                      >
                        <Link href={`/customers/${workspace.id}`}>
                          {isQueued ? "Review" : "Open"}
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </Button>
                    </ActionTooltip>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </DataTableFrame>
    </div>
  );
}
