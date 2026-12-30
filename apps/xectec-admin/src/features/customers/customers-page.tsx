"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Mail,
  Phone,
  PhoneCall,
  RefreshCw,
  Server,
  User,
} from "lucide-react";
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

const STATUS_FILTERS = [
  { value: "all", label: "All Customers" },
  { value: "queued_registration", label: "Queued Registrations" },
  { value: "trialing", label: "Free Trial" },
  { value: "trial_expired", label: "Trial Expired" },
  { value: "active", label: "Active (Paid)" },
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
    <div className="space-y-6">
      <PageHeader
        eyebrow="Customer Onboarding & Plans"
        title="Customers & Plans"
        subtitle="Review queued self-serve registrations on a full-size page, verify phone & tax details, provision free trials, and manage active subscriptions."
        actions={
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Action Queue
              </Link>
            </Button>
            {queuedCount > 0 && statusFilter !== "queued_registration" && (
              <Button
                variant="brand-outline"
                size="sm"
                onClick={() => setStatusFilter("queued_registration")}
              >
                <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                {queuedCount} Queued
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void customersQuery.refetch()}
              disabled={customersQuery.isFetching}
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  customersQuery.isFetching && "animate-spin"
                )}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        }
      />

      <DataTableFrame
        isLoading={customersQuery.isLoading}
        error={
          customersQuery.isError ? getAdminErrorMessage(customersQuery.error) : null
        }
        onRetry={() => void customersQuery.refetch()}
        isEmpty={items.length === 0}
        emptyTitle="No matching customers"
        emptyDescription="Adjust your search term or status filter. New portal registrations appear under Queued Registrations automatically."
        onResetFilters={() => {
          setSearch("");
          setStatusFilter("all");
        }}
        skeletonColumns={6}
        toolbar={
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search customer, org name, email, or phone..."
            filters={STATUS_FILTERS}
            activeFilter={statusFilter}
            onFilterChange={setStatusFilter}
          />
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Customer / Organisation</TableHead>
              <TableHead>Verified Contact</TableHead>
              <TableHead>Plan &amp; Trial / Term</TableHead>
              <TableHead>Status &amp; Next Step</TableHead>
              <TableHead>App URL &amp; Seats</TableHead>
              <TableHead className="text-right">Open</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map(({ workspace, subscription, usage, statusDetail }) => {
              const isQueued = workspace.status === "queued_registration";
              const isIndividual = workspace.orgType === "individual";
              const seatPct = Math.round(
                (workspace.activeSeats / Math.max(1, workspace.seatLimit)) * 100
              );

              return (
                <TableRow
                  key={workspace.id}
                  className={cn(
                    isQueued && "bg-[var(--xt-brand-soft)]/25 hover:bg-[var(--xt-brand-soft)]/45"
                  )}
                >
                  <TableCell>
                    <div className="flex items-start gap-2.5">
                      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--xt-surface-subtle)] text-[var(--xt-brand)]">
                        {isIndividual ? (
                          <User className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </div>
                      <div>
                        <Link
                          href={`/customers/${workspace.id}`}
                          className="font-semibold text-[var(--xt-ink)] hover:text-[var(--xt-brand)] hover:underline"
                        >
                          {workspace.organizationName}
                        </Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--xt-ink-muted)]">
                          <Badge variant="neutral" className="capitalize">
                            {isIndividual ? "Individual" : "Organisation"}
                          </Badge>
                          <span className="font-mono">{workspace.countryCode}</span>
                          {workspace.taxId && (
                            <span className="font-mono">Tax: {workspace.taxId}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </TableCell>

                  <TableCell>
                    <div className="space-y-1 text-xs">
                      <div className="flex items-center gap-1.5 font-mono text-[var(--xt-ink)]">
                        <Mail className="h-3 w-3 text-[var(--xt-ink-muted)]" />
                        <span>{workspace.ownerEmail ?? "—"}</span>
                        {workspace.ownerEmailVerified && (
                          <CheckCircle2
                            className="h-3.5 w-3.5 text-[var(--xt-success)]"
                            aria-label="Email verified via OTP"
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[11.5px] text-[var(--xt-ink-secondary)]">
                        <Phone className="h-3 w-3 text-[var(--xt-ink-muted)]" />
                        <span>{workspace.contactPhone ?? "No phone"}</span>
                        {workspace.phoneVerified && (
                          <Badge variant="success" className="text-[10px]">
                            Verified
                          </Badge>
                        )}
                      </div>
                    </div>
                  </TableCell>

                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <Badge variant="info" className="capitalize">
                        {isQueued
                          ? workspace.requestedPlanCode || subscription.planName
                          : subscription.planName}
                      </Badge>
                      {!isQueued && (
                        <span className="text-xs capitalize text-[var(--xt-ink-muted)]">
                          {subscription.billingCycle}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[var(--xt-ink-muted)]">
                      {isQueued
                        ? `Registered ${formatShortDate(workspace.createdAt)}`
                        : subscription.trialEndsAt
                          ? `Trial ends ${formatShortDate(subscription.trialEndsAt)}`
                          : subscription.periodEndAt
                            ? `Renews ${formatShortDate(subscription.periodEndAt)}`
                            : "—"}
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

                  <TableCell className="min-w-[180px]">
                    {workspace.launchUrl ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-[var(--xt-ink)]">
                          <Server className="h-3.5 w-3.5 text-[var(--xt-brand)]" />
                          <span className="truncate max-w-[160px]">
                            {workspace.appNodeCode ?? "Manual URL"}
                          </span>
                        </div>
                        <UsageMeter
                          label="Seats"
                          usedLabel={`${workspace.activeSeats}`}
                          limitLabel={`${workspace.seatLimit}`}
                          percent={seatPct}
                        />
                        {usage && (
                          <div className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                            Storage: {formatBytes(usage.storageUsedBytes)} /{" "}
                            {formatBytes(workspace.storageQuotaBytes)}
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-[var(--xt-ink-muted)]">
                        Not provisioned yet
                      </span>
                    )}
                  </TableCell>

                  <TableCell className="text-right">
                    <Button
                      asChild
                      size="sm"
                      variant={isQueued ? "primary" : "secondary"}
                    >
                      <Link href={`/customers/${workspace.id}`}>
                        {isQueued ? "Review & Start Trial" : "Open Customer"}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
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
