"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  CreditCard,
  ExternalLink,
  KeyRound,
  RefreshCw,
  UserPlus,
  Users,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  UsageMeter,
  toast,
} from "@xectec/ui";
import { formatBytes, formatDateTime, formatMinor, safeExternalUrl } from "@/lib/format";
import type { WorkspaceSessionData } from "@/features/types";

interface ConsoleOverview {
  workspace: {
    id: string;
    organizationName: string;
    status: string;
    seatLimit: number;
    activeSeats: number;
    storageQuotaBytes: number;
    appNodeCode?: string | null;
  };
  subscription: {
    planCode: string;
    planName: string;
    planVersion: number;
    billingCycle: string;
    currencyCode: string;
    seatCount: number;
    status: string;
    daysRemaining?: number | null;
  };
  usage?: {
    storageUsedBytes: number;
    storageQuotaBytes: number;
    storagePct: number;
    alertLevel: string;
  } | null;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    planCode: string;
    billingCycle: string;
    seatCount: number;
    currencyCode: string;
    totalMinor: number;
    balanceMinor: number;
    status: string;
    dueAt: string;
  }>;
  myRole: string;
}

interface MembersResponse {
  seatLimit: number;
  activeSeats: number;
  pendingInvites: number;
  members: Array<{
    membershipId: string;
    email: string;
    fullName: string;
    role: string;
    status: string;
  }>;
  invites: Array<{
    id: string;
    email: string;
    fullName: string;
    role: string;
    status: string;
    joinUrl?: string | null;
  }>;
}

async function cpFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/cp${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(init?.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      (body as { detail?: string; title?: string }).detail ||
        (body as { title?: string }).title ||
        `HTTP ${res.status}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return body as T;
}

interface EmbeddedSettingsPanelProps {
  session: WorkspaceSessionData;
  portalUrl: string;
}

export function EmbeddedSettingsPanel({
  session,
  portalUrl,
}: EmbeddedSettingsPanelProps) {
  const queryClient = useQueryClient();
  const wsParam = `?workspaceId=${encodeURIComponent(session.workspaceId)}`;

  // Invite form state
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteName, setInviteName] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<"member" | "org_admin">("member");

  // Upgrade modal state
  const [upgradeOpen, setUpgradeOpen] = React.useState(false);
  const [targetPlan, setTargetPlan] = React.useState<"bronze" | "silver" | "gold">("silver");
  const [targetCycle, setTargetCycle] = React.useState<"monthly" | "yearly">("yearly");
  const [targetSeats, setTargetSeats] = React.useState("10");

  // Payment Ref submit modal state
  const [payInvoice, setPayInvoice] = React.useState<ConsoleOverview["invoices"][number] | null>(
    null
  );
  const [payMethod, setPayMethod] = React.useState<"bank_transfer" | "promptpay" | "corporate_po">(
    "bank_transfer"
  );
  const [payRef, setPayRef] = React.useState("");
  const [payNote, setPayNote] = React.useState("");

  const overviewQuery = useQuery({
    queryKey: ["ws-embedded", "overview", session.workspaceId],
    queryFn: () => cpFetch<ConsoleOverview>(`/api/v1/console/overview${wsParam}`),
    retry: false,
  });

  const membersQuery = useQuery({
    queryKey: ["ws-embedded", "members", session.workspaceId],
    queryFn: () => cpFetch<MembersResponse>(`/api/v1/console/members${wsParam}`),
    enabled: overviewQuery.isSuccess,
    retry: false,
  });

  const bridgeAuthMutation = useMutation({
    mutationFn: () =>
      cpFetch("/api/v1/auth/microsoft/verify", {
        method: "POST",
        body: JSON.stringify({
          email: session.email,
          fullName: session.fullName,
          msOid: session.msOid,
          msTid: "common-org-tenant",
        }),
      }),
    onSuccess: () => {
      toast.success("Connected Control Plane Settings session via Microsoft SSO.");
      void queryClient.invalidateQueries({ queryKey: ["ws-embedded"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const inviteMutation = useMutation({
    mutationFn: () =>
      cpFetch<{ joinUrl?: string | null }>(`/api/v1/console/invites${wsParam}`, {
        method: "POST",
        body: JSON.stringify({
          email: inviteEmail.trim().toLowerCase(),
          fullName: inviteName.trim(),
          role: inviteRole,
        }),
      }),
    onSuccess: () => {
      toast.success(`Invitation created for ${inviteEmail}. Copy the /join link below.`);
      setInviteEmail("");
      setInviteName("");
      void queryClient.invalidateQueries({ queryKey: ["ws-embedded"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const upgradeMutation = useMutation({
    mutationFn: () =>
      cpFetch<{ invoiceNumber: string }>(`/api/v1/console/subscription/upgrade${wsParam}`, {
        method: "POST",
        body: JSON.stringify({
          targetPlanCode: targetPlan,
          billingCycle: targetCycle,
          seatCount: Number(targetSeats),
          currencyCode: overviewQuery.data?.subscription.currencyCode || "THB",
        }),
      }),
    onSuccess: (inv) => {
      toast.success(
        `Upgrade invoice ${inv.invoiceNumber} generated. Submit your bank/PromptPay reference below.`
      );
      setUpgradeOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["ws-embedded"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const payRefMutation = useMutation({
    mutationFn: () => {
      if (!payInvoice) throw new Error("No invoice selected");
      return cpFetch(
        `/api/v1/console/invoices/${encodeURIComponent(payInvoice.invoiceNumber)}/payments${wsParam}`,
        {
          method: "POST",
          body: JSON.stringify({
            method: payMethod,
            transactionRef: payRef.trim(),
            amountMinor: payInvoice.balanceMinor,
            transferDate: new Date().toISOString().slice(0, 10),
            payerNote: payNote.trim() || undefined,
          }),
        }
      );
    },
    onSuccess: () => {
      toast.success(
        `Payment reference submitted for ${payInvoice?.invoiceNumber}. Ready for Finance verification in xectec-admin.`
      );
      setPayInvoice(null);
      setPayRef("");
      setPayNote("");
      void queryClient.invalidateQueries({ queryKey: ["ws-embedded"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const isAuthNeeded =
    overviewQuery.isError &&
    ((overviewQuery.error as Error & { status?: number }).status === 401 ||
      (overviewQuery.error as Error & { status?: number }).status === 403);

  const safePortalConsole = safeExternalUrl(`${portalUrl}/console`);

  if (isAuthNeeded) {
    return (
      <Card accentStrip>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
            Connect Embedded Control Plane Session
          </CardTitle>
          <CardDescription>
            This hybrid In-App <strong>Settings → Team &amp; Subscription</strong> panel proxies{" "}
            <code className="font-mono text-[11px]">/api/v1/console/*</code> directly inside the App Workspace so org owners never leave the product for daily seat/billing tasks.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button
            disabled={bridgeAuthMutation.isPending}
            onClick={() => bridgeAuthMutation.mutate()}
          >
            {bridgeAuthMutation.isPending
              ? "Connecting..."
              : `Connect as ${session.email} (MS SSO Bridge)`}
          </Button>
          {safePortalConsole && (
            <Button asChild variant="secondary">
              <a href={safePortalConsole} target="_blank" rel="noopener noreferrer">
                Open Standalone Customer Portal
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  if (overviewQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <Alert variant="danger">
        <AlertTitle>Unable to load embedded Settings</AlertTitle>
        <AlertDescription className="space-y-2">
          <p>{(overviewQuery.error as Error)?.message || "Control Plane unreachable."}</p>
          <Button size="sm" variant="secondary" onClick={() => void overviewQuery.refetch()}>
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const ov = overviewQuery.data;
  const membersData = membersQuery.data;
  const canManage = ov.myRole === "org_owner" || ov.myRole === "org_admin";

  return (
    <div className="space-y-5">
      {/* Subscription & Usage Summary */}
      <Card accentStrip>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">
                  {ov.workspace.organizationName} — {ov.subscription.planName} Plan
                </CardTitle>
                <StatusBadge status={ov.subscription.status} />
                <Badge variant="brand" className="font-mono">
                  {ov.subscription.billingCycle}
                </Badge>
              </div>
              <CardDescription className="mt-1 text-xs">
                Live data fetched straight from Control Plane{" "}
                <code className="font-mono text-[11px]">GET /api/v1/console/overview</code>{" "}
                via same-origin workspace BFF proxy.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void queryClient.invalidateQueries({ queryKey: ["ws-embedded"] })}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Sync
              </Button>
              {canManage && (
                <Button size="sm" onClick={() => setUpgradeOpen(true)}>
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  Upgrade Plan / Seats
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <UsageMeter
            label="Licensed Seats"
            usedLabel={`${ov.workspace.activeSeats} active`}
            limitLabel={`${ov.workspace.seatLimit} licensed`}
            percent={Math.round(
              (ov.workspace.activeSeats / Math.max(1, ov.workspace.seatLimit)) * 100
            )}
          />
          <UsageMeter
            label="Reported Cloud Storage (Control Plane)"
            usedLabel={formatBytes(ov.usage?.storageUsedBytes ?? 0)}
            limitLabel={formatBytes(ov.workspace.storageQuotaBytes)}
            percent={ov.usage?.storagePct ?? 0}
          />
        </CardContent>
      </Card>

      {/* Invoices & Reference Submission (No S3) */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <CreditCard className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
            Invoices &amp; Payment References
          </CardTitle>
          <CardDescription className="text-xs">
            Submit bank transfer, PromptPay, or corporate PO references directly against an invoice number.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {ov.invoices.length === 0 ? (
            <p className="text-xs text-[var(--xt-ink-muted)]">
              No invoices issued yet for this workspace.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Plan / Seats</TableHead>
                  <TableHead>Total / Balance</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ov.invoices.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell>
                      <CopyChip value={inv.invoiceNumber} />
                      <p className="mt-0.5 text-[11px] text-[var(--xt-ink-muted)]">
                        Due {formatDateTime(inv.dueAt)}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs">
                      <span className="font-semibold uppercase">{inv.planCode}</span> •{" "}
                      {inv.seatCount} seats ({inv.billingCycle})
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">
                      <div>{formatMinor(inv.totalMinor, inv.currencyCode)}</div>
                      {inv.balanceMinor > 0 && (
                        <div className="text-[11px] text-[var(--xt-warning)]">
                          Due: {formatMinor(inv.balanceMinor, inv.currencyCode)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={inv.status} />
                    </TableCell>
                    <TableCell className="text-right">
                      {canManage && inv.balanceMinor > 0 && inv.status !== "paid" ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setPayInvoice(inv);
                            setPayRef("");
                            setPayNote("");
                          }}
                        >
                          Submit Payment Ref
                        </Button>
                      ) : (
                        <span className="text-[11px] text-[var(--xt-ink-muted)]">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Team & Seats */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Users className="h-4 w-4 text-[var(--xt-brand)]" aria-hidden="true" />
            Team &amp; Teammate Invitations
          </CardTitle>
          <CardDescription className="text-xs">
            Row-locked seat enforcement across active members + pending invitations (synced to App Nodes via{" "}
            <code className="font-mono text-[11px]">/cp-bridge/v1/users/sync</code>).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canManage && (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!inviteEmail.includes("@") || inviteName.trim().length < 2) {
                  toast.error("Enter a valid teammate email and full name.");
                  return;
                }
                inviteMutation.mutate();
              }}
              className="grid grid-cols-1 gap-2.5 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3 sm:grid-cols-12"
            >
              <div className="sm:col-span-4">
                <Input
                  type="email"
                  placeholder="teacher@school.ac.th"
                  aria-label="Teammate email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  placeholder="Full name"
                  aria-label="Teammate full name"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                />
              </div>
              <div className="sm:col-span-3">
                <Select
                  value={inviteRole}
                  onValueChange={(v) => setInviteRole(v as "member" | "org_admin")}
                >
                  <SelectTrigger aria-label="Invite role">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="member">Member</SelectItem>
                    <SelectItem value="org_admin">Org Admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Button
                  type="submit"
                  size="sm"
                  className="h-9 w-full"
                  disabled={inviteMutation.isPending}
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Invite
                </Button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-2">
              <p className="xt-label-micro">
                Active Members ({membersData?.members.length ?? 0})
              </p>
              <div className="divide-y divide-[var(--xt-border)] rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-white">
                {(membersData?.members ?? []).map((m) => (
                  <div
                    key={m.membershipId}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[var(--xt-ink)]">{m.fullName}</p>
                      <p className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                        {m.email} • {m.role}
                      </p>
                    </div>
                    <StatusBadge status={m.status} />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="xt-label-micro">
                Pending Invitations ({membersData?.invites.length ?? 0})
              </p>
              <div className="divide-y divide-[var(--xt-border)] rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-white">
                {(membersData?.invites ?? []).length === 0 ? (
                  <p className="px-3 py-3 text-xs text-[var(--xt-ink-muted)]">
                    No pending invites.
                  </p>
                ) : (
                  (membersData?.invites ?? []).map((inv) => (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[var(--xt-ink)]">{inv.fullName}</p>
                        <p className="font-mono text-[10.5px] text-[var(--xt-ink-muted)]">
                          {inv.email} • {inv.role}
                        </p>
                      </div>
                      {inv.joinUrl ? (
                        <CopyChip value={inv.joinUrl} label="Copy /join link" />
                      ) : (
                        <StatusBadge status={inv.status} />
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Upgrade Dialog */}
      <Dialog open={upgradeOpen} onOpenChange={setUpgradeOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Request Plan or Seat Upgrade</DialogTitle>
            <DialogDescription>
              Generates an upgrade invoice immediately in Control Plane. Once Finance verifies payment, your new Ed25519 snapshot unlocks automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <FormField id="upg-plan" label="Target Plan">
              <Select
                value={targetPlan}
                onValueChange={(v) => setTargetPlan(v as "bronze" | "silver" | "gold")}
              >
                <SelectTrigger id="upg-plan">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bronze">Bronze (300 GB, OCR, Doc Chat)</SelectItem>
                  <SelectItem value="silver">Silver (1 TB, AI Classify, School Integrations)</SelectItem>
                  <SelectItem value="gold">Gold (1-5 TB, LMS, Public Chat)</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField id="upg-cycle" label="Billing Cycle">
                <Select
                  value={targetCycle}
                  onValueChange={(v) => setTargetCycle(v as "monthly" | "yearly")}
                >
                  <SelectTrigger id="upg-cycle">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yearly">Yearly</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="upg-seats" label="Total Seats">
                <Input
                  id="upg-seats"
                  type="number"
                  min={5}
                  value={targetSeats}
                  onChange={(e) => setTargetSeats(e.target.value)}
                />
              </FormField>
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setUpgradeOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={upgradeMutation.isPending}
              onClick={() => upgradeMutation.mutate()}
            >
              {upgradeMutation.isPending ? "Generating..." : "Generate Upgrade Invoice"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Payment Reference Dialog */}
      <Dialog open={Boolean(payInvoice)} onOpenChange={(o) => !o && setPayInvoice(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Submit Payment Reference</DialogTitle>
            <DialogDescription>
              Invoice {payInvoice?.invoiceNumber} — Balance{" "}
              {payInvoice
                ? formatMinor(payInvoice.balanceMinor, payInvoice.currencyCode)
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <FormField id="pay-method" label="Payment Method">
              <Select
                value={payMethod}
                onValueChange={(v) =>
                  setPayMethod(v as "bank_transfer" | "promptpay" | "corporate_po")
                }
              >
                <SelectTrigger id="pay-method">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bank_transfer">Bank Wire / Transfer</SelectItem>
                  <SelectItem value="promptpay">PromptPay QR Ref</SelectItem>
                  <SelectItem value="corporate_po">Corporate Purchase Order</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField id="pay-ref" label="Transaction / UTR / PO Reference" required>
              <Input
                id="pay-ref"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g. KBank-20261229-9981"
              />
            </FormField>
            <FormField id="pay-note" label="Note (optional)">
              <Input
                id="pay-note"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="Transferred from School Finance account"
              />
            </FormField>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setPayInvoice(null)}>
              Cancel
            </Button>
            <Button
              disabled={payRefMutation.isPending || payRef.trim().length < 3}
              onClick={() => payRefMutation.mutate()}
            >
              {payRefMutation.isPending ? "Submitting..." : "Submit Reference"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
