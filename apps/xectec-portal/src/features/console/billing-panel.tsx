"use client";

import * as React from "react";
import { Download, Eye, FileText, Info, ReceiptText } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  CopyChip,
  DataTableFrame,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@xectec/ui";
import { formatMinorCurrency, formatShortDate } from "@/lib/money-helpers";
import { portalApi, type InvoiceRecord } from "@/services/domains/portal.api";

interface BillingPanelProps {
  workspaceId: string;
  invoices: InvoiceRecord[];
}

export function BillingPanel({ workspaceId, invoices }: BillingPanelProps) {
  const [previewInvoice, setPreviewInvoice] = React.useState<InvoiceRecord | null>(
    null
  );

  const previewUrl = previewInvoice
    ? portalApi.getInvoiceAttachmentUrl(previewInvoice.id, {
        download: false,
        workspaceId,
      })
    : null;
  const downloadUrl = previewInvoice
    ? portalApi.getInvoiceAttachmentUrl(previewInvoice.id, {
        download: true,
        workspaceId,
      })
    : null;

  return (
    <div className="space-y-5">
      <Alert variant="info">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <AlertTitle>Read-Only Invoice Records</AlertTitle>
          <AlertDescription>
            Invoices are issued and confirmed directly by our billing team via email. You can view and download your attached invoices and track payment status here.
          </AlertDescription>
        </div>
      </Alert>

      <DataTableFrame
        isEmpty={invoices.length === 0}
        emptyTitle="No invoices recorded yet"
        emptyDescription="Your workspace starts on a free trial. Once our billing team issues and logs your invoice, it will appear here for viewing and download."
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Invoice #</TableHead>
              <TableHead>Plan &amp; Seats</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Paid</TableHead>
              <TableHead>Due Date</TableHead>
              <TableHead className="text-right">Invoice Document</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((inv) => {
              const dlHref = portalApi.getInvoiceAttachmentUrl(inv.id, {
                download: true,
                workspaceId,
              });
              return (
                <React.Fragment key={inv.id}>
                  <TableRow>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <CopyChip value={inv.invoiceNumber} />
                        {inv.invoiceDate && (
                          <span className="font-mono text-[11px] text-[var(--xt-ink-muted)]">
                            Issued {inv.invoiceDate}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-semibold capitalize text-[var(--xt-ink)]">
                        {inv.planCode} ({inv.billingCycle})
                      </div>
                      <div className="font-mono text-xs text-[var(--xt-ink-muted)] tabular-nums">
                        {inv.seatCount} seats · {inv.taxName}{" "}
                        {(inv.taxRateBps / 100).toFixed(0)}%
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={inv.status} />
                    </TableCell>
                    <TableCell className="font-mono font-semibold tabular-nums text-[var(--xt-ink)]">
                      {formatMinorCurrency(inv.totalMinor, inv.currencyCode)}
                    </TableCell>
                    <TableCell className="font-mono tabular-nums text-[var(--xt-ink-secondary)]">
                      {formatMinorCurrency(inv.amountPaidMinor, inv.currencyCode)}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-[var(--xt-ink-secondary)]">
                      {formatShortDate(inv.dueAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      {inv.hasAttachment ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setPreviewInvoice(inv)}
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            View
                          </Button>
                          <Button asChild size="sm" variant="ghost">
                            <a href={dlHref} download={inv.attachmentName || undefined}>
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              Download
                            </a>
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-[var(--xt-ink-muted)]">
                          {inv.paidAt ? `Paid ${formatShortDate(inv.paidAt)}` : "No file attached"}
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
                            Payment Status History ({inv.payments.length})
                          </div>
                          <div className="divide-y divide-[var(--xt-border)] rounded-md border border-[var(--xt-border)] bg-white">
                            {inv.payments.map((p) => (
                              <div
                                key={p.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="capitalize font-medium text-[var(--xt-ink)]">
                                    {p.method.replace(/_/g, " ")}
                                  </span>
                                  {p.transactionRef && (
                                    <CopyChip value={p.transactionRef} />
                                  )}
                                  <span className="font-mono text-[var(--xt-ink)] tabular-nums">
                                    {formatMinorCurrency(
                                      p.receivedMinor > 0
                                        ? p.receivedMinor
                                        : p.submittedMinor,
                                      inv.currencyCode
                                    )}
                                  </span>
                                  {p.transferDate && (
                                    <span className="font-mono text-[var(--xt-ink-muted)]">
                                      {p.transferDate}
                                    </span>
                                  )}
                                </div>
                                <StatusBadge status={p.status} />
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

      {/* Inline Invoice Image / PDF Preview Dialog */}
      <Dialog
        open={Boolean(previewInvoice)}
        onOpenChange={(open) => {
          if (!open) setPreviewInvoice(null);
        }}
      >
        <DialogContent className="max-w-3xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--xt-brand)]" />
              Invoice {previewInvoice?.invoiceNumber}
            </DialogTitle>
            <DialogDescription>
              {previewInvoice?.attachmentName} ·{" "}
              {previewInvoice &&
                formatMinorCurrency(
                  previewInvoice.totalMinor,
                  previewInvoice.currencyCode
                )}
            </DialogDescription>
          </DialogHeader>

          {previewInvoice && previewUrl && (
            <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-xl border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2">
              {previewInvoice.attachmentMime === "application/pdf" ? (
                <iframe
                  src={previewUrl}
                  title={`Invoice ${previewInvoice.invoiceNumber}`}
                  className="h-[65vh] w-full rounded-lg border-0 bg-white"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewUrl}
                  alt={`Invoice ${previewInvoice.invoiceNumber}`}
                  className="max-h-[65vh] w-auto rounded-lg object-contain"
                />
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="secondary" onClick={() => setPreviewInvoice(null)}>
              Close
            </Button>
            {downloadUrl && (
              <Button asChild>
                <a
                  href={downloadUrl}
                  download={previewInvoice?.attachmentName || undefined}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download Invoice
                </a>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
