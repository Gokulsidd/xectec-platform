"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, Server, SlidersHorizontal } from "lucide-react";
import {
  Badge,
  Button,
  DataTableFrame,
  FilterToolbar,
  PageHeader,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  UsageMeter,
  cn,
} from "@xectec/ui";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatBytes, formatShortDate } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";
import { WorkspaceControlSheet } from "./workspace-control-sheet";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "trialing", label: "Trialing" },
  { value: "pending_payment", label: "Pending Payment" },
  { value: "grace_read_only", label: "Grace Read-Only" },
  { value: "suspended", label: "Suspended" },
];

export function WorkspacesPageView() {
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [selectedWorkspaceId, setSelectedWorkspaceId] = React.useState<string | null>(null);

  const workspacesQuery = useQuery({
    queryKey: adminQueryKeys.workspaces({ search, status: statusFilter }),
    queryFn: () =>
      adminApi.listWorkspaces({
        search: search.trim() || undefined,
        status: statusFilter,
      }),
  });

  const nodesQuery = useQuery({
    queryKey: adminQueryKeys.appNodes,
    queryFn: () => adminApi.listAppNodes(),
    staleTime: 30_000,
  });

  const items = workspacesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Subscription Control Center"
        title="Organizations & Workspaces"
        subtitle="Inspect every tenant's subscription tier, regional app node (app1/app2), live seat & storage usage, and apply instant overrides or suspensions."
        actions={
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Action Queue
              </Link>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void workspacesQuery.refetch();
                void nodesQuery.refetch();
              }}
              disabled={workspacesQuery.isFetching}
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  workspacesQuery.isFetching && "animate-spin"
                )}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        }
      />

      <DataTableFrame
        isLoading={workspacesQuery.isLoading}
        error={
          workspacesQuery.isError ? getAdminErrorMessage(workspacesQuery.error) : null
        }
        onRetry={() => void workspacesQuery.refetch()}
        isEmpty={items.length === 0}
        emptyTitle="No matching workspaces"
        emptyDescription="Adjust your search term or status filter."
        onResetFilters={() => {
          setSearch("");
          setStatusFilter("all");
        }}
        skeletonColumns={6}
        toolbar={
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search organization name or UUID..."
            filters={STATUS_FILTERS}
            activeFilter={statusFilter}
            onFilterChange={setStatusFilter}
          />
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Organization</TableHead>
              <TableHead>Plan &amp; Renewal</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>App Node</TableHead>
              <TableHead>Seats &amp; Storage</TableHead>
              <TableHead className="text-right">Control</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map(({ workspace, subscription, usage, statusDetail }) => {
              const seatPct = Math.round(
                (workspace.activeSeats / Math.max(1, workspace.seatLimit)) * 100
              );
              const storagePct = usage?.storagePct ?? 0;

              return (
                <TableRow key={workspace.id}>
                  <TableCell>
                    <div className="font-semibold text-[var(--xt-ink)]">
                      {workspace.organizationName}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                      {workspace.countryCode} · {workspace.orgType}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="info">{subscription.planName}</Badge>
                      <span className="text-xs capitalize text-[var(--xt-ink-muted)]">
                        {subscription.billingCycle}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[var(--xt-ink-muted)]">
                      {subscription.trialEndsAt
                        ? `Trial ends ${formatShortDate(subscription.trialEndsAt)}`
                        : subscription.periodEndAt
                          ? `Renews ${formatShortDate(subscription.periodEndAt)}`
                          : "Perpetual"}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[260px]">
                    <StatusBadge status={workspace.status} />
                    {statusDetail && (
                      <p className="mt-1 text-[11px] leading-snug text-[var(--xt-ink-secondary)]">
                        {statusDetail}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    {workspace.appNodeCode ? (
                      <div>
                        <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--xt-ink)]">
                          <Server className="h-3.5 w-3.5 text-[var(--xt-brand)]" />
                          <span>{workspace.appNodeCode}</span>
                        </div>
                        {workspace.launchUrl && (
                          <div className="mt-0.5 font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                            {workspace.launchUrl.replace(/^https?:\/\//, "")}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-[var(--xt-ink-muted)]">Unassigned</span>
                    )}
                  </TableCell>
                  <TableCell className="min-w-[200px] space-y-2">
                    <UsageMeter
                      label="Seats"
                      usedLabel={`${workspace.activeSeats}`}
                      limitLabel={`${workspace.seatLimit}`}
                      percent={seatPct}
                    />
                    <UsageMeter
                      label="Storage"
                      usedLabel={formatBytes(usage?.storageUsedBytes ?? 0)}
                      limitLabel={formatBytes(workspace.storageQuotaBytes)}
                      percent={storagePct}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setSelectedWorkspaceId(workspace.id)}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                      Manage
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </DataTableFrame>

      <WorkspaceControlSheet
        workspaceId={selectedWorkspaceId}
        appNodes={nodesQuery.data ?? []}
        onClose={() => setSelectedWorkspaceId(null)}
      />
    </div>
  );
}
