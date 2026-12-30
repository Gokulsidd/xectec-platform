"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileText,
  Plus,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AppNodeCapacitySelect,
  Badge,
  Button,
  CopyChip,
  DataTableFrame,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FilterToolbar,
  FormField,
  Input,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  toast,
} from "@xectec/ui";
import { canPerformFinanceMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatMinor, formatShortDate } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import {
  adminApi,
  type AdminInvoiceQueueItem,
  type PaymentQueueItem,
} from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

const INVOICE_FILTERS = [
  { value: "all", label: "All Invoices" },
  { value: "awaiting_customer", label: "Awaiting Customer" },
  { value: "awaiting_verification", label: "Awaiting Finance Check" },
  { value: "open", label: "Open" },
  { value: "partially_paid", label: "Partially Paid" },
  { value: "paid", label: "Paid" },
];

const PAYMENT_FILTERS = [
  { value: "all", label: "All" },
  { value: "pending_verification", label: "Pending Verification" },
  { value: "short_paid", label: "Short-Paid" },
  { value: "info_requested", label: "Info Requested" },
  { value: "settled", label: "Settled" },
  { value: "rejected", label: "Rejected" },
];

function getInvoiceStageBadge(stage: string): {
  label: string;
  variant: "brand" | "success" | "warning" | "danger" | "info" | "neutral";
} {
  switch (stage) {
    case "awaiting_customer":
      return { label: "Waiting on Customer", variant: "warning" };
    case "awaiting_verification":
      return { label: "Finance Action Needed", variant: "brand" };
    case "awaiting_checker":
      return { label: "2nd Finance Reviewer Needed", variant: "brand" };
    case "overdue":
      return { label: "Past Due · Unpaid", variant: "danger" };
    case "ref_rejected":
      return { label: "Ref Rejected · Resubmit Needed", variant: "danger" };
    case "info_requested":
      return { label: "Clarification Requested", variant: "info" };
    case "balance_due":
      return { label: "Partial Balance Due", variant: "warning" };
    case "settled":
      return { label: "Paid & Activated", variant: "success" };
    case "voided":
      return { label: "Voided", variant: "neutral" };
    default:
      return { label: stage.replace(/_/g, " "), variant: "neutral" };
  }
}

export function PaymentsQueueView() {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const canFinance = canPerformFinanceMutation(admin?.role);

  const [activeTab, setActiveTab] = React.useState<"invoices" | "payments">("invoices");
  const [invoiceFilter, setInvoiceFilter] = React.useState("all");
  const [invoiceSearch, setInvoiceSearch] = React.useState("");

  const [statusFilter, setStatusFilter] = React.useState("all");
  const [search, setSearch] = React.useState("");

  // Verify Dialog state
  const [verifying, setVerifying] = React.useState<PaymentQueueItem | null>(null);
  const [decision, setDecision] = React.useState<
    "settled" | "short_paid" | "info_requested" | "rejected"
  >("settled");
  const [receivedMajor, setReceivedMajor] = React.useState("");
  const [targetNodeId, setTargetNodeId] = React.useState("");
  const [verifyNote, setVerifyNote] = React.useState("");

  // Record Offline Reference Dialog state
  const [recordOpen, setRecordOpen] = React.useState(false);
  const [recInvoiceRef, setRecInvoiceRef] = React.useState("");
  const [recMethod, setRecMethod] = React.useState("bank_transfer");
  const [recTxRef, setRecTxRef] = React.useState("");
  const [recAmountMajor, setRecAmountMajor] = React.useState("");
  const [recDate, setRecDate] = React.useState(() => new Date().toISOString().slice(0, 10));

  const invoicesQuery = useQuery({
    queryKey: adminQueryKeys.invoices(invoiceFilter),
    queryFn: () => adminApi.listInvoices(invoiceFilter),
  });

  const paymentsQuery = useQuery({
    queryKey: adminQueryKeys.payments(statusFilter),
    queryFn: () => adminApi.listPayments(statusFilter),
  });

  const nodesQuery = useQuery({
    queryKey: adminQueryKeys.appNodes,
    queryFn: () => adminApi.listAppNodes(),
    staleTime: 30_000,
  });

  React.useEffect(() => {
    if (verifying) {
      setDecision("settled");
      setReceivedMajor((verifying.submittedMinor / 100).toFixed(2));
      setTargetNodeId(verifying.assignedAppNodeId ?? "");
      setVerifyNote("");
    }
  }, [verifying]);

  const verifyMutation = useMutation({
    mutationFn: () => {
      if (!verifying) throw new Error("No payment selected.");
      const parsed = Number.parseFloat(receivedMajor);
      return adminApi.verifyPayment(verifying.id, {
        decision,
        receivedMinor:
          decision === "settled" || decision === "short_paid"
            ? Math.round((Number.isNaN(parsed) ? 0 : parsed) * 100)
            : undefined,
        appNodeId: decision === "settled" && targetNodeId ? targetNodeId : undefined,
        note: verifyNote.trim(),
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setVerifying(null);
      toast.success(
        res.status === "settled"
          ? "Payment settled! Workspace activated & Ed25519 entitlement pushed."
          : `Payment updated to ${res.status}.`
      );
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const recordMutation = useMutation({
    mutationFn: () => {
      const parsed = Number.parseFloat(recAmountMajor);
      return adminApi.recordPayment(recInvoiceRef.trim(), {
        method: recMethod,
        transactionRef: recTxRef.trim(),
        amountMinor: Math.round((Number.isNaN(parsed) ? 0 : parsed) * 100),
        transferDate: recDate,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setRecordOpen(false);
      setRecInvoiceRef("");
      setRecTxRef("");
      setRecAmountMajor("");
      toast.success("Offline reference recorded (awaits second-reviewer verification).");
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const filteredInvoices = React.useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    const list = invoicesQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.organizationName.toLowerCase().includes(q) ||
        (inv.latestPaymentRef ?? "").toLowerCase().includes(q) ||
        inv.statusReason.toLowerCase().includes(q)
    );
  }, [invoicesQuery.data, invoiceSearch]);

  const filteredPayments = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = paymentsQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (p) =>
        p.invoiceNumber.toLowerCase().includes(q) ||
        p.transactionRef.toLowerCase().includes(q) ||
        p.organizationName.toLowerCase().includes(q) ||
        (p.statusReason ?? "").toLowerCase().includes(q)
    );
  }, [paymentsQuery.data, search]);

  const pendingRefsCount = (paymentsQuery.data ?? []).filter(
    (p) => p.status === "pending_verification"
  ).length;
  const openInvoicesCount = (invoicesQuery.data ?? []).filter(
    (i) => i.status === "open" || i.status === "partially_paid"
  ).length;

  function openRecordForInvoice(inv: AdminInvoiceQueueItem) {
    setRecInvoiceRef(inv.invoiceNumber);
    setRecAmountMajor((inv.balanceMinor / 100).toFixed(2));
    setRecTxRef("");
    setRecordOpen(true);
  }

  function jumpToPaymentRef(invoiceNumber: string) {
    setStatusFilter("all");
    setSearch(invoiceNumber);
    setActiveTab("payments");
  }

  const isMakerCheckerBlocked =
    Boolean(verifying) && verifying?.submittedByActor === `admin:${admin?.id}`;

  const isRefreshing = invoicesQuery.isFetching || paymentsQuery.isFetching;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Finance & AR Verification"
        title="Invoices & Payment Verification"
        subtitle="Track every issued invoice — whether awaiting customer transfer, pending Finance bank check, short-paid, or settled — and verify payment references in one click."
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
                void invoicesQuery.refetch();
                void paymentsQuery.refetch();
                void nodesQuery.refetch();
              }}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")}
                aria-hidden="true"
              />
              Refresh
            </Button>
            {canFinance && (
              <Button
                size="sm"
                onClick={() => {
                  setRecInvoiceRef("");
                  setRecAmountMajor("");
                  setRecTxRef("");
                  setRecordOpen(true);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Record Offline Reference
              </Button>
            )}
          </div>
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as "invoices" | "payments")}
      >
        <TabsList>
          <TabsTrigger value="invoices" className="gap-2">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>All Invoices &amp; Billing Status</span>
            {openInvoicesCount > 0 && (
              <Badge variant="warning">{openInvoicesCount} open</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="payments" className="gap-2">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Submitted Payment Refs</span>
            {pendingRefsCount > 0 && (
              <Badge variant="brand">{pendingRefsCount} to verify</Badge>
            )}
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: ALL INVOICES (INCLUDING UNPAID / WAITING FOR CUSTOMER) */}
        <TabsContent value="invoices" className="mt-4">
          <DataTableFrame
            isLoading={invoicesQuery.isLoading}
            error={
              invoicesQuery.isError ? getAdminErrorMessage(invoicesQuery.error) : null
            }
            onRetry={() => void invoicesQuery.refetch()}
            isEmpty={filteredInvoices.length === 0}
            emptyTitle="No invoices match this filter"
            emptyDescription="Invoices appear immediately when a customer registers a paid tier, requests an upgrade, or when Sales converts a Gold inquiry."
            onResetFilters={() => {
              setInvoiceFilter("all");
              setInvoiceSearch("");
            }}
            skeletonColumns={6}
            toolbar={
              <FilterToolbar
                search={invoiceSearch}
                onSearchChange={setInvoiceSearch}
                searchPlaceholder="Search INV-..., organization, ref, or status reason..."
                filters={INVOICE_FILTERS}
                activeFilter={invoiceFilter}
                onFilterChange={setInvoiceFilter}
              />
            }
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Organization &amp; Plan</TableHead>
                  <TableHead>Total / Balance</TableHead>
                  <TableHead>Billing Status &amp; Next Step</TableHead>
                  <TableHead>Due Date</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredInvoices.map((inv) => {
                  const stageMeta = getInvoiceStageBadge(inv.statusStage);
                  return (
                    <TableRow key={inv.id}>
                      <TableCell>
                        <CopyChip value={inv.invoiceNumber} />
                        <div className="mt-1 text-[11px] capitalize text-[var(--xt-ink-muted)]">
                          {inv.invoiceType.replace(/_/g, " ")}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-semibold text-[var(--xt-ink)]">
                          {inv.organizationName}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--xt-ink-muted)]">
                          <Badge variant="neutral" className="capitalize">
                            {inv.planCode}
                          </Badge>
                          <span>
                            {inv.seatCount} seats · {inv.billingCycle}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">
                        <div className="font-semibold text-[var(--xt-ink)]">
                          {formatMinor(inv.totalMinor, inv.currencyCode)}
                        </div>
                        {inv.balanceMinor > 0 ? (
                          <div className="text-[11px] text-[var(--xt-warning)]">
                            Due: {formatMinor(inv.balanceMinor, inv.currencyCode)}
                          </div>
                        ) : (
                          <div className="text-[11px] text-[var(--xt-success)]">
                            Paid in full
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[320px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={inv.status} />
                          <Badge variant={stageMeta.variant}>{stageMeta.label}</Badge>
                        </div>
                        <p className="mt-1.5 text-[11.5px] leading-snug text-[var(--xt-ink-secondary)]">
                          {inv.statusReason}
                        </p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs text-[var(--xt-ink-secondary)]">
                        {formatShortDate(inv.dueAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          {inv.pendingPaymentsCount > 0 && (
                            <Button
                              size="sm"
                              onClick={() => jumpToPaymentRef(inv.invoiceNumber)}
                            >
                              Review Ref
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          )}
                          {canFinance &&
                            inv.status !== "paid" &&
                            inv.status !== "voided" &&
                            inv.pendingPaymentsCount === 0 && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openRecordForInvoice(inv)}
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                Record Ref
                              </Button>
                            )}
                          {inv.status === "paid" && (
                            <span className="text-xs font-medium text-[var(--xt-success)]">
                              Settled
                            </span>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </DataTableFrame>
        </TabsContent>

        {/* TAB 2: SUBMITTED PAYMENT REFERENCES */}
        <TabsContent value="payments" className="mt-4">
          <DataTableFrame
            isLoading={paymentsQuery.isLoading}
            error={
              paymentsQuery.isError ? getAdminErrorMessage(paymentsQuery.error) : null
            }
            onRetry={() => void paymentsQuery.refetch()}
            isEmpty={filteredPayments.length === 0}
            emptyTitle="No submitted payment references in this queue"
            emptyDescription="Switch filter tabs, or check the All Invoices tab to see invoices still waiting on customers to submit their transfer ref."
            onResetFilters={() => {
              setStatusFilter("all");
              setSearch("");
            }}
            skeletonColumns={7}
            toolbar={
              <FilterToolbar
                search={search}
                onSearchChange={setSearch}
                searchPlaceholder="Search INV-..., bank ref, org, or reason..."
                filters={PAYMENT_FILTERS}
                activeFilter={statusFilter}
                onFilterChange={setStatusFilter}
              />
            }
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Organization</TableHead>
                  <TableHead>Transaction Ref</TableHead>
                  <TableHead>Submitted vs Expected</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Status &amp; Explanation</TableHead>
                  <TableHead className="text-right">Review</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredPayments.map((p) => {
                  const delta = p.submittedMinor - p.invoiceTotalMinor;
                  const canVerifyRow = canFinance && p.status !== "settled";
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        <CopyChip value={p.invoiceNumber} />
                      </TableCell>
                      <TableCell>
                        <div className="font-semibold text-[var(--xt-ink)]">
                          {p.organizationName}
                        </div>
                        <Badge variant="neutral" className="mt-0.5 capitalize">
                          {p.planCode}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <CopyChip value={p.transactionRef} />
                        <div className="mt-1 text-[11px] capitalize text-[var(--xt-ink-muted)]">
                          {p.method.replace(/_/g, " ")}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">
                        <div className="font-semibold text-[var(--xt-ink)]">
                          {formatMinor(p.submittedMinor, p.currencyCode)}
                        </div>
                        <div className="text-[11px] text-[var(--xt-ink-muted)]">
                          of {formatMinor(p.invoiceTotalMinor, p.currencyCode)}{" "}
                          {delta < 0 && (
                            <span className="font-semibold text-[var(--xt-warning)]">
                              (short {formatMinor(Math.abs(delta), p.currencyCode)})
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs text-[var(--xt-ink-secondary)]">
                        {p.transferDate}
                      </TableCell>
                      <TableCell className="max-w-[290px]">
                        <StatusBadge status={p.status} />
                        {p.statusReason && (
                          <p className="mt-1 text-[11px] leading-snug text-[var(--xt-ink-secondary)]">
                            {p.statusReason}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {canVerifyRow ? (
                          <Button size="sm" onClick={() => setVerifying(p)}>
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Verify
                          </Button>
                        ) : (
                          <span className="text-xs text-[var(--xt-ink-muted)]">
                            {p.verificationNote ? "Verified" : "View-only"}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </DataTableFrame>
        </TabsContent>
      </Tabs>

      {/* Verify Payment & 1-Click Assign App Node Dialog */}
      <Dialog open={Boolean(verifying)} onOpenChange={(o) => !o && setVerifying(null)}>
        <DialogContent className="max-w-lg">
          {verifying && (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (verifyNote.trim().length < 3) {
                  toast.error("Provide a short reconciliation note.");
                  return;
                }
                verifyMutation.mutate();
              }}
              className="space-y-4"
            >
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <CopyChip value={verifying.invoiceNumber} />
                  <CopyChip value={verifying.transactionRef} />
                </div>
                <DialogTitle className="mt-1">
                  Verify Payment · {verifying.organizationName}
                </DialogTitle>
                <DialogDescription>
                  Invoice Total: {formatMinor(verifying.invoiceTotalMinor, verifying.currencyCode)} ·
                  Submitted: {formatMinor(verifying.submittedMinor, verifying.currencyCode)} on{" "}
                  {verifying.transferDate}
                </DialogDescription>
              </DialogHeader>

              {isMakerCheckerBlocked && (
                <Alert variant="danger">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <AlertTitle>Maker-Checker Policy Enforced</AlertTitle>
                    <AlertDescription>
                      You recorded this offline payment reference yourself. A second finance reviewer must verify it.
                    </AlertDescription>
                  </div>
                </Alert>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField id="ver-dec" label="Decision">
                  <Select
                    value={decision}
                    onValueChange={(v) =>
                      setDecision(
                        v as "settled" | "short_paid" | "info_requested" | "rejected"
                      )
                    }
                  >
                    <SelectTrigger id="ver-dec">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="settled">Settled (Approve &amp; Activate)</SelectItem>
                      <SelectItem value="short_paid">Short-Paid (Partial)</SelectItem>
                      <SelectItem value="info_requested">Request Clarification</SelectItem>
                      <SelectItem value="rejected">Reject Reference</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>

                {(decision === "settled" || decision === "short_paid") && (
                  <FormField
                    id="ver-amt"
                    label={`Actual Received (${verifying.currencyCode})`}
                  >
                    <Input
                      id="ver-amt"
                      type="number"
                      step="0.01"
                      className="font-mono tabular-nums"
                      value={receivedMajor}
                      onChange={(e) => setReceivedMajor(e.target.value)}
                    />
                  </FormField>
                )}
              </div>

              {decision === "settled" && (
                <FormField
                  id="ver-node"
                  label="Assign Regional App Node (app1 / app2)"
                  hint="Select target node based on capacity, or leave blank to auto-pick least loaded."
                >
                  <AppNodeCapacitySelect
                    nodes={nodesQuery.data ?? []}
                    value={targetNodeId || undefined}
                    onValueChange={setTargetNodeId}
                  />
                </FormField>
              )}

              <FormField id="ver-note" label="Reconciliation note" required>
                <Textarea
                  id="ver-note"
                  placeholder="e.g. Matched KBank incoming wire ref on 29 Dec statement"
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                />
              </FormField>

              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setVerifying(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={decision === "rejected" ? "danger" : "primary"}
                  disabled={verifyMutation.isPending || isMakerCheckerBlocked}
                >
                  {verifyMutation.isPending ? "Processing..." : "Confirm Verification"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Record Offline Reference Dialog */}
      <Dialog open={recordOpen} onOpenChange={setRecordOpen}>
        <DialogContent className="max-w-md">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!recInvoiceRef.trim() || recTxRef.trim().length < 4) {
                toast.error("Enter Invoice Number and Transaction Reference ID.");
                return;
              }
              recordMutation.mutate();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Record Offline Payment Reference</DialogTitle>
              <DialogDescription>
                Record a bank wire or Corporate PO received offline. Under Maker-Checker policy, a second reviewer verifies it.
              </DialogDescription>
            </DialogHeader>
            <FormField id="rec-inv" label="Invoice Number or ID" required>
              <Input
                id="rec-inv"
                placeholder="INV-2026-XXXXXX"
                className="font-mono"
                value={recInvoiceRef}
                onChange={(e) => setRecInvoiceRef(e.target.value)}
              />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField id="rec-method" label="Method">
                <Select value={recMethod} onValueChange={setRecMethod}>
                  <SelectTrigger id="rec-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value="promptpay">PromptPay</SelectItem>
                    <SelectItem value="corporate_po">Corporate PO</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="rec-date" label="Transfer Date">
                <Input
                  id="rec-date"
                  type="date"
                  value={recDate}
                  onChange={(e) => setRecDate(e.target.value)}
                />
              </FormField>
            </div>
            <FormField id="rec-tx" label="Bank / PO Reference ID" required>
              <Input
                id="rec-tx"
                placeholder="WIRE-REF-9921"
                className="font-mono"
                value={recTxRef}
                onChange={(e) => setRecTxRef(e.target.value)}
              />
            </FormField>
            <FormField id="rec-amt" label="Amount (Major units)" required>
              <Input
                id="rec-amt"
                type="number"
                step="0.01"
                className="font-mono"
                value={recAmountMajor}
                onChange={(e) => setRecAmountMajor(e.target.value)}
              />
            </FormField>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRecordOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={recordMutation.isPending}>
                {recordMutation.isPending ? "Recording..." : "Record Reference"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
