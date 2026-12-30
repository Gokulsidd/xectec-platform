"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ExternalLink,
  Plus,
  RefreshCw,
  Server,
  SlidersHorizontal,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  StatusBadge,
  Switch,
  Textarea,
  UsageMeter,
  ValidationSummaryBanner,
  toast,
} from "@xectec/ui";
import { canPerformOpsMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatDateTime } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi, type AdminAppNode } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

const NODE_STATUS_REASON: Record<string, string> = {
  active: "Online & accepting new regional tenant assignments",
  full: "Tenant capacity reached — manual override assignment only",
  draining: "Draining — existing workspaces stay live, no new tenants routed",
  offline: "Offline — unreachable for new routing or bridge webhooks",
};

function safeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function AppNodesTab() {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const canOps = canPerformOpsMutation(admin?.role);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [editNode, setEditNode] = React.useState<AdminAppNode | null>(null);

  // Create form state
  const [code, setCode] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [regionCode, setRegionCode] = React.useState("TH");
  const [launchUrl, setLaunchUrl] = React.useState("");
  const [bridgeApiUrl, setBridgeApiUrl] = React.useState("");
  const [maxTenants, setMaxTenants] = React.useState("50");
  const [isSelfServe, setIsSelfServe] = React.useState(true);
  const [createErrors, setCreateErrors] = React.useState<Record<string, string>>({});

  // Edit form state
  const [editDisplayName, setEditDisplayName] = React.useState("");
  const [editLaunchUrl, setEditLaunchUrl] = React.useState("");
  const [editBridgeApiUrl, setEditBridgeApiUrl] = React.useState("");
  const [editMaxTenants, setEditMaxTenants] = React.useState("50");
  const [editStatus, setEditStatus] = React.useState("active");
  const [editSelfServe, setEditSelfServe] = React.useState(true);
  const [editReason, setEditReason] = React.useState("");
  const [editErrors, setEditErrors] = React.useState<Record<string, string>>({});

  const nodesQuery = useQuery({
    queryKey: adminQueryKeys.appNodes,
    queryFn: () => adminApi.listAppNodes(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      adminApi.createAppNode({
        code: code.trim().toLowerCase(),
        displayName: displayName.trim(),
        regionCode: regionCode.trim().toUpperCase(),
        launchUrl: launchUrl.trim(),
        bridgeApiUrl: bridgeApiUrl.trim(),
        maxTenants: Number(maxTenants),
        isSelfServeEligible: isSelfServe,
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.appNodes });
      toast.success(`App node ${created.code} registered and ready for tenant assignment.`);
      setCreateOpen(false);
      setCode("");
      setDisplayName("");
      setLaunchUrl("");
      setBridgeApiUrl("");
      setMaxTenants("50");
      setIsSelfServe(true);
      setCreateErrors({});
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editNode) throw new Error("No node selected");
      return adminApi.updateAppNode(editNode.id, {
        expectedVersion: editNode.version,
        displayName: editDisplayName.trim(),
        launchUrl: editLaunchUrl.trim(),
        bridgeApiUrl: editBridgeApiUrl.trim(),
        maxTenants: Number(editMaxTenants),
        status: editStatus,
        isSelfServeEligible: editSelfServe,
        reason: editReason.trim(),
      });
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Updated ${updated.code} -> ${updated.launchUrl} (v${updated.version}).`);
      setEditNode(null);
      setEditReason("");
      setEditErrors({});
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  function openEditDialog(node: AdminAppNode) {
    setEditNode(node);
    setEditDisplayName(node.displayName);
    setEditLaunchUrl(node.launchUrl);
    setEditBridgeApiUrl(node.bridgeApiUrl);
    setEditMaxTenants(String(node.maxTenants));
    setEditStatus(node.status);
    setEditSelfServe(node.isSelfServeEligible);
    setEditReason("");
    setEditErrors({});
  }

  function focusField(fieldId: string) {
    const el = document.getElementById(fieldId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus();
    }
  }

  function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!/^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/.test(code.trim().toLowerCase())) {
      errs["node-code"] = "Use 3-48 lowercase letters, digits, or hyphens (e.g. th-app-03).";
    }
    if (displayName.trim().length < 2) {
      errs["node-display-name"] = "Display name is required (at least 2 characters).";
    }
    if (!safeExternalUrl(launchUrl.trim())) {
      errs["node-launch-url"] =
        "Enter a valid http(s) launch URL (e.g. https://app3.onedrive.in/thai).";
    }
    if (!safeExternalUrl(bridgeApiUrl.trim())) {
      errs["node-bridge-url"] = "Enter a valid http(s) bridge webhook URL.";
    }
    const parsedMax = Number(maxTenants);
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 50000) {
      errs["node-max-tenants"] = "Max tenants must be a whole number between 1 and 50,000.";
    }
    setCreateErrors(errs);
    const firstKey = Object.keys(errs)[0];
    if (firstKey) {
      focusField(firstKey);
      return;
    }
    createMutation.mutate();
  }

  function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (editDisplayName.trim().length < 2) {
      errs["edit-node-name"] = "Display name is required (at least 2 characters).";
    }
    if (!safeExternalUrl(editLaunchUrl.trim())) {
      errs["edit-node-launch"] =
        "Enter a valid http(s) URL (e.g. http://localhost:3011 or https://app1.onedrive.in/thai).";
    }
    if (!safeExternalUrl(editBridgeApiUrl.trim())) {
      errs["edit-node-bridge"] =
        "Enter a valid http(s) base bridge URL (e.g. http://localhost:3011).";
    }
    const parsedMax = Number(editMaxTenants);
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 50000) {
      errs["edit-node-max"] = "Max tenants must be between 1 and 50,000.";
    }
    if (editReason.trim().length < 4) {
      errs["edit-node-reason"] = "Enter an audit reason (at least 4 characters).";
    }
    setEditErrors(errs);
    const firstKey = Object.keys(errs)[0];
    if (firstKey) {
      focusField(firstKey);
      return;
    }
    updateMutation.mutate();
  }

  const nodes = nodesQuery.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-sm font-bold text-[var(--xt-ink)]">
            Regional App Workspace Nodes
          </h2>
          <p className="text-xs text-[var(--xt-ink-secondary)]">
            Shared numbered nodes (e.g. app1 / app2) routed via Control Plane tenant assignment.
            Self-serve trials auto-balance across eligible nodes; Admin selects nodes during payment verification or migration.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void nodesQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          {canOps && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Register App Node
            </Button>
          )}
        </div>
      </div>

      {nodesQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-56 w-full" />
          ))}
        </div>
      ) : nodesQuery.isError ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <AlertCircle className="h-7 w-7 text-[var(--xt-danger)]" aria-hidden="true" />
            <p className="mt-2 font-heading text-sm font-bold text-[var(--xt-ink)]">
              Unable to load App Nodes
            </p>
            <p className="mt-1 text-xs text-[var(--xt-ink-secondary)]">
              {getAdminErrorMessage(nodesQuery.error)}
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-4"
              onClick={() => void nodesQuery.refetch()}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : nodes.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-10 text-center">
            <Server className="h-7 w-7 text-[var(--xt-ink-muted)]" aria-hidden="true" />
            <p className="mt-2 font-heading text-sm font-bold text-[var(--xt-ink)]">
              No App Nodes registered
            </p>
            <p className="mt-1 text-xs text-[var(--xt-ink-secondary)]">
              Register at least one regional App Workspace node before provisioning tenants.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {nodes.map((node) => {
            const safeLaunch = safeExternalUrl(node.launchUrl);
            return (
              <Card key={node.id} accentStrip={node.isRecommended}>
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <CardTitle className="truncate text-sm">
                          {node.displayName}
                        </CardTitle>
                        {node.isRecommended && (
                          <Badge variant="brand">Least loaded</Badge>
                        )}
                      </div>
                      <CardDescription className="mt-1 flex items-center gap-1.5 font-mono text-[11px]">
                        <span>{node.code}</span>
                        <span>•</span>
                        <span>Region {node.regionCode}</span>
                        <span>•</span>
                        <span>v{node.version}</span>
                      </CardDescription>
                    </div>
                    <StatusBadge status={node.status} />
                  </div>
                  <p className="mt-2 text-[11px] text-[var(--xt-ink-secondary)]">
                    {NODE_STATUS_REASON[node.status] ?? `Node status: ${node.status}`}
                  </p>
                </CardHeader>
                <CardContent className="space-y-4">
                  <UsageMeter
                    label="Tenant Capacity"
                    usedLabel={`${node.activeTenants} orgs`}
                    limitLabel={`${node.maxTenants} max`}
                    percent={node.utilizationPct}
                  />

                  <div className="space-y-2 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--xt-ink-muted)]">Launch URL</span>
                      {safeLaunch ? (
                        <a
                          href={safeLaunch}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 truncate font-mono text-[11px] font-semibold text-[var(--xt-brand)] hover:underline"
                        >
                          <span className="truncate">{node.launchUrl}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="font-mono text-[11px]">{node.launchUrl}</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--xt-ink-muted)]">Bridge API</span>
                      <CopyChip
                        value={node.bridgeApiUrl}
                        label={node.bridgeApiUrl.replace(/^https?:\/\//, "")}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--xt-ink-muted)]">Auto-Assign Trials</span>
                      <Badge variant={node.isSelfServeEligible ? "success" : "neutral"}>
                        {node.isSelfServeEligible ? "Eligible" : "Manual only"}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-[var(--xt-border)] pt-3 text-[11px] text-[var(--xt-ink-muted)]">
                    <span>Updated {formatDateTime(node.updatedAt)}</span>
                    {canOps && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openEditDialog(node)}
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                        Configure
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Register New App Node Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Register New App Workspace Node</DialogTitle>
            <DialogDescription>
              Add a new regional App Workspace instance (e.g. app3.onedrive.in/thai) to scale horizontally without DNS wildcard changes.
            </DialogDescription>
          </DialogHeader>
          <form noValidate onSubmit={handleCreateSubmit} className="space-y-4">
            <ValidationSummaryBanner
              errors={Object.entries(createErrors).map(([field, message]) => ({
                field,
                label: field.replace(/^node-/, "").replace(/-/g, " "),
                message,
              }))}
              onSelectField={focusField}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Node Code" id="node-code" required error={createErrors["node-code"]}>
                <Input
                  id="node-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="th-app-03"
                  aria-invalid={Boolean(createErrors["node-code"])}
                />
              </FormField>
              <FormField label="Region" id="node-region" required>
                <Select value={regionCode} onValueChange={setRegionCode}>
                  <SelectTrigger id="node-region">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TH">Thailand (TH)</SelectItem>
                    <SelectItem value="IN">India (IN)</SelectItem>
                    <SelectItem value="US">United States (US)</SelectItem>
                    <SelectItem value="SG">Singapore (SG)</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </div>
            <FormField
              label="Display Name"
              id="node-display-name"
              required
              error={createErrors["node-display-name"]}
            >
              <Input
                id="node-display-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Thailand App Node 03 (app3)"
                aria-invalid={Boolean(createErrors["node-display-name"])}
              />
            </FormField>
            <FormField
              label="Public Launch URL"
              id="node-launch-url"
              required
              hint="Use http://localhost:3011 or http://localhost:3012 for local POC nodes, or https://app3.onedrive.in/thai in prod."
              error={createErrors["node-launch-url"]}
            >
              <Input
                id="node-launch-url"
                value={launchUrl}
                onChange={(e) => setLaunchUrl(e.target.value)}
                placeholder="http://localhost:3011"
                aria-invalid={Boolean(createErrors["node-launch-url"])}
              />
            </FormField>
            <FormField
              label="Control Plane Bridge Base URL"
              id="node-bridge-url"
              required
              hint="Base origin only — Control Plane automatically appends /cp-bridge/v1/*."
              error={createErrors["node-bridge-url"]}
            >
              <Input
                id="node-bridge-url"
                value={bridgeApiUrl}
                onChange={(e) => setBridgeApiUrl(e.target.value)}
                placeholder="http://localhost:3011"
                aria-invalid={Boolean(createErrors["node-bridge-url"])}
              />
            </FormField>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                label="Max Tenants Capacity"
                id="node-max-tenants"
                required
                error={createErrors["node-max-tenants"]}
              >
                <Input
                  id="node-max-tenants"
                  type="number"
                  min={1}
                  max={50000}
                  value={maxTenants}
                  onChange={(e) => setMaxTenants(e.target.value)}
                  aria-invalid={Boolean(createErrors["node-max-tenants"])}
                />
              </FormField>
              <div className="flex items-end pb-2">
                <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-[var(--xt-ink)]">
                  <Switch checked={isSelfServe} onCheckedChange={setIsSelfServe} />
                  <span>Allow auto-assignment for Free &amp; Trial</span>
                </label>
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Registering..." : "Register Node"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Node URLs, Capacity & Status Dialog */}
      <Dialog open={Boolean(editNode)} onOpenChange={(open) => !open && setEditNode(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Configure {editNode?.code}</DialogTitle>
            <DialogDescription>
              Optimistic lock v{editNode?.version} — point this node to local dev (localhost:3011 / :3012) or deployed URLs. All edits are audited.
            </DialogDescription>
          </DialogHeader>
          <form noValidate onSubmit={handleEditSubmit} className="space-y-4">
            <ValidationSummaryBanner
              errors={Object.entries(editErrors).map(([field, message]) => ({
                field,
                label: field.replace(/^edit-node-/, "").replace(/-/g, " "),
                message,
              }))}
              onSelectField={focusField}
            />
            <div className="flex flex-wrap items-center gap-1.5 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2.5 text-xs">
              <span className="xt-label-micro mr-1">Quick URL presets:</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditLaunchUrl("http://localhost:3011");
                  setEditBridgeApiUrl("http://localhost:3011");
                }}
              >
                Local app1 (:3011)
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setEditLaunchUrl("http://localhost:3012");
                  setEditBridgeApiUrl("http://localhost:3012");
                }}
              >
                Local app2 (:3012)
              </Button>
            </div>
            <FormField
              label="Display Name"
              id="edit-node-name"
              required
              error={editErrors["edit-node-name"]}
            >
              <Input
                id="edit-node-name"
                value={editDisplayName}
                onChange={(e) => setEditDisplayName(e.target.value)}
                aria-invalid={Boolean(editErrors["edit-node-name"])}
              />
            </FormField>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField
                label="Public Launch URL"
                id="edit-node-launch"
                required
                error={editErrors["edit-node-launch"]}
              >
                <Input
                  id="edit-node-launch"
                  value={editLaunchUrl}
                  onChange={(e) => setEditLaunchUrl(e.target.value)}
                  placeholder="http://localhost:3011"
                  aria-invalid={Boolean(editErrors["edit-node-launch"])}
                />
              </FormField>
              <FormField
                label="Bridge Base URL"
                id="edit-node-bridge"
                required
                error={editErrors["edit-node-bridge"]}
              >
                <Input
                  id="edit-node-bridge"
                  value={editBridgeApiUrl}
                  onChange={(e) => setEditBridgeApiUrl(e.target.value)}
                  placeholder="http://localhost:3011"
                  aria-invalid={Boolean(editErrors["edit-node-bridge"])}
                />
              </FormField>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Node Status" id="edit-node-status" required>
                <Select value={editStatus} onValueChange={setEditStatus}>
                  <SelectTrigger id="edit-node-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active (Accepting tenants)</SelectItem>
                    <SelectItem value="full">Full (Manual only)</SelectItem>
                    <SelectItem value="draining">Draining (No new tenants)</SelectItem>
                    <SelectItem value="offline">Offline</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                label="Max Tenants"
                id="edit-node-max"
                required
                error={editErrors["edit-node-max"]}
              >
                <Input
                  id="edit-node-max"
                  type="number"
                  min={1}
                  max={50000}
                  value={editMaxTenants}
                  onChange={(e) => setEditMaxTenants(e.target.value)}
                  aria-invalid={Boolean(editErrors["edit-node-max"])}
                />
              </FormField>
            </div>
            <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-[var(--xt-ink)]">
              <Switch checked={editSelfServe} onCheckedChange={setEditSelfServe} />
              <span>Eligible for self-serve trial auto-assignment</span>
            </label>
            <FormField
              label="Audit Reason"
              id="edit-node-reason"
              required
              error={editErrors["edit-node-reason"]}
            >
              <Textarea
                id="edit-node-reason"
                rows={3}
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="e.g. Increased app1 capacity after PostgreSQL storage expansion"
                aria-invalid={Boolean(editErrors["edit-node-reason"])}
              />
            </FormField>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditNode(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                {updateMutation.isPending ? "Saving..." : "Save Node Config"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
