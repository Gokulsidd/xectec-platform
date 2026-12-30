"use client";

import * as React from "react";
import { Building2, CreditCard, ReceiptText } from "lucide-react";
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
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@xectec/ui";
import { formatMinorCurrency, formatShortDate } from "@/lib/money-helpers";
import type { InvoiceRecord } from "@/services/domains/portal.api";
import { PaymentReferenceDialog } from "./payment-reference-dialog";

interface BillingPanelProps {
  workspaceId: string;
  invoices: InvoiceRecord[];
  paymentInstructions?: Record<string, string | number> | null;
  canManageBilling: boolean;
  preselectedInvoice?: InvoiceRecord | null;
  onClearPreselected?: () => void;
}

export function BillingPanel({
  workspaceId,
  invoices,
  paymentInstructions,
  canManageBilling,
  preselectedInvoice = null,
  onClearPreselected,
}: BillingPanelProps) {
  const [selectedInvoice, setSelectedInvoice] = React.useState<InvoiceRecord | null>(
    preselectedInvoice
  );

  React.useEffect(() => {
    if (preselectedInvoice) {
      setSelectedInvoice(preselectedInvoice);
    }
  }, [preselectedInvoice]);

  const handleClose = (open: boolean) => {
    if (!open) {
      setSelectedInvoice(null);
      onClearPreselected?.();
    }
  };

  return (
    <div className="space-y-5">
      {/* Bank / PromptPay Transfer Instructions Strip */}
      {paymentInstructions && (
        <Card accentStrip>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[var(--xt-brand)]" />
              Bank Transfer / PromptPay Instructions
            </CardTitle>
            <CardDescription>
              Reference your <strong className="font-mono">INV-...</strong> number when transferring and submit your transfer reference ID below — no receipt upload needed.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              {paymentInstructions.bankName && (
                <div className="xt-surface-muted p-3">
                  <dt className="xt-label-micro">Bank</dt>
                  <dd className="mt-1 font-semibold text-[var(--xt-ink)]">
                    {String(paymentInstructions.bankName)}
                  </dd>
                </div>
              )}
              {paymentInstructions.accountName && (
                <div className="xt-surface-muted p-3">
                  <dt className="xt-label-micro">Account Name</dt>
                  <dd className="mt-1 font-semibold text-[var(--xt-ink)]">
                    {String(paymentInstructions.accountName)}
                  </dd>
                </div>
              )}
              {paymentInstructions.accountNumber && (
                <div className="xt-surface-muted p-3">
                  <dt className="xt-label-micro">Account Number</dt>
                  <dd className="mt-1">
                    <CopyChip value={String(paymentInstructions.accountNumber)} />
                  </dd>
                </div>
              )}
              {paymentInstructions.promptPayId && (
                <div className="xt-surface-muted p-3">
                  <dt className="xt-label-micro">PromptPay / Tax ID</dt>
                  <dd className="mt-1">
                    <CopyChip value={String(paymentInstructions.promptPayId)} />
                  </dd>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>
      )}

      {/* Invoices & Submitted Payment References Table */}
      <DataTableFrame
        isEmpty={invoices.length === 0}
        emptyTitle="No invoices issued yet"
        emptyDescription="Free and active trial workspaces do not incur charges until you upgrade to a paid plan."
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice #</TableHead>
              <TableHead>Plan &amp; Seats</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Balance</TableHead>
              <TableHead>Due Date</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((inv) => {
              const isOpen = inv.status === "open" || inv.status === "partially_paid";
              return (
                <React.Fragment key={inv.id}>
                  <TableRow>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <CopyChip value={inv.invoiceNumber} />
                        <Badge variant="neutral">{inv.invoiceType}</Badge>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-semibold capitalize text-[var(--xt-ink)]">
                        {inv.planCode} ({inv.billingCycle})
                      </div>
                      <div className="font-mono text-xs text-[var(--xt-ink-muted)] tabular-nums">
                        {inv.seatCount} seats · {inv.taxName} {(inv.taxRateBps / 100).toFixed(0)}%
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={inv.status} />
                    </TableCell>
                    <TableCell className="font-mono font-semibold tabular-nums text-[var(--xt-ink)]">
                      {formatMinorCurrency(inv.totalMinor, inv.currencyCode)}
                    </TableCell>
                    <TableCell className="font-mono tabular-nums text-[var(--xt-ink-secondary)]">
                      {formatMinorCurrency(inv.balanceMinor, inv.currencyCode)}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-[var(--xt-ink-secondary)]">
                      {formatShortDate(inv.dueAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      {isOpen && canManageBilling ? (
                        <Button
                          size="sm"
                          onClick={() => setSelectedInvoice(inv)}
                        >
                          <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                          Submit Payment Ref
                        </Button>
                      ) : (
                        <span className="text-xs text-[var(--xt-ink-muted)]">
                          {inv.paidAt ? `Paid ${formatShortDate(inv.paidAt)}` : "—"}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>

                  {inv.payments.length > 0 && (
                    <TableRow className="bg-[var(--xt-surface-subtle)]/65 hover:bg-[var(--xt-surface-subtle)]/65">
                      <TableCell colSpan={7} className="py-2.5 pl-8">
                        <div className="space-y-1.5">
                          <div className="xt-label-micro flex items-center gap-1.5">
                            <ReceiptText className="h-3 w-3 text-[var(--xt-brand)]" />
                            Submitted Payment References ({inv.payments.length})
                          </div>
                          <div className="divide-y divide-[var(--xt-border)] rounded-md border border-[var(--xt-border)] bg-white">
                            {inv.payments.map((p) => (
                              <div
                                key={p.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <CopyChip value={p.transactionRef} />
                                  <span className="capitalize text-[var(--xt-ink-secondary)]">
                                    {p.method.replace(/_/g, " ")}
                                  </span>
                                  <span className="font-mono text-[var(--xt-ink)] tabular-nums">
                                    {formatMinorCurrency(p.submittedMinor, inv.currencyCode)}
                                  </span>
                                  <span className="font-mono text-[var(--xt-ink-muted)]">
                                    {p.transferDate}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  {p.verificationNote && (
                                    <span className="max-w-xs truncate text-[var(--xt-ink-muted)]">
                                      “{p.verificationNote}”
                                    </span>
                                  )}
                                  <StatusBadge status={p.status} />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </React.Fragment>
              );
            })}
          </TableBody>
        </Table>
      </DataTableFrame>

      <PaymentReferenceDialog
        invoice={selectedInvoice}
        workspaceId={workspaceId}
        open={Boolean(selectedInvoice)}
        onOpenChange={handleClose}
      />
    </div>
  );
}
