"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AppNodeCapacitySelect,
  Badge,
  Button,
  CopyChip,
  FormField,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  UsageMeter,
  cn,
  toast,
} from "@xectec/ui";
import { canPerformOpsMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatBytes, formatDateTime, formatMinor, formatShortDate } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import { adminApi, type AdminAppNode } from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

interface WorkspaceControlSheetProps {
  workspaceId: string | null;
  appNodes: AdminAppNode[];
  onClose: () => void;
}

export function WorkspaceControlSheet({
  workspaceId,
  appNodes,
  onClose,
}: WorkspaceControlSheetProps) {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const canOps = canPerformOpsMutation(admin?.role);

  const detailQuery = useQuery({
    queryKey: adminQueryKeys.workspaceDetail(workspaceId ?? ""),
    queryFn: () => adminApi.getWorkspaceDetail(workspaceId!),
    enabled: Boolean(workspaceId),
  });

  // Control form state
  const [nodeId, setNodeId] = React.useState<string>("");
  const [planCode, setPlanCode] = React.useState<string>("");
  const [seatLimit, setSeatLimit] = React.useState<string>("");
  const [status, setStatus] = React.useState<string>("__unchanged__");
  const [extendDays, setExtendDays] = React.useState<string>("");
  const [reason, setReason] = React.useState<string>("");

  // Override form state
  const [ovType, setOvType] = React.useState("feature_flag");
  const [ovKey, setOvKey] = React.useState("ocr_keyword_search");
  const [ovNumVal, setOvNumVal] = React.useState("200");
  const [ovExpiresDays, setOvExpiresDays] = React.useState("14");
  const [ovReason, setOvReason] = React.useState("");

  // Add member form state
  const [memberEmail, setMemberEmail] = React.useState("");
  const [memberName, setMemberName] = React.useState("");
  const [memberRole, setMemberRole] = React.useState("member");

  React.useEffect(() => {
    const d = detailQuery.data;
    if (!d) return;
    setNodeId(d.workspace.appNodeId ?? "");
    setPlanCode(d.subscription.planCode);
    setSeatLimit(String(d.workspace.seatLimit));
    setStatus("__unchanged__");
    setExtendDays("");
    setReason("");
  }, [detailQuery.data]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
  };

  const controlMutation = useMutation({
    mutationFn: () => {
      const d = detailQuery.data;
      if (!d || !workspaceId) throw new Error("Workspace not loaded.");
      const payload: {
        expectedVersion: number;
        appNodeId?: string;
        planCode?: string;
        seatLimit?: number;
        status?: string;
        extendDays?: number;
        reason: string;
      } = {
        expectedVersion: d.workspace.version,
        reason: reason.trim(),
      };
      if (nodeId && nodeId !== d.workspace.appNodeId) payload.appNodeId = nodeId;
      if (planCode && planCode !== d.subscription.planCode) payload.planCode = planCode;
      const parsedSeats = Number.parseInt(seatLimit, 10);
      if (!Number.isNaN(parsedSeats) && parsedSeats !== d.workspace.seatLimit) {
        payload.seatLimit = parsedSeats;
      }
      if (status !== "__unchanged__") payload.status = status;
      const ext = Number.parseInt(extendDays, 10);
      if (!Number.isNaN(ext) && ext > 0) payload.extendDays = ext;
      return adminApi.controlWorkspace(workspaceId, payload);
    },
    onSuccess: () => {
      invalidateAll();
      setReason("");
      setExtendDays("");
      setStatus("__unchanged__");
      toast.success("Workspace updated & Ed25519 entitlement sync enqueued.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const addOverrideMutation = useMutation({
    mutationFn: () => {
      if (!workspaceId) throw new Error("No workspace selected.");
      const num = Number.parseInt(ovNumVal, 10) || 0;
      const overrideValue =
        ovType === "feature_flag"
          ? { enabled: true }
          : ovType === "storage_bonus_bytes"
            ? { bytes: num * 1024 ** 3 }
            : ovType === "seat_bonus"
              ? { seats: num }
              : { readOnly: true };
      const expDays = Number.parseInt(ovExpiresDays, 10);
      return adminApi.createOverride(workspaceId, {
        overrideType: ovType,
        overrideKey: ovType === "feature_flag" ? ovKey : ovType,
        overrideValue,
        reason: ovReason.trim(),
        expiresInDays: !Number.isNaN(expDays) && expDays > 0 ? expDays : undefined,
      });
    },
    onSuccess: () => {
      invalidateAll();
      setOvReason("");
      toast.success("Entitlement override applied & new snapshot signed.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const revokeOverrideMutation = useMutation({
    mutationFn: (overrideId: string) =>
      adminApi.revokeOverride(workspaceId!, overrideId),
    onSuccess: () => {
      invalidateAll();
      toast.success("Override revoked & snapshot recomputed.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const addMemberMutation = useMutation({
    mutationFn: () =>
      adminApi.addMember(workspaceId!, {
        email: memberEmail.trim(),
        fullName: memberName.trim(),
        role: memberRole,
      }),
    onSuccess: () => {
      invalidateAll();
      setMemberEmail("");
      setMemberName("");
      toast.success("Member added & synced to App Workspace.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (membershipId: string) =>
      adminApi.removeMember(workspaceId!, membershipId),
    onSuccess: () => {
      invalidateAll();
      toast.success("Member removed & workspace session revoked.");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const d = detailQuery.data;

  return (
    <Sheet open={Boolean(workspaceId)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="max-w-2xl">
        <SheetHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div className="flex flex-wrap items-center gap-2">
              {d && <StatusBadge status={d.workspace.status} />}
              {d && <Badge variant="info">{d.subscription.planName}</Badge>}
              {d?.latestEntitlement && (
                <Badge variant="neutral">
                  Snapshot v{d.latestEntitlement.snapshotVersion}
                </Badge>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={detailQuery.isFetching}
              onClick={() => void detailQuery.refetch()}
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  detailQuery.isFetching && "animate-spin"
                )}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
          <SheetTitle className="mt-1">
            {d ? d.workspace.organizationName : "Loading workspace..."}
          </SheetTitle>
          <SheetDescription>
            {d
              ? `Workspace ID: ${d.workspace.id} · Version ${d.workspace.version} · ${d.workspace.launchUrl ?? "Node unassigned"}`
              : "Fetching subscription state, overrides, usage, and timeline..."}
          </SheetDescription>
        </SheetHeader>

        <SheetBody>
          {detailQuery.isLoading || !d ? (
            <div className="space-y-4">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-44 w-full" />
            </div>
          ) : (
            <div className="space-y-5">
              {/* Plain-English Status Context Banner */}
              {d.statusDetail && (
                <Alert
                  variant={
                    d.workspace.status === "suspended"
                      ? "danger"
                      : d.workspace.status === "pending_payment" ||
                          d.workspace.status === "grace_read_only"
                        ? "warning"
                        : d.workspace.status === "active"
                          ? "success"
                          : "info"
                  }
                >
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <AlertTitle className="capitalize">
                      Current State: {d.workspace.status.replace(/_/g, " ")}
                    </AlertTitle>
                    <AlertDescription>{d.statusDetail}</AlertDescription>
                  </div>
                </Alert>
              )}

              {/* Live Quota Strip */}
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-4 sm:grid-cols-2">
                <UsageMeter
                  label="Seats"
                  usedLabel={`${d.workspace.activeSeats}`}
                  limitLabel={`${d.workspace.seatLimit} max`}
                  percent={Math.round(
                    (d.workspace.activeSeats / Math.max(1, d.workspace.seatLimit)) * 100
                  )}
                />
                <UsageMeter
                  label="Storage"
                  usedLabel={formatBytes(d.usage?.storageUsedBytes ?? 0)}
                  limitLabel={formatBytes(d.workspace.storageQuotaBytes)}
                  percent={d.usage?.storagePct ?? 0}
                />
              </div>

              <Tabs defaultValue="control">
                <TabsList className="w-full justify-start overflow-x-auto">
                  <TabsTrigger value="control">Control &amp; Node</TabsTrigger>
                  <TabsTrigger value="overrides">
                    Overrides ({d.overrides.filter((o) => !o.revokedAt).length})
                  </TabsTrigger>
                  <TabsTrigger value="members">
                    Members ({d.members.length})
                  </TabsTrigger>
                  <TabsTrigger value="history">
                    Invoices &amp; Timeline
                  </TabsTrigger>
                </TabsList>

                {/* TAB 1: SUBSCRIPTION CONTROL & APP NODE ASSIGNMENT */}
                <TabsContent value="control">
                  {!canOps ? (
                    <Alert variant="info">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <AlertTitle>Read-Only Role</AlertTitle>
                        <AlertDescription>
                          Only Ops Admin or Super Admin can modify workspace plan, node, seats, or suspension status.
                        </AlertDescription>
                      </div>
                    </Alert>
                  ) : (
                    <form
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (reason.trim().length < 4) {
                          toast.error("Provide an audit reason (min 4 characters).");
                          return;
                        }
                        controlMutation.mutate();
                      }}
                      className="space-y-4"
                    >
                      <FormField
                        id="ctrl-node"
                        label="Assigned Regional App Node (app1 / app2)"
                        hint="Least-loaded node is marked Recommended; full nodes are disabled automatically."
                      >
                        <AppNodeCapacitySelect
                          nodes={appNodes}
                          value={nodeId || undefined}
                          onValueChange={setNodeId}
                        />
                      </FormField>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <FormField id="ctrl-plan" label="Plan Tier">
                          <Select value={planCode} onValueChange={setPlanCode}>
                            <SelectTrigger id="ctrl-plan">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="free">Free (100 GB)</SelectItem>
                              <SelectItem value="bronze">Bronze (300 GB)</SelectItem>
                              <SelectItem value="silver">Silver (1 TB)</SelectItem>
                              <SelectItem value="gold">Gold (5 TB)</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormField>

                        <FormField id="ctrl-seats" label="Seat Limit">
                          <Input
                            id="ctrl-seats"
                            type="number"
                            min={1}
                            className="font-mono tabular-nums"
                            value={seatLimit}
                            onChange={(e) => setSeatLimit(e.target.value)}
                          />
                        </FormField>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <FormField id="ctrl-status" label="Lifecycle Control">
                          <Select value={status} onValueChange={setStatus}>
                            <SelectTrigger id="ctrl-status">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__unchanged__">
                                Keep current ({d.workspace.status})
                              </SelectItem>
                              <SelectItem value="active">Force Active (Full Access)</SelectItem>
                              <SelectItem value="grace_read_only">
                                Force Grace Read-Only (402 Writes)
                              </SelectItem>
                              <SelectItem value="suspended">
                                Instant Suspend (403 Lockout)
                              </SelectItem>
                              <SelectItem value="archived">Archive Workspace</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormField>

                        <FormField
                          id="ctrl-extend"
                          label="Extend Trial / Period (Days)"
                          hint="Optional comp/grace extension"
                        >
                          <Input
                            id="ctrl-extend"
                            type="number"
                            min={1}
                            placeholder="e.g. 14 or 30"
                            className="font-mono tabular-nums"
                            value={extendDays}
                            onChange={(e) => setExtendDays(e.target.value)}
                          />
                        </FormField>
                      </div>

                      <FormField id="ctrl-reason" label="Audit reason" required>
                        <Textarea
                          id="ctrl-reason"
                          placeholder="Explain why this subscription change is being applied..."
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </FormField>

                      <Button type="submit" disabled={controlMutation.isPending}>
                        {controlMutation.isPending
                          ? "Applying & pushing Ed25519 snapshot..."
                          : "Apply Subscription Control"}
                      </Button>
                    </form>
                  )}
                </TabsContent>

                {/* TAB 2: TIME-BOUNDED OVERRIDES */}
                <TabsContent value="overrides" className="space-y-4">
                  {canOps && (
                    <form
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (ovReason.trim().length < 4) {
                          toast.error("Enter an audit reason for the override.");
                          return;
                        }
                        addOverrideMutation.mutate();
                      }}
                      className="space-y-3 rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-4"
                    >
                      <div className="xt-section-title text-sm">
                        Grant Time-Bounded Override
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormField id="ov-type" label="Override Type">
                          <Select value={ovType} onValueChange={setOvType}>
                            <SelectTrigger id="ov-type">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="feature_flag">Enable Feature Flag</SelectItem>
                              <SelectItem value="storage_bonus_bytes">
                                Storage Bonus (+GB)
                              </SelectItem>
                              <SelectItem value="seat_bonus">Extra Seat Bonus</SelectItem>
                              <SelectItem value="read_only_force">Force Read-Only</SelectItem>
                            </SelectContent>
                          </Select>
                        </FormField>

                        {ovType === "feature_flag" ? (
                          <FormField id="ov-key" label="Feature">
                            <Select value={ovKey} onValueChange={setOvKey}>
                              <SelectTrigger id="ov-key">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="ocr_keyword_search">OCR Search</SelectItem>
                                <SelectItem value="document_chat">Document Chat</SelectItem>
                                <SelectItem value="reporting">Reporting</SelectItem>
                                <SelectItem value="ai_classification">AI Classification</SelectItem>
                                <SelectItem value="school_integrations">School Integrations</SelectItem>
                                <SelectItem value="lms">LMS</SelectItem>
                                <SelectItem value="public_chat">Public Chat</SelectItem>
                              </SelectContent>
                            </Select>
                          </FormField>
                        ) : (
                          <FormField
                            id="ov-num"
                            label={ovType === "storage_bonus_bytes" ? "Bonus GB" : "Bonus Seats"}
                          >
                            <Input
                              id="ov-num"
                              type="number"
                              className="font-mono"
                              value={ovNumVal}
                              onChange={(e) => setOvNumVal(e.target.value)}
                            />
                          </FormField>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FormField id="ov-exp" label="Auto-revert (Days)">
                          <Input
                            id="ov-exp"
                            type="number"
                            className="font-mono"
                            value={ovExpiresDays}
                            onChange={(e) => setOvExpiresDays(e.target.value)}
                          />
                        </FormField>
                        <div className="sm:col-span-2">
                          <FormField id="ov-reason" label="Audit reason" required>
                            <Input
                              id="ov-reason"
                              placeholder="e.g. 14-day LMS pilot approved by Sales"
                              value={ovReason}
                              onChange={(e) => setOvReason(e.target.value)}
                            />
                          </FormField>
                        </div>
                      </div>

                      <Button
                        type="submit"
                        size="sm"
                        disabled={addOverrideMutation.isPending}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Apply Override
                      </Button>
                    </form>
                  )}

                  <div className="space-y-2">
                    {d.overrides.length === 0 ? (
                      <p className="text-xs text-[var(--xt-ink-muted)]">
                        No entitlement overrides configured for this workspace.
                      </p>
                    ) : (
                      d.overrides.map((ov) => (
                        <div
                          key={ov.id}
                          className="flex items-start justify-between gap-3 rounded-md border border-[var(--xt-border)] bg-white p-3 text-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <Badge variant={ov.revokedAt ? "neutral" : "info"}>
                                {ov.overrideKey}
                              </Badge>
                              <span className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                                {JSON.stringify(ov.overrideValueJson)}
                              </span>
                            </div>
                            <p className="text-[var(--xt-ink-secondary)]">{ov.reason}</p>
                            <p className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                              {ov.revokedAt
                                ? `Revoked ${formatShortDate(ov.revokedAt)}`
                                : ov.expiresAt
                                  ? `Auto-expires ${formatShortDate(ov.expiresAt)}`
                                  : "No expiry"}
                            </p>
                          </div>
                          {canOps && !ov.revokedAt && (
                            <Button
                              variant="danger-outline"
                              size="xs"
                              onClick={() => revokeOverrideMutation.mutate(ov.id)}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </TabsContent>

                {/* TAB 3: MEMBERS */}
                <TabsContent value="members" className="space-y-4">
                  {canOps && (
                    <form
                      noValidate
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!memberEmail.includes("@") || memberName.trim().length < 2) {
                          toast.error("Enter valid member email and name.");
                          return;
                        }
                        addMemberMutation.mutate();
                      }}
                      className="grid grid-cols-1 gap-2.5 rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3.5 sm:grid-cols-12"
                    >
                      <div className="sm:col-span-4">
                        <Input
                          type="email"
                          placeholder="user@school.ac.th"
                          aria-label="Member email"
                          value={memberEmail}
                          onChange={(e) => setMemberEmail(e.target.value)}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          placeholder="Full name"
                          aria-label="Member full name"
                          value={memberName}
                          onChange={(e) => setMemberName(e.target.value)}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Select value={memberRole} onValueChange={setMemberRole}>
                          <SelectTrigger aria-label="Member role">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="member">Member</SelectItem>
                            <SelectItem value="org_admin">Org Admin</SelectItem>
                            <SelectItem value="billing_admin">Billing Admin</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="sm:col-span-2">
                        <Button
                          type="submit"
                          size="sm"
                          className="h-9 w-full"
                          disabled={addMemberMutation.isPending}
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Add
                        </Button>
                      </div>
                    </form>
                  )}

                  <div className="divide-y divide-[var(--xt-border)] rounded-lg border border-[var(--xt-border)] bg-white">
                    {d.members.map((m) => (
                      <div
                        key={m.membershipId}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-[var(--xt-ink)]">
                            {m.fullName || m.email}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                            {m.email} · {m.role}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={m.status} />
                          {canOps && m.role !== "org_owner" && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => removeMemberMutation.mutate(m.membershipId)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[var(--xt-danger)]" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </TabsContent>

                {/* TAB 4: INVOICES & TIMELINE */}
                <TabsContent value="history" className="space-y-4">
                  <div className="space-y-2">
                    <div className="xt-label-micro">Invoices ({d.invoices.length})</div>
                    {d.invoices.length === 0 ? (
                      <p className="text-xs text-[var(--xt-ink-muted)]">No invoices yet.</p>
                    ) : (
                      d.invoices.map((inv) => (
                        <div
                          key={inv.id}
                          className="space-y-1 rounded-md border border-[var(--xt-border)] bg-white px-3 py-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <CopyChip value={inv.invoiceNumber} />
                              <span className="capitalize text-[var(--xt-ink-secondary)]">
                                {inv.planCode} · {inv.seatCount} seats
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold tabular-nums">
                                {formatMinor(inv.totalMinor, inv.currencyCode)}
                              </span>
                              <StatusBadge status={inv.status} />
                            </div>
                          </div>
                          <p className="text-[11px] text-[var(--xt-ink-muted)]">
                            {inv.status === "paid"
                              ? `Settled in full${inv.paidAt ? ` on ${formatShortDate(inv.paidAt)}` : ""}`
                              : inv.status === "voided"
                                ? "Invoice voided — no payment required"
                                : inv.balanceMinor < inv.totalMinor
                                  ? `Partial payment verified — balance ${formatMinor(inv.balanceMinor, inv.currencyCode)} still due (due ${formatShortDate(inv.dueAt)})`
                                  : `Open invoice — waiting for payment confirmation (due ${formatShortDate(inv.dueAt)})`}
                          </p>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="xt-label-micro">Subscription Timeline</div>
                    <div className="divide-y divide-[var(--xt-border)] rounded-md border border-[var(--xt-border)] bg-white">
                      {d.timeline.map((ev) => (
                        <div key={ev.id} className="px-3 py-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-semibold text-[var(--xt-ink)]">
                              {ev.eventType}
                            </span>
                            <span className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                              {formatDateTime(ev.createdAt)}
                            </span>
                          </div>
                          {ev.reason && (
                            <p className="mt-0.5 text-[var(--xt-ink-secondary)]">
                              {ev.reason}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
