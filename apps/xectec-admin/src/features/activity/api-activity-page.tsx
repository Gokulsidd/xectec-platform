"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Info,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  CopyChip,
  DataTableFrame,
  FilterToolbar,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  toast,
} from "@xectec/ui";
import { ActionTooltip } from "@/components/shell/action-tooltip";
import { AdminPageBar } from "@/components/shell/admin-page-bar";
import { canPerformOpsMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi, type ApiActivityItem } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

const CATEGORY_FILTERS = [
  { value: "all", label: "All" },
  { value: "auth", label: "Auth" },
  { value: "onboarding", label: "Onboarding" },
  { value: "data_plane", label: "Data Plane" },
  { value: "outbox_push", label: "Outbox" },
  { value: "billing", label: "Billing" },
  { value: "console", label: "Console" },
  { value: "jwks", label: "JWKS" },
  { value: "catalog", label: "Catalog" },
  { value: "admin", label: "Admin" },
];

function formatTimeMs(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString("en-GB", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

function getStatusVariant(
  code: number
): "success" | "warning" | "danger" | "neutral" {
  if (code >= 200 && code < 300) return "success";
  if (code >= 400 && code < 500) return "warning";
  if (code >= 500 || code === 0) return "danger";
  return "neutral";
}

function getMethodTone(method: string): string {
  switch (method.toUpperCase()) {
    case "POST":
      return "bg-[var(--xt-brand-soft)] text-[var(--xt-brand-deep)] border-[var(--xt-brand)]/25";
    case "PATCH":
    case "PUT":
      return "bg-[var(--xt-warning-soft)] text-[var(--xt-warning)] border-[var(--xt-warning)]/25";
    case "DELETE":
      return "bg-[var(--xt-danger-soft)] text-[var(--xt-danger)] border-[var(--xt-danger)]/25";
    default:
      return "bg-[var(--xt-surface-subtle)] text-[var(--xt-ink-secondary)] border-[var(--xt-border)]";
  }
}

export function ApiActivityMonitorView() {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const canOps = canPerformOpsMutation(admin?.role);

  const [category, setCategory] = React.useState("all");
  const [search, setSearch] = React.useState("");
  const [livePolling, setLivePolling] = React.useState(true);

  const activityQuery = useQuery({
    queryKey: adminQueryKeys.apiActivity(category),
    queryFn: () => adminApi.listApiActivity(category, 150),
    refetchInterval: livePolling ? 2500 : false,
  });

  const clearMutation = useMutation({
    mutationFn: () => adminApi.clearApiActivity(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "api-activity"] });
      toast.success(`Cleared ${res.cleared} activity log entries.`);
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const filtered = React.useMemo<ApiActivityItem[]>(() => {
    const q = search.trim().toLowerCase();
    const list = activityQuery.data?.items ?? [];
    if (!q) return list;
    return list.filter(
      (item) =>
        item.path.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.method.toLowerCase().includes(q) ||
        item.actorType.toLowerCase().includes(q) ||
        String(item.statusCode).includes(q) ||
        (item.detail ?? "").toLowerCase().includes(q)
    );
  }, [activityQuery.data, search]);

  return (
    <div className="space-y-3">
      <AdminPageBar
        title="API Activity"
        meta={
          <div className="flex items-center gap-1.5">
            <span className="rounded border border-[#d8e0ea] bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#475569] tabular-nums">
              {filtered.length}
            </span>
            <ActionTooltip label="Last 300 calls. Passwords, JWTs, cookies, OTP codes, and HMAC signatures are redacted automatically.">
              <button
                type="button"
                aria-label="Redaction info"
                className="inline-flex h-5 w-5 items-center justify-center rounded text-[#64748b] hover:bg-[#e2e8f0] hover:text-[#0f172a]"
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            </ActionTooltip>
          </div>
        }
        actions={
          <>
            <ActionTooltip
              label={
                livePolling
                  ? "Pause automatic 2.5s polling"
                  : "Resume live 2.5s polling"
              }
            >
              <Button
                variant={livePolling ? "primary" : "secondary"}
                size="sm"
                className="h-7.5 px-2.5 text-[12px]"
                onClick={() => setLivePolling((v) => !v)}
              >
                {livePolling ? (
                  <>
                    <Pause className="h-3 w-3" aria-hidden="true" />
                    Live
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3" aria-hidden="true" />
                    Paused
                  </>
                )}
              </Button>
            </ActionTooltip>
            <ActionTooltip label="Fetch latest API activity">
              <Button
                variant="secondary"
                size="sm"
                className="h-7.5 w-7.5 p-0"
                onClick={() => void activityQuery.refetch()}
                disabled={activityQuery.isFetching}
                aria-label="Refresh activity"
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5",
                    activityQuery.isFetching && "animate-spin"
                  )}
                  aria-hidden="true"
                />
              </Button>
            </ActionTooltip>
            {canOps && (
              <ActionTooltip label="Clear captured activity log entries">
                <Button
                  variant="danger-outline"
                  size="sm"
                  className="h-7.5 w-7.5 p-0"
                  onClick={() => clearMutation.mutate()}
                  disabled={clearMutation.isPending}
                  aria-label="Clear activity log"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </ActionTooltip>
            )}
          </>
        }
      />

      <DataTableFrame
        className="border-[#cfd8e3] shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        isLoading={activityQuery.isLoading}
        error={
          activityQuery.isError ? getAdminErrorMessage(activityQuery.error) : null
        }
        onRetry={() => void activityQuery.refetch()}
        isEmpty={filtered.length === 0}
        emptyTitle="No calls captured yet"
        emptyDescription="Trigger a registration, sign-in, or webhook push to see traffic here."
        onResetFilters={() => {
          setCategory("all");
          setSearch("");
        }}
        skeletonColumns={6}
        toolbar={
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search path, summary, status, or actor..."
            filters={CATEGORY_FILTERS}
            activeFilter={category}
            onFilterChange={setCategory}
          />
        }
      >
        <Table className="text-[12px]">
          <TableHeader>
            <TableRow className="bg-[#f8fafc] hover:bg-[#f8fafc]">
              <TableHead className="h-8 whitespace-nowrap px-3">Time</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2">Dir</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2">Actor</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2">Method</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2">Endpoint</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2">Tag</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2">Summary</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2 text-right">Status</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2 text-right">Latency</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-3 text-right">Req ID</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((item) => {
              const isOutbound = item.direction === "outbound";
              return (
                <TableRow
                  key={`${item.id}-${item.timestamp}`}
                  className="hover:bg-[#f8fafc]"
                >
                  <TableCell className="whitespace-nowrap px-3 py-1.5 font-mono text-[11px] tabular-nums text-[#475569]">
                    {formatTimeMs(item.timestamp)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-1.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                        isOutbound
                          ? "bg-[#e8f1fb] text-[#0c4e8c]"
                          : "bg-[#f1f5f9] text-[#475569]"
                      )}
                    >
                      {isOutbound ? (
                        <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                      ) : (
                        <ArrowDownLeft className="h-2.5 w-2.5" aria-hidden="true" />
                      )}
                      {isOutbound ? "OUT" : "IN"}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-1.5 font-mono text-[11px] text-[#64748b]">
                    {item.actorType}
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-1.5">
                    <span
                      className={cn(
                        "inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none",
                        getMethodTone(item.method)
                      )}
                    >
                      {item.method}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-[260px] px-2 py-1.5">
                    <span
                      className="block truncate font-mono text-[11px] font-medium text-[#0f172a]"
                      title={item.detail ? `${item.path}\n${item.detail}` : item.path}
                    >
                      {item.path}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-1.5">
                    <Badge variant="neutral" className="px-1.5 py-0 font-mono text-[10px]">
                      {item.category}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-[260px] px-2 py-1.5">
                    <span
                      className="block truncate text-[11.5px] text-[#334155]"
                      title={item.summary}
                    >
                      {item.summary}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-1.5 text-right">
                    <Badge
                      variant={getStatusVariant(item.statusCode)}
                      className="px-1.5 py-0 font-mono text-[10.5px] tabular-nums"
                    >
                      {item.statusCode === 0 ? "ERR" : item.statusCode}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-1.5 text-right font-mono text-[11px] tabular-nums text-[#64748b]">
                    {item.durationMs}ms
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-3 py-1.5 text-right">
                    <CopyChip value={item.id} label={item.id.slice(0, 8)} />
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
