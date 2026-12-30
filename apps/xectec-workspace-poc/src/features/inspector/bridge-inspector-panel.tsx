"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  KeyRound,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  Users,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
  cn,
  toast,
} from "@xectec/ui";
import { formatBytes, formatDateTime } from "@/lib/format";
import type { BridgeInspectorResponse, SessionApiResponse } from "@/features/types";

interface BridgeInspectorPanelProps {
  sessionData: SessionApiResponse;
}

const DIRECTION_FILTERS = [
  { value: "all", label: "All Calls" },
  { value: "browser->node", label: "Browser → Node" },
  { value: "node->cp", label: "Node → Control Plane" },
  { value: "cp->node", label: "Control Plane → Node" },
];

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("en-GB", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}

function getHttpVariant(
  code: number
): "success" | "warning" | "danger" | "neutral" {
  if (code >= 200 && code < 300) return "success";
  if (code >= 400 && code < 500) return "warning";
  if (code >= 500 || code === 0) return "danger";
  return "neutral";
}

function getDirectionMeta(dir: "browser->node" | "node->cp" | "cp->node"): {
  label: string;
  variant: "brand" | "info" | "neutral";
} {
  switch (dir) {
    case "cp->node":
      return { label: "CP → Node", variant: "brand" };
    case "node->cp":
      return { label: "Node → CP", variant: "info" };
    default:
      return { label: "Browser → Node", variant: "neutral" };
  }
}

export function BridgeInspectorPanel({ sessionData }: BridgeInspectorPanelProps) {
  const queryClient = useQueryClient();
  const [live, setLive] = React.useState(true);
  const [dirFilter, setDirFilter] = React.useState("all");
  const [search, setSearch] = React.useState("");

  const inspectorQuery = useQuery({
    queryKey: ["workspace", "bridge-inspector"],
    queryFn: async (): Promise<BridgeInspectorResponse> => {
      const res = await fetch("/api/bridge-events", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as BridgeInspectorResponse;
    },
    refetchInterval: live ? 2500 : false,
  });

  const clearLogsMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/bridge-events", { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["workspace", "bridge-inspector"],
      });
      toast.success("Cleared node API & bridge logs.");
    },
    onError: () => toast.error("Failed to clear logs."),
  });

  const data = inspectorQuery.data;
  const events = data?.state.bridgeEvents ?? [];
  const tenants = data?.state.tenants ?? [];
  const users = data?.state.users ?? [];

  const filteredActivity = React.useMemo(() => {
    const rawActivity = data?.state.apiActivity ?? [];
    const q = search.trim().toLowerCase();
    return rawActivity.filter((entry) => {
      if (dirFilter !== "all" && entry.direction !== dirFilter) return false;
      if (!q) return true;
      return (
        entry.path.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        entry.method.toLowerCase().includes(q) ||
        String(entry.statusCode).includes(q) ||
        (entry.detail ?? "").toLowerCase().includes(q)
      );
    });
  }, [data?.state.apiActivity, dirFilter, search]);

  return (
    <div className="space-y-5">
      {/* Live Workspace Node API Activity Feed */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 font-heading text-sm font-bold text-[var(--xt-ink)]">
              <Terminal className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
              Live Workspace Backend API Activity ({data?.node.nodeCode ?? "node"})
            </h3>
            <p className="text-xs text-[var(--xt-ink-muted)]">
              Real-time log of every login resolve, 4-Gate enforcement check, Settings proxy call, telemetry push, and inbound Control Plane webhook (zero tokens or secrets logged).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={live ? "primary" : "secondary"}
              size="sm"
              onClick={() => setLive((v) => !v)}
            >
              {live ? (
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
              onClick={() => void inspectorQuery.refetch()}
              disabled={inspectorQuery.isFetching}
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  inspectorQuery.isFetching && "animate-spin"
                )}
                aria-hidden="true"
              />
              Refresh
            </Button>
            <Button
              variant="danger-outline"
              size="sm"
              onClick={() => clearLogsMutation.mutate()}
              disabled={clearLogsMutation.isPending}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Clear
            </Button>
          </div>
        </div>

        <DataTableFrame
          isLoading={inspectorQuery.isLoading}
          error={inspectorQuery.isError ? "Failed to read live node API logs." : null}
          onRetry={() => void inspectorQuery.refetch()}
          isEmpty={filteredActivity.length === 0}
          emptyTitle="No backend API activity recorded yet"
          emptyDescription="Sign in with Microsoft, upload a simulated file, test an OCR/AI gate, or click Flush Outbox Now in Admin to watch calls stream live."
          onResetFilters={
            dirFilter !== "all" || search
              ? () => {
                  setDirFilter("all");
                  setSearch("");
                }
              : undefined
          }
          skeletonColumns={5}
          skeletonRows={4}
          toolbar={
            <FilterToolbar
              search={search}
              onSearchChange={setSearch}
              searchPlaceholder="Filter by path, HTTP status (e.g. 402, 403, 413), or summary..."
              filters={DIRECTION_FILTERS}
              activeFilter={dirFilter}
              onFilterChange={setDirFilter}
            />
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Direction</TableHead>
                <TableHead>HTTP Endpoint</TableHead>
                <TableHead>What Happened (Plain English)</TableHead>
                <TableHead className="text-right">Status &amp; Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredActivity.map((entry) => {
                const meta = getDirectionMeta(entry.direction);
                return (
                  <TableRow key={entry.id}>
                    <TableCell className="whitespace-nowrap font-mono text-[11px] tabular-nums text-[var(--xt-ink-secondary)]">
                      {formatClock(entry.timestamp)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                    </TableCell>
                    <TableCell className="max-w-[270px]">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--xt-ink)]">
                          {entry.method}
                        </span>
                        <span
                          className="truncate font-mono text-[11px] font-semibold text-[var(--xt-ink)]"
                          title={entry.path}
                        >
                          {entry.path}
                        </span>
                      </div>
                      {entry.detail && (
                        <p className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                          {entry.detail}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="max-w-md text-xs text-[var(--xt-ink-secondary)]">
                      {entry.summary}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Badge
                          variant={getHttpVariant(entry.statusCode)}
                          className="font-mono tabular-nums"
                        >
                          {entry.statusCode}
                        </Badge>
                        <span className="font-mono text-[11px] tabular-nums text-[var(--xt-ink-muted)]">
                          {entry.durationMs} ms
                        </span>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </DataTableFrame>
      </div>

      {/* JWKS & Verified Ed25519 Claims */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5" accentStrip>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <KeyRound className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
                Offline Ed25519 JWKS Verification
              </CardTitle>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void inspectorQuery.refetch()}
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Refresh
              </Button>
            </div>
            <CardDescription className="text-xs">
              Public Ed25519 keys fetched from Control Plane{" "}
              <code className="font-mono text-[11px]">/.well-known/jwks.json</code> and cached 1 hour for zero-network request verification.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="space-y-2 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--xt-ink-muted)]">JWKS Cache</span>
                <Badge variant={data?.jwks.loaded ? "success" : "warning"}>
                  {data?.jwks.loaded ? "Loaded (Offline Ready)" : "Cold"}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--xt-ink-muted)]">Active Key IDs</span>
                <span className="font-mono text-[11px] font-semibold">
                  {data?.jwks.kids.join(", ") || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--xt-ink-muted)]">Cache Age</span>
                <span className="font-mono text-[11px] tabular-nums">
                  {data?.jwks.ageSeconds != null ? `${data.jwks.ageSeconds}s` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--xt-ink-muted)]">Current Token Check</span>
                {sessionData.jwtMeta?.verifiedOffline ? (
                  <Badge variant="success">
                    <ShieldCheck className="mr-1 h-3 w-3" aria-hidden="true" />
                    EdDSA Verified
                  </Badge>
                ) : (
                  <Badge variant="warning">
                    <ShieldAlert className="mr-1 h-3 w-3" aria-hidden="true" />
                    {sessionData.jwtMeta?.error || "No active token"}
                  </Badge>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="xt-label-micro">Revocation Set (Instant Lockout)</p>
              <div className="flex flex-wrap gap-2">
                <Badge
                  variant={
                    (data?.state.revokedWorkspaces.length ?? 0) > 0
                      ? "danger"
                      : "neutral"
                  }
                >
                  Revoked Workspaces: {data?.state.revokedWorkspaces.length ?? 0}
                </Badge>
                <Badge
                  variant={
                    (data?.state.revokedUsers.length ?? 0) > 0 ? "danger" : "neutral"
                  }
                >
                  Revoked Users: {data?.state.revokedUsers.length ?? 0}
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">
              Verified Ed25519 Capability JWT Claims
            </CardTitle>
            <CardDescription className="text-xs">
              Cryptographically verified claims governing this workspace session (monotonic{" "}
              <code className="font-mono text-[11px]">snapshot_version</code>).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="max-h-60 overflow-auto rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3 font-mono text-[11px] text-[var(--xt-ink)]">
              {sessionData.decodedClaims
                ? JSON.stringify(sessionData.decodedClaims, null, 2)
                : "Sign in to inspect verified Ed25519 capability JWT claims."}
            </pre>
          </CardContent>
        </Card>
      </div>

      {/* Inbound & Outbound Bridge Event Log */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 font-heading text-sm font-bold text-[var(--xt-ink)]">
            <Activity className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
            Signed HMAC /cp-bridge/v1/* Protocol Log
          </h3>
          <span className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
            {live ? "Auto-refreshes every 2.5s" : "Auto-refresh paused"}
          </span>
        </div>

        <DataTableFrame
          isLoading={inspectorQuery.isLoading}
          error={inspectorQuery.isError ? "Failed to read bridge event log." : null}
          onRetry={() => void inspectorQuery.refetch()}
          isEmpty={events.length === 0}
          emptyTitle="No bridge events received on this node yet"
          emptyDescription="Trigger an Admin action + Flush Outbox Now, or run login / telemetry to watch signed HMAC events arrive here in real time."
          skeletonColumns={5}
          skeletonRows={4}
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Time</TableHead>
                <TableHead>Direction</TableHead>
                <TableHead>Endpoint</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Summary</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((ev) => (
                <TableRow key={ev.id}>
                  <TableCell className="whitespace-nowrap font-mono text-[11px] text-[var(--xt-ink-secondary)]">
                    {formatDateTime(ev.timestamp)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={ev.direction === "inbound" ? "brand" : "info"}>
                      {ev.direction === "inbound" ? "CP → Node" : "Node → CP"}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-[11px] font-semibold">
                    {ev.endpoint}
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      status={
                        ev.status === "ok"
                          ? "active"
                          : ev.status === "deduplicated"
                            ? "pending"
                            : "failed"
                      }
                      labelOverride={ev.status}
                    />
                  </TableCell>
                  <TableCell className="max-w-md text-xs text-[var(--xt-ink-secondary)]">
                    {ev.summary}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DataTableFrame>
      </div>

      {/* Local ws_tenants & ws_users Mirrors */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Local `ws_tenants` Cache ({tenants.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {tenants.length === 0 ? (
              <p className="text-[var(--xt-ink-muted)]">No tenants cached on this node yet.</p>
            ) : (
              tenants.map((t) => (
                <div
                  key={t.workspaceId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2.5"
                >
                  <div>
                    <p className="font-semibold text-[var(--xt-ink)]">
                      {t.organizationName} ({t.planCode.toUpperCase()} v{t.snapshotVersion})
                    </p>
                    <p className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                      {t.seatLimit} seats • {formatBytes(t.storageQuotaBytes)} • readOnly=
                      {String(t.readOnlyMode)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={t.status} />
                    <CopyChip value={t.workspaceId} label={t.workspaceId.slice(0, 8)} />
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-1.5 text-sm">
              <Users className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
              Local `ws_users` Cache ({users.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {users.length === 0 ? (
              <p className="text-[var(--xt-ink-muted)]">No synced users cached yet.</p>
            ) : (
              users.map((u) => (
                <div
                  key={`${u.workspaceId}:${u.userId}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2.5"
                >
                  <div>
                    <p className="font-semibold text-[var(--xt-ink)]">{u.fullName}</p>
                    <p className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                      {u.email} • {u.role}
                    </p>
                  </div>
                  <StatusBadge
                    status={u.isActive ? "active" : "revoked"}
                    labelOverride={u.isActive ? "Active" : "Revoked"}
                  />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
