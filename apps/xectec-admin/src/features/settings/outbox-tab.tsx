"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, RefreshCw, RotateCcw, Send } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  CopyChip,
  DataTableFrame,
  FilterToolbar,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@xectec/ui";
import { canPerformOpsMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatDateTime } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

const STATUS_FILTERS = [
  { value: "all", label: "All Events" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
  { value: "dead_letter", label: "Dead Letter" },
  { value: "delivered", label: "Delivered" },
];

const OUTBOX_STATUS_REASON: Record<string, string> = {
  pending: "Queued — waiting for next webhook relay to App Node",
  delivered: "Confirmed 200 OK by App Node bridge webhook",
  failed: "Delivery attempt failed — automatic exponential backoff scheduled",
  dead_letter: "Max retries exhausted — check App Node health & click Retry",
};

export function OutboxTab() {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const role = admin?.role;
  const canViewOutbox = role !== "finance_admin";
  const canOps = canPerformOpsMutation(role);

  const [statusFilter, setStatusFilter] = React.useState("all");
  const [search, setSearch] = React.useState("");

  const outboxQuery = useQuery({
    queryKey: adminQueryKeys.outbox(statusFilter),
    queryFn: () => adminApi.listOutbox(statusFilter),
    enabled: canViewOutbox,
  });

  const relayMutation = useMutation({
    mutationFn: () => adminApi.relayOutboxNow(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "outbox"] });
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.overview });
      toast.success(
        `Outbox flushed: ${res.delivered} delivered, ${res.failed} failed, ${res.deadLetter} dead-letter.`
      );
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const retryMutation = useMutation({
    mutationFn: (eventId: string) => adminApi.retryOutbox(eventId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "outbox"] });
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.overview });
      toast.success("Event requeued for immediate relay.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  if (!canViewOutbox) {
    return (
      <Alert variant="info">
        <Lock className="h-4 w-4" aria-hidden="true" />
        <AlertTitle>Restricted to Operations &amp; Support</AlertTitle>
        <AlertDescription>
          The Workspace Outbox Sync Queue is accessible to Super Admin, Ops Admin, and Support Read-Only roles.
        </AlertDescription>
      </Alert>
    );
  }

  const rawEvents = outboxQuery.data ?? [];
  const filteredEvents = search.trim()
    ? rawEvents.filter((ev) => {
        const q = search.trim().toLowerCase();
        return (
          ev.eventType.toLowerCase().includes(q) ||
          ev.workspaceId.toLowerCase().includes(q) ||
          ev.idempotencyKey.toLowerCase().includes(q) ||
          (ev.lastError ?? "").toLowerCase().includes(q)
        );
      })
    : rawEvents;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-sm font-bold text-[var(--xt-ink)]">
            Transactional Outbox Sync Queue
          </h2>
          <p className="text-xs text-[var(--xt-ink-secondary)]">
            HMAC-signed webhook events pushed from Control Plane to regional App Workspace nodes (provisions, Ed25519 entitlement updates, user revocations).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void outboxQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          {canOps && (
            <Button
              size="sm"
              disabled={relayMutation.isPending}
              onClick={() => relayMutation.mutate()}
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {relayMutation.isPending ? "Relaying..." : "Flush Outbox Now"}
            </Button>
          )}
        </div>
      </div>

      <DataTableFrame
        toolbar={
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Filter by event type, workspace ID, or error..."
            filters={STATUS_FILTERS}
            activeFilter={statusFilter}
            onFilterChange={setStatusFilter}
          />
        }
        isLoading={outboxQuery.isLoading}
        error={outboxQuery.isError ? getAdminErrorMessage(outboxQuery.error) : null}
        onRetry={() => void outboxQuery.refetch()}
        isEmpty={filteredEvents.length === 0}
        emptyTitle="No outbox events match"
        emptyDescription="All workspace synchronization events have been delivered or no events match the current filter."
        onResetFilters={
          statusFilter !== "all" || search
            ? () => {
                setStatusFilter("all");
                setSearch("");
              }
            : undefined
        }
        skeletonColumns={6}
        skeletonRows={5}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Event Type</TableHead>
              <TableHead>Workspace</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Attempts</TableHead>
              <TableHead>Last Error / Delivered</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredEvents.map((ev) => (
              <TableRow key={ev.id}>
                <TableCell>
                  <p className="font-mono text-xs font-semibold text-[var(--xt-ink)]">
                    {ev.eventType}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--xt-ink-muted)]">
                    {formatDateTime(ev.createdAt)}
                  </p>
                </TableCell>
                <TableCell>
                  <CopyChip
                    value={ev.workspaceId}
                    label={`${ev.workspaceId.slice(0, 13)}...`}
                  />
                </TableCell>
                <TableCell className="max-w-[230px]">
                  <StatusBadge status={ev.status} />
                  <p className="mt-1 text-[11px] leading-snug text-[var(--xt-ink-secondary)]">
                    {OUTBOX_STATUS_REASON[ev.status] ?? `Status: ${ev.status}`}
                  </p>
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {ev.attempts} / {ev.maxAttempts}
                </TableCell>
                <TableCell className="max-w-xs">
                  {ev.status === "delivered" ? (
                    <span className="text-xs text-[var(--xt-success)]">
                      Delivered {formatDateTime(ev.deliveredAt)}
                    </span>
                  ) : ev.lastError ? (
                    <p
                      className="truncate font-mono text-[11px] text-[var(--xt-danger)]"
                      title={ev.lastError}
                    >
                      {ev.lastError}
                    </p>
                  ) : (
                    <span className="text-xs text-[var(--xt-ink-muted)]">
                      Queued for relay
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {canOps && ev.status !== "delivered" ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={retryMutation.isPending}
                      onClick={() => retryMutation.mutate(ev.id)}
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Retry
                    </Button>
                  ) : (
                    <span className="text-[11px] text-[var(--xt-ink-muted)]">—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DataTableFrame>
    </div>
  );
}
