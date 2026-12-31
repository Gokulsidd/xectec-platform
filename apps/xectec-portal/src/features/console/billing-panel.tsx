"use client";

import * as React from "react";
import { Download, Eye, FileText, Info, ReceiptText } from "lucide-react";
import {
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
    <div className="space-y-3">
      {/* Subtle Matte Notice Bar */}
      <div className="flex items-center gap-2 rounded-md border border-[#cfd8e3] border-l-2 border-l-[#0f6cbd] bg-white px-3 py-2 text-[12px] text-[#475569]">
        <Info className="h-3.5 w-3.5 shrink-0 text-[#0f6cbd]" aria-hidden="true" />
        <span>
          Read-only invoice records issued by billing. View or download attached files below.
        </span>
      </div>

      <DataTableFrame
        className="border-[#cfd8e3] shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        isEmpty={invoices.length === 0}
        emptyTitle="No invoices yet"
        emptyDescription="Issued invoices will appear here for viewing and download."
      >
        {/* Mobile Stacked List (< md) — zero horizontal overflow */}
        <div className="divide-y divide-[#e2e8f0] md:hidden">
          {invoices.map((inv) => {
            const dlHref = portalApi.getInvoiceAttachmentUrl(inv.id, {
              download: true,
              workspaceId,
            });
            return (
              <div key={inv.id} className="space-y-2.5 bg-white p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <CopyChip value={inv.invoiceNumber} />
                    <div className="text-[12px] font-medium capitalize text-[#0f172a]">
                      {inv.planCode} ({inv.billingCycle}) · {inv.seatCount} seats
                    </div>
                  </div>
                  <StatusBadge status={inv.status} className="shrink-0" />
                </div>

                <dl className="grid grid-cols-3 gap-2 rounded-md border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2 text-[11px]">
                  <div>
                    <dt className="text-[#64748b]">Total</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-[#0f172a] tabular-nums">
                      {formatMinorCurrency(inv.totalMinor, inv.currencyCode)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748b]">Paid</dt>
                    <dd className="mt-0.5 font-mono text-[#334155] tabular-nums">
                      {formatMinorCurrency(inv.amountPaidMinor, inv.currencyCode)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748b]">Due</dt>
                    <dd className="mt-0.5 font-mono text-[#334155] tabular-nums">
                      {formatShortDate(inv.dueAt)}
                    </dd>
                  </div>
                </dl>

                {inv.hasAttachment ? (
                  <div className="flex gap-2">
                    <Button
                      size="xs"
                      variant="secondary"
                      className="flex-1"
                      onClick={() => setPreviewInvoice(inv)}
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      View
                    </Button>
                    <Button asChild size="xs" variant="secondary" className="flex-1">
                      <a href={dlHref} download={inv.attachmentName || undefined}>
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Download
                      </a>
                    </Button>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#64748b]">
                    {inv.paidAt
                      ? `Paid ${formatShortDate(inv.paidAt)}`
                      : "No file attached"}
                  </p>
                )}

                {inv.payments.length > 0 && (
                  <div className="space-y-1 border-t border-[#eef2f6] pt-2">
                    <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[#64748b]">
                      <ReceiptText className="h-3 w-3 text-[#0f6cbd]" />
                      Payments ({inv.payments.length})
                    </div>
                    {inv.payments.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded border border-[#e2e8f0] bg-[#f4f6f9] px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="truncate font-mono text-[#0f172a] tabular-nums">
                          {formatMinorCurrency(
                            p.receivedMinor > 0 ? p.receivedMinor : p.submittedMinor,
                            inv.currencyCode
                          )}{" "}
                          · <span className="capitalize">{p.method.replace(/_/g, " ")}</span>
                        </span>
                        <StatusBadge status={p.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Desktop Dense Table (md+) */}
        <div className="hidden md:block">
          <Table className="text-[12.5px]">
            <TableHeader>
              <TableRow className="bg-[#f8fafc] hover:bg-[#f8fafc]">
                <TableHead className="h-9 px-3.5">Invoice</TableHead>
                <TableHead className="h-9 px-3.5">Plan</TableHead>
                <TableHead className="h-9 px-3.5">Status</TableHead>
                <TableHead className="h-9 px-3.5 text-right">Total</TableHead>
                <TableHead className="h-9 px-3.5 text-right">Paid</TableHead>
                <TableHead className="h-9 px-3.5">Due</TableHead>
                <TableHead className="h-9 px-3.5 text-right">Document</TableHead>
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
                    <TableRow className="hover:bg-[#f8fafc]">
                      <TableCell className="px-3.5 py-2.5">
                        <div className="flex flex-col items-start gap-0.5">
                          <CopyChip value={inv.invoiceNumber} />
                          {inv.invoiceDate && (
                            <span className="font-mono text-[10.5px] text-[#64748b]">
                              {inv.invoiceDate}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="px-3.5 py-2.5">
                        <div className="font-semibold capitalize text-[#0f172a]">
                          {inv.planCode}{" "}
                          <span className="font-normal text-[#64748b]">
                            ({inv.billingCycle})
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-[#64748b] tabular-nums">
                          {inv.seatCount} seats · {inv.taxName}{" "}
                          {(inv.taxRateBps / 100).toFixed(0)}%
                        </div>
                      </TableCell>
                      <TableCell className="px-3.5 py-2.5">
                        <StatusBadge status={inv.status} />
                      </TableCell>
                      <TableCell className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0f172a]">
                        {formatMinorCurrency(inv.totalMinor, inv.currencyCode)}
                      </TableCell>
                      <TableCell className="px-3.5 py-2.5 text-right font-mono tabular-nums text-[#475569]">
                        {formatMinorCurrency(inv.amountPaidMinor, inv.currencyCode)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11.5px] tabular-nums text-[#475569]">
                        {formatShortDate(inv.dueAt)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-3.5 py-2.5 text-right">
                        {inv.hasAttachment ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              size="xs"
                              variant="secondary"
                              onClick={() => setPreviewInvoice(inv)}
                            >
                              <Eye className="h-3 w-3" aria-hidden="true" />
                              View
                            </Button>
                            <Button
                              asChild
                              size="xs"
                              variant="ghost"
                              aria-label={`Download ${inv.invoiceNumber}`}
                            >
                              <a href={dlHref} download={inv.attachmentName || undefined}>
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              </a>
                            </Button>
                          </div>
                        ) : (
                          <span className="text-[11.5px] text-[#64748b]">
                            {inv.paidAt ? `Paid ${formatShortDate(inv.paidAt)}` : "—"}
                          </span>
                        )}
                      </TableCell>
                    </TableRow>

                    {inv.payments.length > 0 && (
                      <TableRow className="bg-[#f4f6f9] hover:bg-[#f4f6f9]">
                        <TableCell colSpan={7} className="px-3.5 py-2 pl-7">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[#64748b]">
                              <ReceiptText className="h-3 w-3 text-[#0f6cbd]" />
                              Payment History ({inv.payments.length})
                            </div>
                            <div className="divide-y divide-[#e2e8f0] rounded border border-[#e2e8f0] bg-white">
                              {inv.payments.map((p) => (
                                <div
                                  key={p.id}
                                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11.5px]"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="capitalize font-medium text-[#0f172a]">
                                      {p.method.replace(/_/g, " ")}
                                    </span>
                                    {p.transactionRef && (
                                      <CopyChip value={p.transactionRef} />
                                    )}
                                    <span className="font-mono text-[#0f172a] tabular-nums">
                                      {formatMinorCurrency(
                                        p.receivedMinor > 0
                                          ? p.receivedMinor
                                          : p.submittedMinor,
                                        inv.currencyCode
                                      )}
                                    </span>
                                    {p.transferDate && (
                                      <span className="font-mono text-[#64748b]">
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
        </div>
      </DataTableFrame>

      {/* Inline Invoice Image / PDF Preview Dialog */}
      <Dialog
        open={Boolean(previewInvoice)}
        onOpenChange={(open) => {
          if (!open) setPreviewInvoice(null);
        }}
      >
        <DialogContent className="max-w-3xl overflow-hidden rounded-lg p-0">
          <DialogHeader className="border-b border-[#e2e8f0] px-5 py-3.5">
            <DialogTitle className="flex items-center gap-2 text-[15px]">
              <FileText className="h-4 w-4 text-[#0f6cbd]" />
              Invoice {previewInvoice?.invoiceNumber}
            </DialogTitle>
            <DialogDescription className="text-[12px]">
              {previewInvoice?.attachmentName} ·{" "}
              {previewInvoice &&
                formatMinorCurrency(
                  previewInvoice.totalMinor,
                  previewInvoice.currencyCode
                )}
            </DialogDescription>
          </DialogHeader>

          {previewInvoice && previewUrl && (
            <div className="flex max-h-[68vh] items-center justify-center overflow-auto bg-[#e9eef4] p-3">
              {previewInvoice.attachmentMime === "application/pdf" ? (
                <iframe
                  src={previewUrl}
                  title={`Invoice ${previewInvoice.invoiceNumber}`}
                  className="h-[62vh] w-full rounded border border-[#cfd8e3] bg-white"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={previewUrl}
                  alt={`Invoice ${previewInvoice.invoiceNumber}`}
                  className="max-h-[62vh] w-auto rounded border border-[#cfd8e3] bg-white object-contain"
                />
              )}
            </div>
          )}

          <DialogFooter className="border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3">
            <Button size="sm" variant="secondary" onClick={() => setPreviewInvoice(null)}>
              Close
            </Button>
            {downloadUrl && (
              <Button asChild size="sm">
                <a
                  href={downloadUrl}
                  download={previewInvoice?.attachmentName || undefined}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download
                </a>
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
