"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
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
  ValidationSummaryBanner,
  toast,
} from "@xectec/ui";
import { getErrorMessage } from "@/lib/api-error";
import { useFormGuidance } from "@/lib/form-guidance";
import { formatMinorCurrency } from "@/lib/money-helpers";
import { portalApi, type InvoiceRecord } from "@/services/domains/portal.api";
import { usePortalAuthStore } from "@/store/portal-auth-store";

const FIELD_ORDER = ["transactionRef", "amountMajor", "transferDate"] as const;
const FIELD_LABELS: Record<string, string> = {
  transactionRef: "Bank / PromptPay / PO Reference",
  amountMajor: "Amount transferred",
  transferDate: "Transfer date",
};

interface PaymentReferenceDialogProps {
  invoice: InvoiceRecord | null;
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PaymentReferenceDialog({
  invoice,
  workspaceId,
  open,
  onOpenChange,
}: PaymentReferenceDialogProps) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const setActiveWorkspaceId = usePortalAuthStore((s) => s.setActiveWorkspaceId);
  const [method, setMethod] = React.useState<
    "bank_transfer" | "promptpay" | "corporate_po"
  >("bank_transfer");
  const [transactionRef, setTransactionRef] = React.useState("");
  const [amountMajor, setAmountMajor] = React.useState("");
  const [transferDate, setTransferDate] = React.useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [payerNote, setPayerNote] = React.useState("");
  const guidance = useFormGuidance(FIELD_ORDER, FIELD_LABELS);

  React.useEffect(() => {
    if (open && invoice) {
      setTransactionRef("");
      setAmountMajor((invoice.balanceMinor / 100).toFixed(2));
      setTransferDate(new Date().toISOString().slice(0, 10));
      setPayerNote("");
      guidance.clearAllErrors();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, invoice?.id]);

  const mutation = useMutation({
    mutationFn: () => {
      if (!invoice) throw new Error("No invoice selected.");
      const parsed = Number.parseFloat(amountMajor);
      return portalApi.submitPaymentReference(
        invoice.invoiceNumber,
        {
          method,
          transactionRef: transactionRef.trim(),
          amountMinor: Math.round(parsed * 100),
          transferDate,
          payerNote: payerNote.trim() || undefined,
        },
        workspaceId
      );
    },
    onSuccess: async () => {
      setActiveWorkspaceId(workspaceId);
      await queryClient.invalidateQueries({ queryKey: ["portal", "console"] });
      await queryClient.refetchQueries({
        queryKey: ["portal", "console"],
        type: "active",
      });
      toast.success(
        `Reference submitted against ${invoice?.invoiceNumber}. Finance will verify shortly.`
      );
      onOpenChange(false);
      if (pathname !== "/console") {
        router.push("/console?tab=billing");
      }
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (transactionRef.trim().length < 4) {
      errs.transactionRef = "Enter at least 4 characters for your payment reference ID.";
    }
    const amt = Number.parseFloat(amountMajor);
    if (Number.isNaN(amt) || amt <= 0) {
      errs.amountMajor = "Enter a valid transfer amount greater than 0.";
    }
    if (!transferDate) {
      errs.transferDate = "Select the transfer date.";
    }
    if (Object.keys(errs).length > 0) {
      guidance.reportErrors(errs);
      return;
    }
    guidance.clearAllErrors();
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {invoice && (
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <DialogHeader>
              <div className="mb-1 flex items-center gap-2">
                <CopyChip value={invoice.invoiceNumber} />
                <span className="font-mono text-xs font-semibold text-[var(--xt-brand-deep)] tabular-nums">
                  Balance: {formatMinorCurrency(invoice.balanceMinor, invoice.currencyCode)}
                </span>
              </div>
              <DialogTitle>Submit Payment Reference</DialogTitle>
              <DialogDescription>
                Enter your Bank Transfer, PromptPay, or Corporate PO reference ID. Finance verifies by invoice number &amp; reference — no file upload required.
              </DialogDescription>
            </DialogHeader>

            <ValidationSummaryBanner
              errors={guidance.summaryList}
              onSelectField={guidance.focusField}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField id="dlg-method" label="Payment method">
                <Select
                  value={method}
                  onValueChange={(v) =>
                    setMethod(v as "bank_transfer" | "promptpay" | "corporate_po")
                  }
                >
                  <SelectTrigger id="dlg-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                    <SelectItem value="promptpay">PromptPay</SelectItem>
                    <SelectItem value="corporate_po">Corporate PO</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>

              <FormField
                id="transactionRef"
                label="Transaction / PO Reference ID"
                required
                error={guidance.errors.transactionRef}
              >
                <Input
                  id="transactionRef"
                  className="font-mono"
                  placeholder="KBANK-2026-884411"
                  value={transactionRef}
                  aria-invalid={Boolean(guidance.errors.transactionRef)}
                  onChange={(e) => {
                    setTransactionRef(e.target.value);
                    guidance.clearFieldError("transactionRef");
                  }}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                id="amountMajor"
                label={`Amount (${invoice.currencyCode})`}
                required
                error={guidance.errors.amountMajor}
              >
                <Input
                  id="amountMajor"
                  type="number"
                  step="0.01"
                  className="font-mono tabular-nums"
                  value={amountMajor}
                  aria-invalid={Boolean(guidance.errors.amountMajor)}
                  onChange={(e) => {
                    setAmountMajor(e.target.value);
                    guidance.clearFieldError("amountMajor");
                  }}
                />
              </FormField>

              <FormField
                id="transferDate"
                label="Transfer date"
                required
                error={guidance.errors.transferDate}
              >
                <Input
                  id="transferDate"
                  type="date"
                  value={transferDate}
                  aria-invalid={Boolean(guidance.errors.transferDate)}
                  onChange={(e) => {
                    setTransferDate(e.target.value);
                    guidance.clearFieldError("transferDate");
                  }}
                />
              </FormField>
            </div>

            <FormField id="dlg-note" label="Payer note" hint="Optional memo">
              <Input
                id="dlg-note"
                placeholder="Sender bank account or PO memo"
                value={payerNote}
                onChange={(e) => setPayerNote(e.target.value)}
              />
            </FormField>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => onOpenChange(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? "Submitting..." : "Submit Reference"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
