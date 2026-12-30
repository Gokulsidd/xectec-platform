"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  CopyChip,
  DataTableFrame,
  FilterToolbar,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  toast,
} from "@xectec/ui";
import { canPerformOpsMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi, type ApiActivityItem } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

const CATEGORY_FILTERS = [
  { value: "all", label: "All Calls" },
  { value: "auth", label: "Auth" },
  { value: "onboarding", label: "Onboarding" },
  { value: "data_plane", label: "Data Plane" },
  { value: "outbox_push", label: "Outbox Push" },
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
    <div className="space-y-5">
      <PageHeader
        eyebrow="Control Plane Live Telemetry"
        title="Backend API Activity Monitor"
        subtitle="Watch every background API call in real time — registration, Microsoft verification, Data Plane login resolution (/dp/auth/resolve), billing updates, and outbound Outbox webhook pushes to App Nodes."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Action Queue
              </Link>
            </Button>
            <Button
              variant={livePolling ? "primary" : "secondary"}
              size="sm"
              onClick={() => setLivePolling((v) => !v)}
            >
              {livePolling ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Live (2.5s)
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Paused
                </>
              )}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void activityQuery.refetch()}
              disabled={activityQuery.isFetching}
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  activityQuery.isFetching && "animate-spin"
                )}
                aria-hidden="true"
              />
              Refresh
            </Button>
            {canOps && (
              <Button
                variant="danger-outline"
                size="sm"
                onClick={() => clearMutation.mutate()}
                disabled={clearMutation.isPending}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </Button>
            )}
          </div>
        }
      />

      <Alert variant="info">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <AlertTitle>Redacted Live Stream (Last 300 Calls)</AlertTitle>
          <AlertDescription>
            Passwords, JWTs, cookies, OTP codes, and HMAC signatures are never logged. Keep this tab open side-by-side while registering on Portal (:3000) or signing into App Workspace (:3011 / :3012) to watch every API step fire live.
          </AlertDescription>
        </div>
      </Alert>

      <DataTableFrame
        isLoading={activityQuery.isLoading}
        error={
          activityQuery.isError ? getAdminErrorMessage(activityQuery.error) : null
        }
        onRetry={() => void activityQuery.refetch()}
        isEmpty={filtered.length === 0}
        emptyTitle="No backend API calls captured yet"
        emptyDescription="Trigger a registration, sign-in, payment check, or App Node login to see requests stream here live."
        onResetFilters={() => {
          setCategory("all");
          setSearch("");
        }}
        skeletonColumns={6}
        toolbar={
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search endpoint path, summary, status code (e.g. 401), or actor..."
            filters={CATEGORY_FILTERS}
            activeFilter={category}
            onFilterChange={setCategory}
          />
        }
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Time</TableHead>
              <TableHead>Flow &amp; Actor</TableHead>
              <TableHead>HTTP Endpoint</TableHead>
              <TableHead>What Happened (Plain English)</TableHead>
              <TableHead>Status &amp; Latency</TableHead>
              <TableHead className="text-right">Request ID</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((item) => {
              const isOutbound = item.direction === "outbound";
              return (
                <TableRow key={`${item.id}-${item.timestamp}`}>
                  <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums text-[var(--xt-ink-secondary)]">
                    {formatTimeMs(item.timestamp)}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <span
                        className={cn(
                          "inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase",
                          isOutbound
                            ? "bg-[var(--xt-brand-soft)] text-[var(--xt-brand-deep)]"
                            : "bg-[var(--xt-surface-subtle)] text-[var(--xt-ink-secondary)]"
                        )}
                      >
                        {isOutbound ? (
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <ArrowDownLeft className="h-3 w-3" aria-hidden="true" />
                        )}
                        {isOutbound ? "OUT Push" : "IN API"}
                      </span>
                      <span className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                        {item.actorType}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-[300px]">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold",
                          getMethodTone(item.method)
                        )}
                      >
                        {item.method}
                      </span>
                      <span
                        className="truncate font-mono text-xs font-medium text-[var(--xt-ink)]"
                        title={item.path}
                      >
                        {item.path}
                      </span>
                    </div>
                    {item.detail && (
                      <p
                        className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--xt-ink-muted)]"
                        title={item.detail}
                      >
                        {item.detail}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="max-w-[320px]">
                    <div className="text-xs font-medium text-[var(--xt-ink)]">
                      {item.summary}
                    </div>
                    <Badge variant="neutral" className="mt-1 font-mono text-[10px]">
                      {item.category}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={getStatusVariant(item.statusCode)}
                        className="font-mono tabular-nums"
                      >
                        {item.statusCode === 0 ? "NET ERR" : item.statusCode}
                      </Badge>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--xt-ink-muted)]">
                        {item.durationMs} ms
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <CopyChip
                      value={item.id}
                      label={item.id.slice(0, 10)}
                    />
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
