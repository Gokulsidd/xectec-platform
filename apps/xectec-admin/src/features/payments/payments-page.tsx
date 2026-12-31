"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Download,
  Eye,
  FileImage,
  FileText,
  Plus,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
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
  Textarea,
  cn,
  toast,
} from "@xectec/ui";
import { ActionTooltip } from "@/components/shell/action-tooltip";
import { AdminPageBar } from "@/components/shell/admin-page-bar";
import { canPerformFinanceMutation } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatMinor, formatShortDate } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import {
  adminApi,
  type AdminInvoiceQueueItem,
} from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

const INVOICE_FILTERS = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "partially_paid", label: "Partial" },
  { value: "paid", label: "Paid" },
  { value: "overdue", label: "Overdue" },
  { value: "cancelled", label: "Cancelled" },
];

const PAYMENT_METHODS = [
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "promptpay", label: "PromptPay" },
  { value: "upi", label: "UPI / NEFT / RTGS" },
  { value: "wire_transfer", label: "Wire / SWIFT" },
  { value: "cheque", label: "Cheque" },
  { value: "cash", label: "Cash" },
  { value: "corporate_po", label: "Corporate PO" },
  { value: "other", label: "Other" },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function defaultTaxForCountry(countryCode: string): { name: string; pct: string } {
  const cc = countryCode.toUpperCase();
  if (cc === "TH") return { name: "VAT", pct: "7" };
  if (cc === "IN") return { name: "GST", pct: "18" };
  return { name: "Tax", pct: "0" };
}

export function PaymentsQueueView() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const canManageBilling = canPerformFinanceMutation(admin?.role);

  const [statusFilter, setStatusFilter] = React.useState(
    searchParams.get("status") ?? "all"
  );
  const [search, setSearch] = React.useState(searchParams.get("search") ?? "");

  // ---- New Manual Invoice & Payment Entry Dialog ----
  const [createOpen, setCreateOpen] = React.useState(false);
  const [workspaceId, setWorkspaceId] = React.useState("");
  const [invoiceNumber, setInvoiceNumber] = React.useState("");
  const [invoiceDate, setInvoiceDate] = React.useState(todayIso);
  const [dueDate, setDueDate] = React.useState(() => addDaysIso(14));
  const [planCode, setPlanCode] = React.useState("bronze");
  const [billingCycle, setBillingCycle] = React.useState("yearly");
  const [seatCount, setSeatCount] = React.useState("10");
  const [currencyCode, setCurrencyCode] = React.useState("THB");
  const [subtotalMajor, setSubtotalMajor] = React.useState("");
  const [taxName, setTaxName] = React.useState("VAT");
  const [taxPct, setTaxPct] = React.useState("7");
  const [paymentMethod, setPaymentMethod] = React.useState("bank_transfer");
  const [initialTxRef, setInitialTxRef] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [invoiceFile, setInvoiceFile] = React.useState<File | null>(null);
  const [invoicePreviewUrl, setInvoicePreviewUrl] = React.useState<string | null>(null);

  // ---- Update Payment Status Dialog ----
  const [updatingInv, setUpdatingInv] = React.useState<AdminInvoiceQueueItem | null>(
    null
  );
  const [updStatus, setUpdStatus] = React.useState<
    "pending" | "partially_paid" | "settled" | "overdue" | "cancelled"
  >("settled");
  const [updMethod, setUpdMethod] = React.useState("bank_transfer");
  const [updTxRef, setUpdTxRef] = React.useState("");
  const [updAmountMajor, setUpdAmountMajor] = React.useState("");
  const [updDate, setUpdDate] = React.useState(todayIso);
  const [updNote, setUpdNote] = React.useState("");
  const [receiptFile, setReceiptFile] = React.useState<File | null>(null);

  // ---- Inline Attachment Preview Modal ----
  const [previewDoc, setPreviewDoc] = React.useState<{
    title: string;
    subtitle: string;
    url: string;
    downloadUrl: string;
    isPdf: boolean;
    filename: string;
  } | null>(null);

  const invoicesQuery = useQuery({
    queryKey: adminQueryKeys.invoices(statusFilter),
    queryFn: () => adminApi.listInvoices(statusFilter),
  });

  const customersQuery = useQuery({
    queryKey: adminQueryKeys.workspaces({}),
    queryFn: () => adminApi.listCustomers({}),
    staleTime: 30_000,
  });

  // Handle query-param deep links (?new=1&customerId=...)
  React.useEffect(() => {
    const paramStatus = searchParams.get("status");
    const paramSearch = searchParams.get("search");
    const paramNew = searchParams.get("new");
    const paramCustomer = searchParams.get("customerId");

    if (paramStatus) setStatusFilter(paramStatus);
    if (paramSearch) setSearch(paramSearch);
    if (paramNew === "1" && canManageBilling) {
      if (paramCustomer) setWorkspaceId(paramCustomer);
      setCreateOpen(true);
    }
  }, [searchParams, canManageBilling]);

  // Auto-populate customer defaults when selecting customer in New Entry modal
  React.useEffect(() => {
    if (!workspaceId || !customersQuery.data) return;
    const match = customersQuery.data.find((c) => c.workspace.id === workspaceId);
    if (!match) return;
    setPlanCode(match.subscription.planCode || "bronze");
    setBillingCycle(match.subscription.billingCycle || "yearly");
    setSeatCount(String(match.workspace.seatLimit || 1));
    setCurrencyCode(match.subscription.currencyCode || "THB");
    const tax = defaultTaxForCountry(match.workspace.countryCode);
    setTaxName(tax.name);
    setTaxPct(tax.pct);
  }, [workspaceId, customersQuery.data]);

  // Object URL cleanup for local invoice file preview
  React.useEffect(() => {
    if (!invoiceFile || !invoiceFile.type.startsWith("image/")) {
      setInvoicePreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(invoiceFile);
    setInvoicePreviewUrl(objUrl);
    return () => URL.revokeObjectURL(objUrl);
  }, [invoiceFile]);

  // Pre-fill Update Status dialog when opening an invoice
  React.useEffect(() => {
    if (!updatingInv) return;
    setUpdStatus(updatingInv.status === "paid" ? "settled" : "settled");
    setUpdMethod(updatingInv.latestPaymentMethod || "bank_transfer");
    setUpdTxRef(updatingInv.latestPaymentRef || "");
    setUpdAmountMajor(
      ((updatingInv.balanceMinor > 0 ? updatingInv.balanceMinor : updatingInv.totalMinor) / 100).toFixed(2)
    );
    setUpdDate(updatingInv.latestPaymentDate || todayIso());
    setUpdNote(updatingInv.latestPaymentNote || "");
    setReceiptFile(null);
  }, [updatingInv]);

  const parsedSubtotal = Number.parseFloat(subtotalMajor) || 0;
  const parsedTaxPct = Number.parseFloat(taxPct) || 0;
  const computedTaxMajor = Math.round(parsedSubtotal * parsedTaxPct) / 100;
  const computedTotalMajor = parsedSubtotal + computedTaxMajor;

  const createMutation = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.set("workspaceId", workspaceId);
      fd.set("invoiceNumber", invoiceNumber.trim());
      fd.set("invoiceDate", invoiceDate);
      fd.set("dueDate", dueDate);
      fd.set("planCode", planCode);
      fd.set("billingCycle", billingCycle);
      fd.set("seatCount", String(Math.max(1, Number.parseInt(seatCount, 10) || 1)));
      fd.set("currencyCode", currencyCode);
      const subMinor = Math.round(parsedSubtotal * 100);
      const taxMinor = Math.round(computedTaxMajor * 100);
      const totMinor = subMinor + taxMinor;
      fd.set("subtotalMinor", String(subMinor));
      fd.set("taxName", taxName.trim() || "Tax");
      fd.set("taxRateBps", String(Math.round(parsedTaxPct * 100)));
      fd.set("taxMinor", String(taxMinor));
      fd.set("totalMinor", String(totMinor));
      fd.set("paymentMethod", paymentMethod);
      if (initialTxRef.trim()) fd.set("transactionRef", initialTxRef.trim());
      if (notes.trim()) fd.set("notes", notes.trim());
      if (invoiceFile) fd.set("attachment", invoiceFile);
      return adminApi.createManualInvoice(fd);
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setCreateOpen(false);
      setInvoiceNumber("");
      setSubtotalMajor("");
      setInitialTxRef("");
      setNotes("");
      setInvoiceFile(null);
      toast.success(`Invoice ${res.invoiceNumber} entered as Pending.`);
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const updateStatusMutation = useMutation({
    mutationFn: () => {
      if (!updatingInv) throw new Error("No invoice selected.");
      const fd = new FormData();
      fd.set("status", updStatus);
      fd.set("paymentMethod", updMethod);
      if (updTxRef.trim()) fd.set("transactionRef", updTxRef.trim());
      const amt = Number.parseFloat(updAmountMajor);
      if (!Number.isNaN(amt) && amt > 0) {
        fd.set("amountPaidMinor", String(Math.round(amt * 100)));
      }
      if (updDate) fd.set("paymentDate", updDate);
      if (updNote.trim()) fd.set("note", updNote.trim());
      if (receiptFile) fd.set("receipt", receiptFile);
      return adminApi.updateManualInvoicePayment(updatingInv.id, fd);
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      setUpdatingInv(null);
      toast.success(
        res.status === "paid"
          ? `Invoice ${res.invoiceNumber} marked Paid / Settled! Customer converted to Active Paid.`
          : `Invoice ${res.invoiceNumber} updated to ${res.status.replace(/_/g, " ")}.`
      );
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const filteredInvoices = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = invoicesQuery.data ?? [];
    if (!q) return list;
    return list.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.organizationName.toLowerCase().includes(q) ||
        (inv.ownerEmail ?? "").toLowerCase().includes(q) ||
        (inv.contactPhone ?? "").toLowerCase().includes(q) ||
        (inv.latestPaymentRef ?? "").toLowerCase().includes(q)
    );
  }, [invoicesQuery.data, search]);

  const handleFilePick = (
    file: File | null,
    setter: React.Dispatch<React.SetStateAction<File | null>>
  ) => {
    if (!file) return;
    const allowed = new Set([
      "image/png",
      "image/jpeg",
      "image/webp",
      "application/pdf",
    ]);
    if (!allowed.has(file.type)) {
      toast.error("Only PNG, JPEG, WEBP images and PDF files are allowed.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Attachment size must be 10 MB or smaller.");
      return;
    }
    setter(file);
  };

  return (
    <div className="space-y-3">
      <AdminPageBar
        title="Payments"
        meta={
          <span className="rounded border border-[#d8e0ea] bg-white px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#475569] tabular-nums">
            {filteredInvoices.length}
          </span>
        }
        actions={
          <>
            <ActionTooltip label="Refresh invoice entries">
              <Button
                variant="secondary"
                size="sm"
                className="h-7.5 w-7.5 p-0"
                onClick={() => void invoicesQuery.refetch()}
                disabled={invoicesQuery.isFetching}
                aria-label="Refresh invoices"
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5",
                    invoicesQuery.isFetching && "animate-spin"
                  )}
                  aria-hidden="true"
                />
              </Button>
            </ActionTooltip>
            {canManageBilling && (
              <ActionTooltip label="Create manual invoice entry and attach PDF/image">
                <Button
                  size="sm"
                  className="h-7.5 px-2.5 text-[12px]"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  New Invoice
                </Button>
              </ActionTooltip>
            )}
          </>
        }
      />

      <DataTableFrame
        className="border-[#cfd8e3] shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        isLoading={invoicesQuery.isLoading}
        error={
          invoicesQuery.isError ? getAdminErrorMessage(invoicesQuery.error) : null
        }
        onRetry={() => void invoicesQuery.refetch()}
        isEmpty={filteredInvoices.length === 0}
        emptyTitle="No invoices found"
        emptyDescription="Create a new invoice entry or adjust your filters."
        onResetFilters={() => {
          setStatusFilter("all");
          setSearch("");
        }}
        skeletonColumns={7}
        toolbar={
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search invoice #, customer, email, or ref..."
            filters={INVOICE_FILTERS}
            activeFilter={statusFilter}
            onFilterChange={setStatusFilter}
          />
        }
      >
        <Table className="text-[12px]">
          <TableHeader>
            <TableRow className="bg-[#f8fafc] hover:bg-[#f8fafc]">
              <TableHead className="h-8 whitespace-nowrap px-3">Invoice</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Customer</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Plan</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5 text-right">Total</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5 text-right">Paid</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Due</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">File</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Payment</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-2.5">Status</TableHead>
              <TableHead className="h-8 whitespace-nowrap px-3 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredInvoices.map((inv) => {
              const isPaid = inv.status === "paid";
              return (
                <TableRow key={inv.id} className="hover:bg-[#f8fafc]">
                  {/* Invoice */}
                  <TableCell className="whitespace-nowrap px-3 py-2">
                    <div className="flex flex-col items-start gap-0.5">
                      <CopyChip value={inv.invoiceNumber} />
                      <span className="font-mono text-[10px] text-[#64748b]">
                        {inv.invoiceDate || formatShortDate(inv.createdAt)}
                      </span>
                    </div>
                  </TableCell>

                  {/* Customer */}
                  <TableCell className="max-w-[180px] px-2.5 py-2">
                    <Link
                      href={`/customers/${inv.workspaceId}`}
                      className="block truncate font-semibold text-[#0f172a] hover:text-[#0f6cbd] hover:underline"
                      title={inv.organizationName}
                    >
                      {inv.organizationName}
                    </Link>
                    {inv.ownerEmail && (
                      <span
                        className="block truncate font-mono text-[10px] text-[#64748b]"
                        title={inv.ownerEmail}
                      >
                        {inv.ownerEmail}
                      </span>
                    )}
                  </TableCell>

                  {/* Plan */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2">
                    <div className="flex items-center gap-1">
                      <Badge variant="neutral" className="px-1.5 py-0 text-[10.5px] capitalize">
                        {inv.planCode}
                      </Badge>
                      <span className="font-mono text-[10px] text-[#64748b]">
                        {inv.seatCount}s/{inv.billingCycle === "monthly" ? "mo" : "yr"}
                      </span>
                    </div>
                  </TableCell>

                  {/* Total */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums">
                    <ActionTooltip label={`${inv.taxName} ${(inv.taxRateBps / 100).toFixed(0)}% included`}>
                      <span className="font-semibold text-[#0f172a]">
                        {formatMinor(inv.totalMinor, inv.currencyCode)}
                      </span>
                    </ActionTooltip>
                  </TableCell>

                  {/* Paid */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2 text-right font-mono tabular-nums">
                    <span
                      className={
                        inv.amountPaidMinor > 0
                          ? "font-medium text-[#107c10]"
                          : "text-[#94a3b8]"
                      }
                    >
                      {inv.amountPaidMinor > 0
                        ? formatMinor(inv.amountPaidMinor, inv.currencyCode)
                        : "—"}
                    </span>
                  </TableCell>

                  {/* Due */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2 font-mono text-[11px] tabular-nums text-[#475569]">
                    {formatShortDate(inv.dueAt)}
                  </TableCell>

                  {/* File */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2">
                    {inv.hasAttachment ? (
                      <div className="flex items-center gap-1">
                        <ActionTooltip label="Preview attached invoice">
                          <Button
                            size="xs"
                            variant="secondary"
                            className="h-6.5 px-2 text-[11px]"
                            onClick={() =>
                              setPreviewDoc({
                                title: `Invoice ${inv.invoiceNumber}`,
                                subtitle: `${inv.organizationName} · ${inv.attachmentName ?? "Invoice file"}`,
                                url: adminApi.getInvoiceAttachmentUrl(inv.id, false),
                                downloadUrl: adminApi.getInvoiceAttachmentUrl(inv.id, true),
                                isPdf: inv.attachmentMime === "application/pdf",
                                filename: inv.attachmentName || `${inv.invoiceNumber}.png`,
                              })
                            }
                          >
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            View
                          </Button>
                        </ActionTooltip>
                        <ActionTooltip label="Download invoice file">
                          <Button
                            asChild
                            size="icon-sm"
                            variant="ghost"
                            className="h-6.5 w-6.5"
                            aria-label={`Download ${inv.invoiceNumber}`}
                          >
                            <a
                              href={adminApi.getInvoiceAttachmentUrl(inv.id, true)}
                              download={inv.attachmentName || undefined}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                        </ActionTooltip>
                      </div>
                    ) : (
                      <span className="text-[11px] text-[#94a3b8]">—</span>
                    )}
                  </TableCell>

                  {/* Payment */}
                  <TableCell className="max-w-[160px] px-2.5 py-2">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-mono text-[11px] text-[#334155]">
                        {inv.latestPaymentRef ||
                          (inv.latestPaymentMethod
                            ? inv.latestPaymentMethod.replace(/_/g, " ")
                            : "—")}
                      </span>
                      {inv.hasReceipt && inv.latestPaymentId && (
                        <ActionTooltip label="View payment receipt">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewDoc({
                                title: `Payment Receipt · ${inv.invoiceNumber}`,
                                subtitle: inv.receiptName || "Payment receipt",
                                url: adminApi.getPaymentReceiptUrl(inv.latestPaymentId!, false),
                                downloadUrl: adminApi.getPaymentReceiptUrl(
                                  inv.latestPaymentId!,
                                  true
                                ),
                                isPdf: (inv.receiptName || "").toLowerCase().endsWith(".pdf"),
                                filename: inv.receiptName || "receipt.png",
                              })
                            }
                            aria-label="View payment receipt"
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-[#d8e0ea] bg-[#f8fafc] text-[#0f6cbd] hover:bg-[#eff6ff]"
                          >
                            <FileImage className="h-3 w-3" />
                          </button>
                        </ActionTooltip>
                      )}
                    </div>
                  </TableCell>

                  {/* Status */}
                  <TableCell className="whitespace-nowrap px-2.5 py-2">
                    {inv.paidAt ? (
                      <ActionTooltip label={`Settled ${formatShortDate(inv.paidAt)}`}>
                        <span className="inline-flex">
                          <StatusBadge status={inv.status} className="px-2 py-0.5 text-[10.5px]" />
                        </span>
                      </ActionTooltip>
                    ) : (
                      <StatusBadge status={inv.status} className="px-2 py-0.5 text-[10.5px]" />
                    )}
                  </TableCell>

                  {/* Action */}
                  <TableCell className="whitespace-nowrap px-3 py-2 text-right">
                    {canManageBilling && !isPaid ? (
                      <ActionTooltip label="Record payment ref, upload receipt, or settle invoice" side="left">
                        <Button
                          size="xs"
                          className="h-7 px-2 text-[11.5px]"
                          onClick={() => setUpdatingInv(inv)}
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Update
                        </Button>
                      </ActionTooltip>
                    ) : isPaid ? (
                      <span className="text-[11px] font-semibold text-[#107c10]">
                        Settled
                      </span>
                    ) : (
                      <span className="text-[11px] text-[#94a3b8]">View</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </DataTableFrame>

      {/* ==================== NEW MANUAL INVOICE & PAYMENT ENTRY DIALOG ==================== */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto rounded-2xl">
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              if (!workspaceId) {
                toast.error("Select a customer.");
                return;
              }
              if (!invoiceNumber.trim()) {
                toast.error("Enter the invoice number.");
                return;
              }
              if (computedTotalMajor <= 0) {
                toast.error("Enter a valid invoice subtotal (> 0).");
                return;
              }
              createMutation.mutate();
            }}
            className="space-y-5"
          >
            <DialogHeader>
              <DialogTitle>New Invoice &amp; Payment Entry (Pending)</DialogTitle>
              <DialogDescription>
                Log the external invoice sent to the customer, attach the invoice image/PDF, and save it as Pending until payment is confirmed.
              </DialogDescription>
            </DialogHeader>

            {/* Customer Selection */}
            <FormField id="man-cust" label="Customer / Organisation" required>
              <Select value={workspaceId} onValueChange={setWorkspaceId}>
                <SelectTrigger id="man-cust">
                  <SelectValue placeholder="Select customer..." />
                </SelectTrigger>
                <SelectContent>
                  {(customersQuery.data ?? []).map((item) => (
                    <SelectItem key={item.workspace.id} value={item.workspace.id}>
                      {item.workspace.organizationName} ({item.workspace.ownerEmail ?? item.workspace.countryCode}) ·{" "}
                      {item.workspace.status.replace(/_/g, " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            {/* Invoice Number & Dates */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField id="man-inv-num" label="Invoice Number" required>
                <Input
                  id="man-inv-num"
                  placeholder="e.g. INV-2026-0042"
                  className="font-mono"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                />
              </FormField>
              <FormField id="man-inv-date" label="Invoice Date">
                <Input
                  id="man-inv-date"
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                />
              </FormField>
              <FormField id="man-due-date" label="Due Date">
                <Input
                  id="man-due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </FormField>
            </div>

            {/* Plan, Cycle, Seats, Currency */}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <FormField id="man-plan" label="Plan">
                <Select value={planCode} onValueChange={setPlanCode}>
                  <SelectTrigger id="man-plan">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="individual">Individual</SelectItem>
                    <SelectItem value="bronze">Bronze</SelectItem>
                    <SelectItem value="silver">Silver</SelectItem>
                    <SelectItem value="gold">Gold</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="man-cycle" label="Cycle">
                <Select value={billingCycle} onValueChange={setBillingCycle}>
                  <SelectTrigger id="man-cycle">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yearly">Yearly</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField id="man-seats" label="Seats">
                <Input
                  id="man-seats"
                  type="number"
                  min={1}
                  className="font-mono"
                  value={seatCount}
                  onChange={(e) => setSeatCount(e.target.value)}
                />
              </FormField>
              <FormField id="man-curr" label="Currency">
                <Select value={currencyCode} onValueChange={setCurrencyCode}>
                  <SelectTrigger id="man-curr">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="THB">THB (฿)</SelectItem>
                    <SelectItem value="INR">INR (₹)</SelectItem>
                    <SelectItem value="USD">USD ($)</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            </div>

            {/* Subtotal, Tax & Computed Total */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <FormField id="man-sub" label={`Subtotal (${currencyCode})`} required>
                <Input
                  id="man-sub"
                  type="number"
                  step="0.01"
                  min={0}
                  placeholder="0.00"
                  className="font-mono tabular-nums"
                  value={subtotalMajor}
                  onChange={(e) => setSubtotalMajor(e.target.value)}
                />
              </FormField>
              <FormField id="man-tax-name" label="Tax Label">
                <Input
                  id="man-tax-name"
                  placeholder="VAT / GST"
                  value={taxName}
                  onChange={(e) => setTaxName(e.target.value)}
                />
              </FormField>
              <FormField id="man-tax-pct" label="Tax %">
                <Input
                  id="man-tax-pct"
                  type="number"
                  step="0.01"
                  min={0}
                  max={50}
                  className="font-mono tabular-nums"
                  value={taxPct}
                  onChange={(e) => setTaxPct(e.target.value)}
                />
              </FormField>
              <div className="flex flex-col justify-end">
                <div className="rounded-lg border border-[var(--xt-brand-border)] bg-[var(--xt-brand-soft)]/60 px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--xt-brand-deep)]">
                    Total ({currencyCode})
                  </div>
                  <div className="font-mono text-sm font-bold text-[var(--xt-ink)] tabular-nums">
                    {computedTotalMajor.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Invoice Image / PDF Attachment Upload */}
            <FormField
              id="man-file"
              label="Attach Invoice Image or PDF"
              hint="PNG, JPG, WEBP, or PDF up to 10 MB. Stored securely on server; customer can view & download it."
            >
              <div className="rounded-xl border border-dashed border-[var(--xt-border-strong)] bg-[var(--xt-surface-subtle)] p-4">
                {!invoiceFile ? (
                  <label className="flex cursor-pointer flex-col items-center justify-center gap-2 py-2 text-center">
                    <Upload className="h-5 w-5 text-[var(--xt-brand)]" />
                    <span className="text-xs font-semibold text-[var(--xt-ink)]">
                      Click to select invoice image or PDF
                    </span>
                    <span className="text-[11px] text-[var(--xt-ink-muted)]">
                      PNG, JPEG, WEBP, or PDF (max 10 MB)
                    </span>
                    <input
                      id="man-file"
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf"
                      className="sr-only"
                      onChange={(e) =>
                        handleFilePick(e.target.files?.[0] ?? null, setInvoiceFile)
                      }
                    />
                  </label>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {invoicePreviewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={invoicePreviewUrl}
                          alt="Invoice preview"
                          className="h-12 w-12 shrink-0 rounded-md border border-[var(--xt-border)] object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-[var(--xt-border)] bg-white text-[var(--xt-brand)]">
                          <FileText className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[var(--xt-ink)]">
                          {invoiceFile.name}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                          {(invoiceFile.size / 1024).toFixed(1)} KB
                        </div>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => setInvoiceFile(null)}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
            </FormField>

            {/* Optional Initial Payment Details */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField id="man-method" label="Expected Payment Method">
                <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                  <SelectTrigger id="man-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                id="man-tx"
                label="Payment Reference (Optional)"
                hint="Leave blank if payment has not arrived yet."
              >
                <Input
                  id="man-tx"
                  placeholder="Bank / UPI / Cheque ref"
                  className="font-mono"
                  value={initialTxRef}
                  onChange={(e) => setInitialTxRef(e.target.value)}
                />
              </FormField>
            </div>

            <FormField id="man-notes" label="Notes">
              <Textarea
                id="man-notes"
                placeholder="Invoice sent externally via email on..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending
                  ? "Saving Pending Entry..."
                  : "Save as Pending"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ==================== UPDATE PAYMENT STATUS DIALOG ==================== */}
      <Dialog
        open={Boolean(updatingInv)}
        onOpenChange={(o) => !o && setUpdatingInv(null)}
      >
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto rounded-2xl">
          {updatingInv && (
            <form
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  updStatus === "partially_paid" &&
                  (Number.parseFloat(updAmountMajor) || 0) <= 0
                ) {
                  toast.error("Enter the amount received for a partial payment.");
                  return;
                }
                updateStatusMutation.mutate();
              }}
              className="space-y-4"
            >
              <DialogHeader>
                <div className="flex items-center gap-2">
                  <CopyChip value={updatingInv.invoiceNumber} />
                  <StatusBadge status={updatingInv.status} />
                </div>
                <DialogTitle className="mt-1">
                  Update Payment · {updatingInv.organizationName}
                </DialogTitle>
                <DialogDescription>
                  Invoice Total:{" "}
                  {formatMinor(updatingInv.totalMinor, updatingInv.currencyCode)} · Due{" "}
                  {formatShortDate(updatingInv.dueAt)}
                </DialogDescription>
              </DialogHeader>

              <FormField id="upd-status" label="Payment Status" required>
                <Select
                  value={updStatus}
                  onValueChange={(v) =>
                    setUpdStatus(
                      v as
                        | "pending"
                        | "partially_paid"
                        | "settled"
                        | "overdue"
                        | "cancelled"
                    )
                  }
                >
                  <SelectTrigger id="upd-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="settled">
                      Paid / Settled (Convert to Active Paid)
                    </SelectItem>
                    <SelectItem value="partially_paid">Partially Paid</SelectItem>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="overdue">Overdue</SelectItem>
                    <SelectItem value="cancelled">Cancelled</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>

              {updStatus === "settled" && (
                <Alert variant="success">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <AlertTitle>Automatic Paid Conversion</AlertTitle>
                    <AlertDescription>
                      Marking <strong>Paid / Settled</strong> converts this customer to{" "}
                      <strong>Active (Paid)</strong> (preserving any remaining free trial days)
                      and syncs entitlements to their App Node automatically.
                    </AlertDescription>
                  </div>
                </Alert>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField id="upd-method" label="Payment Method">
                  <Select value={updMethod} onValueChange={setUpdMethod}>
                    <SelectTrigger id="upd-method">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((m) => (
                        <SelectItem key={m.value} value={m.value}>
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>

                <FormField id="upd-date" label="Payment Date">
                  <Input
                    id="upd-date"
                    type="date"
                    value={updDate}
                    onChange={(e) => setUpdDate(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField
                  id="upd-amt"
                  label={`Amount Paid (${updatingInv.currencyCode})`}
                >
                  <Input
                    id="upd-amt"
                    type="number"
                    step="0.01"
                    className="font-mono tabular-nums"
                    value={updAmountMajor}
                    onChange={(e) => setUpdAmountMajor(e.target.value)}
                  />
                </FormField>

                <FormField id="upd-tx" label="Transaction / Bank / UTR Ref">
                  <Input
                    id="upd-tx"
                    placeholder="e.g. UTR-99887766"
                    className="font-mono"
                    value={updTxRef}
                    onChange={(e) => setUpdTxRef(e.target.value)}
                  />
                </FormField>
              </div>

              <FormField
                id="upd-receipt"
                label="Payment Receipt / Bank Slip (Optional)"
                hint="PNG, JPG, WEBP, or PDF up to 10 MB."
              >
                <Input
                  id="upd-receipt"
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf"
                  onChange={(e) =>
                    handleFilePick(e.target.files?.[0] ?? null, setReceiptFile)
                  }
                />
              </FormField>

              <FormField id="upd-note" label="Verification / Call Notes">
                <Textarea
                  id="upd-note"
                  placeholder="e.g. Verified bank transfer over phone & statement"
                  value={updNote}
                  onChange={(e) => setUpdNote(e.target.value)}
                />
              </FormField>

              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setUpdatingInv(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={updStatus === "cancelled" ? "danger" : "primary"}
                  disabled={updateStatusMutation.isPending}
                >
                  {updateStatusMutation.isPending
                    ? "Updating..."
                    : updStatus === "settled"
                      ? "Mark Paid / Settled"
                      : "Save Status Update"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ==================== ATTACHMENT PREVIEW MODAL ==================== */}
      <Dialog
        open={Boolean(previewDoc)}
        onOpenChange={(o) => !o && setPreviewDoc(null)}
      >
        <DialogContent className="max-w-3xl rounded-2xl">
          <DialogHeader>
            <DialogTitle>{previewDoc?.title}</DialogTitle>
            <DialogDescription>{previewDoc?.subtitle}</DialogDescription>
          </DialogHeader>
          {previewDoc && (
            <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-xl border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2">
              {previewDoc.isPdf ? (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.title}
                  className="h-[65vh] w-full rounded-lg border-0 bg-white"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewDoc.url}
                  alt={previewDoc.title}
                  className="max-h-[65vh] w-auto rounded-lg object-contain"
                />
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setPreviewDoc(null)}>
              Close
            </Button>
            {previewDoc && (
              <Button asChild>
                <a href={previewDoc.downloadUrl} download={previewDoc.filename}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download File
                </a>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
