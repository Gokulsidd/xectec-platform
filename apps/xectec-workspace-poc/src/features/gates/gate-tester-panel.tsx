"use client";

import * as React from "react";
import {
  CheckCircle2,
  CloudUpload,
  Lock,
  Radio,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  StatusBadge,
  UsageMeter,
  toast,
} from "@xectec/ui";
import { formatBytes, formatDateTime, safeExternalUrl } from "@/lib/format";
import type { TenantCacheRecord, UsageRecord } from "@/features/types";

const FEATURES = [
  { key: "workspace_core", label: "Core Workspace", tier: "Free" },
  { key: "workspace_advanced", label: "Collections & Share", tier: "Bronze" },
  { key: "ocr_keyword_search", label: "OCR Keyword Search", tier: "Bronze" },
  { key: "document_chat", label: "AI Document Chat", tier: "Bronze" },
  { key: "reporting", label: "Reporting Suite", tier: "Bronze" },
  { key: "ai_classification", label: "AI Classification", tier: "Silver" },
  { key: "school_integrations", label: "School Integrations", tier: "Silver" },
  { key: "lms", label: "LMS & Knowledge Pack", tier: "Gold" },
  { key: "public_chat", label: "Public AI Chat", tier: "Gold" },
] as const;

interface LastGateCall {
  action: string;
  httpStatus: number;
  allowed: boolean;
  gate: string;
  payload: Record<string, unknown>;
  at: string;
}

interface GateTesterPanelProps {
  tenant: TenantCacheRecord;
  usage: UsageRecord;
  portalUrl: string;
  onRefreshSession: () => void;
}

export function GateTesterPanel({
  tenant,
  usage,
  portalUrl,
  onRefreshSession,
}: GateTesterPanelProps) {
  const [fileName, setFileName] = React.useState("Annual-School-Archive.pdf");
  const [sizeGb, setSizeGb] = React.useState("25");
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [lastCall, setLastCall] = React.useState<LastGateCall | null>(null);
  const [telemetryAlert, setTelemetryAlert] = React.useState<string | null>(null);

  const storagePct = Math.min(
    999,
    Math.round((usage.storageUsedBytes / Math.max(1, tenant.storageQuotaBytes)) * 100)
  );

  async function handleUpload(customSizeGb?: number) {
    const gb = customSizeGb ?? Number(sizeGb);
    setBusyAction(`upload:${gb}`);
    try {
      const res = await fetch("/api/gates/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: fileName.trim() || "Archive-Bundle.pdf",
          sizeGb: gb,
        }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      setLastCall({
        action: `POST /api/gates/upload (${gb} GB)`,
        httpStatus: res.status,
        allowed: res.ok,
        gate: String(json.gate || (res.ok ? "PASSED" : "BLOCKED")),
        payload: json,
        at: new Date().toISOString(),
      });
      if (res.ok) {
        toast.success(`Uploaded +${gb} GB (HTTP ${res.status}).`);
        onRefreshSession();
      } else {
        toast.error(`HTTP ${res.status} ${String(json.code || "")}: ${String(json.title || json.detail || "Blocked")}`);
      }
    } catch {
      toast.error("Upload gate request failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteFile(fileId: string) {
    setBusyAction(`delete:${fileId}`);
    try {
      const res = await fetch(`/api/gates/upload?fileId=${encodeURIComponent(fileId)}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as Record<string, unknown>;
      setLastCall({
        action: "DELETE /api/gates/upload",
        httpStatus: res.status,
        allowed: res.ok,
        gate: String(json.gate || (res.ok ? "PASSED" : "BLOCKED")),
        payload: json,
        at: new Date().toISOString(),
      });
      if (res.ok) {
        toast.success("Removed simulated file.");
        onRefreshSession();
      } else {
        toast.error(`HTTP ${res.status}: ${String(json.title || json.detail || "Blocked")}`);
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTestFeature(featureKey: string, label: string) {
    setBusyAction(`feature:${featureKey}`);
    try {
      const res = await fetch("/api/gates/feature", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ featureKey }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      setLastCall({
        action: `POST /api/gates/feature (${featureKey})`,
        httpStatus: res.status,
        allowed: res.ok,
        gate: String(json.gate || (res.ok ? "PASSED" : "BLOCKED")),
        payload: json,
        at: new Date().toISOString(),
      });
      if (res.ok) {
        toast.success(`${label} executed cleanly (HTTP 200).`);
        onRefreshSession();
      } else {
        toast.error(`HTTP ${res.status} ${String(json.code || "")}: ${String(json.title || "Blocked")}`);
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePushTelemetry() {
    setBusyAction("telemetry");
    try {
      const res = await fetch("/api/gates/telemetry", { method: "POST" });
      const json = (await res.json()) as {
        reported?: boolean;
        metrics?: Array<{ storagePct: number; alertLevel: string }>;
        detail?: string;
      };
      setLastCall({
        action: "POST /api/gates/telemetry -> CP /api/v1/dp/telemetry/usage",
        httpStatus: res.status,
        allowed: res.ok,
        gate: res.ok ? "HMAC_TELEMETRY_REPORTED" : "TELEMETRY_FAILED",
        payload: json as Record<string, unknown>,
        at: new Date().toISOString(),
      });
      if (res.ok) {
        const first = json.metrics?.[0];
        setTelemetryAlert(first?.alertLevel ?? "none");
        toast.success(
          first
            ? `Pushed ${first.storagePct}% storage to Control Plane (alert: ${first.alertLevel}).`
            : "Usage telemetry pushed to Control Plane."
        );
        onRefreshSession();
      } else {
        toast.error(json.detail || `Telemetry push failed (HTTP ${res.status}).`);
      }
    } finally {
      setBusyAction(null);
    }
  }

  const safeBilling = safeExternalUrl(`${portalUrl}/billing`);

  return (
    <div className="space-y-5">
      {/* Storage Meter & Telemetry Push */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7" accentStrip>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <CloudUpload className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
                  Gate 2 (Read-Only 402) &amp; Gate 4 (Storage Quota 413) Simulator
                </CardTitle>
                <CardDescription className="mt-1 text-xs">
                  Upload simulated document batches to test live storage enforcement and push real telemetry back to Control Plane &amp; Admin Dashboard.
                </CardDescription>
              </div>
              <Badge variant="brand" className="font-mono">
                v{tenant.snapshotVersion} • {tenant.planCode.toUpperCase()}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <UsageMeter
              label="Workspace Storage (Local Meter)"
              usedLabel={formatBytes(usage.storageUsedBytes)}
              limitLabel={formatBytes(tenant.storageQuotaBytes)}
              percent={storagePct}
            />

            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                aria-label="Simulated file name"
                className="max-w-xs"
              />
              <Input
                type="number"
                min={1}
                max={2000}
                value={sizeGb}
                onChange={(e) => setSizeGb(e.target.value)}
                aria-label="Simulated file size in GB"
                className="w-24 font-mono"
              />
              <Button
                size="sm"
                disabled={busyAction !== null}
                onClick={() => void handleUpload()}
              >
                <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload (+{sizeGb} GB)
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="xt-label-micro mr-1">Quick bursts:</span>
              {[10, 50, 100, 350].map((gb) => (
                <Button
                  key={gb}
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={() => void handleUpload(gb)}
                >
                  +{gb} GB
                </Button>
              ))}
            </div>

            {usage.files.length > 0 && (
              <div className="divide-y divide-[var(--xt-border)] rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)]">
                {usage.files.slice(0, 6).map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--xt-ink)]">{f.name}</p>
                      <p className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                        {formatBytes(f.sizeBytes)} • {formatDateTime(f.uploadedAt)}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyAction !== null}
                      onClick={() => void handleDeleteFile(f.id)}
                      aria-label={`Delete ${f.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[var(--xt-danger)]" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Usage Telemetry & Live Enforcement Output */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Radio className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
              Telemetry Pusher &amp; Live Gate Output
            </CardTitle>
            <CardDescription className="text-xs">
              Syncs local storage, file count, OCR pages, and AI queries to Control Plane via HMAC-signed{" "}
              <code className="font-mono text-[11px]">POST /api/v1/dp/telemetry/usage</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-2 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2.5 text-center">
              <div>
                <p className="xt-label-micro">Files</p>
                <p className="font-mono text-sm font-bold tabular-nums">{usage.fileCount}</p>
              </div>
              <div>
                <p className="xt-label-micro">OCR Pages</p>
                <p className="font-mono text-sm font-bold tabular-nums">{usage.ocrPagesMonth}</p>
              </div>
              <div>
                <p className="xt-label-micro">AI Queries</p>
                <p className="font-mono text-sm font-bold tabular-nums">{usage.aiQueriesMonth}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-[var(--xt-ink-muted)]">
                Last sync: {formatDateTime(usage.lastReportedAt)}
                {telemetryAlert && (
                  <span className="ml-2 font-mono font-semibold text-[var(--xt-ink)]">
                    [{telemetryAlert}]
                  </span>
                )}
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={busyAction !== null}
                onClick={() => void handlePushTelemetry()}
              >
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                {busyAction === "telemetry" ? "Pushing..." : "Push Telemetry Now"}
              </Button>
            </div>

            {/* Last Gate Result Console */}
            <div className="space-y-2 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="xt-label-micro">Last Enforcement Result</span>
                {lastCall && (
                  <Badge variant={lastCall.allowed ? "success" : "danger"} className="font-mono">
                    HTTP {lastCall.httpStatus} • {lastCall.gate}
                  </Badge>
                )}
              </div>
              {lastCall ? (
                <>
                  <p className="font-mono text-[11px] text-[var(--xt-ink-secondary)]">
                    {lastCall.action}
                  </p>
                  <pre className="max-h-44 overflow-auto rounded border border-[var(--xt-border)] bg-white p-2 font-mono text-[10.5px] text-[var(--xt-ink)]">
                    {JSON.stringify(lastCall.payload, null, 2)}
                  </pre>
                  {!lastCall.allowed && safeBilling && (
                    <a
                      href={safeBilling}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block text-xs font-semibold text-[var(--xt-brand)] hover:underline"
                    >
                      Open Billing / Upgrade on Portal →
                    </a>
                  )}
                </>
              ) : (
                <p className="text-xs text-[var(--xt-ink-muted)]">
                  Click any Upload or Feature button to inspect the real HTTP status code and Ed25519 enforcement response.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Gate 3: Feature Matrix Tester */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Sparkles className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
                Gate 3 — Plan &amp; Override Feature Flag Matrix
              </CardTitle>
              <CardDescription className="text-xs">
                Every click executes a real server-side check against your verified Ed25519 capability JWT. Clicking a locked feature proves{" "}
                <code className="font-mono text-[11px]">HTTP 403 FEATURE_NOT_IN_PLAN</code>; granting an Admin override unlocks it live.
              </CardDescription>
            </div>
            <StatusBadge status={tenant.status} />
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feat) => {
              const enabled = Boolean(tenant.features[feat.key]);
              const isBusy = busyAction === `feature:${feat.key}`;
              return (
                <div
                  key={feat.key}
                  className="flex flex-col justify-between gap-3 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-white p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-heading text-xs font-bold text-[var(--xt-ink)]">
                        {feat.label}
                      </p>
                      <p className="mt-0.5 font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                        {feat.key} • {feat.tier}+
                      </p>
                    </div>
                    {enabled ? (
                      <Badge variant="success">
                        <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                        Enabled
                      </Badge>
                    ) : (
                      <Badge variant="neutral">
                        <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                        Locked
                      </Badge>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant={enabled ? "secondary" : "ghost"}
                    className="w-full justify-center"
                    disabled={busyAction !== null}
                    onClick={() => void handleTestFeature(feat.key, feat.label)}
                  >
                    {enabled ? (
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5 text-[var(--xt-warning)]" aria-hidden="true" />
                    )}
                    {isBusy
                      ? "Testing..."
                      : enabled
                        ? "Execute Feature (200)"
                        : "Test Gate Block (403)"}
                  </Button>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
