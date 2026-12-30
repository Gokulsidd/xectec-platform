"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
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
  Textarea,
  toast,
} from "@xectec/ui";
import { getErrorMessage } from "@/lib/api-error";
import type { CurrencyCode } from "@/lib/catalog-types";
import { formatMinorCurrency } from "@/lib/money-helpers";
import { portalQueryKeys } from "@/lib/query-keys";
import {
  portalApi,
  type InvoiceRecord,
  type SubscriptionSummary,
} from "@/services/domains/portal.api";

interface UpgradePlanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  currentSub: SubscriptionSummary;
  onInvoiceCreated: (invoice: InvoiceRecord) => void;
}

const MIN_SEATS_MAP: Record<"bronze" | "silver" | "gold", number> = {
  bronze: 10,
  silver: 7,
  gold: 5,
};

export function UpgradePlanDialog({
  open,
  onOpenChange,
  workspaceId,
  currentSub,
  onInvoiceCreated,
}: UpgradePlanDialogProps) {
  const queryClient = useQueryClient();
  const [targetPlan, setTargetPlan] = React.useState<"bronze" | "silver" | "gold">(
    currentSub.planCode === "free" ? "bronze" : "silver"
  );
  const [cycle, setCycle] = React.useState<"monthly" | "yearly">(currentSub.billingCycle);
  const [seats, setSeats] = React.useState<number>(
    Math.max(currentSub.seatCount, MIN_SEATS_MAP[targetPlan])
  );
  const [notes, setNotes] = React.useState("");

  const currency: CurrencyCode = currentSub.currencyCode;

  const quoteQuery = useQuery({
    queryKey: portalQueryKeys.quotePreview(targetPlan, cycle, seats, currency),
    queryFn: () =>
      portalApi.getQuotePreview({
        plan: targetPlan,
        cycle,
        seats,
        currency,
      }),
    enabled: open && seats >= MIN_SEATS_MAP[targetPlan],
    retry: false,
  });

  const mutation = useMutation({
    mutationFn: () =>
      portalApi.requestUpgrade(
        {
          targetPlanCode: targetPlan,
          billingCycle: cycle,
          seatCount: seats,
          currencyCode: currency,
          notes: notes.trim() || undefined,
        },
        workspaceId
      ),
    onSuccess: (inv) => {
      void queryClient.invalidateQueries({ queryKey: ["portal", "console"] });
      toast.success(`Upgrade invoice ${inv.invoiceNumber} issued!`);
      onOpenChange(false);
      onInvoiceCreated(inv);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const handlePlanChange = (next: "bronze" | "silver" | "gold") => {
    setTargetPlan(next);
    setSeats((prev) => Math.max(prev, MIN_SEATS_MAP[next]));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (seats < MIN_SEATS_MAP[targetPlan]) {
              toast.error(
                `${targetPlan.toUpperCase()} requires a minimum of ${MIN_SEATS_MAP[targetPlan]} seats.`
              );
              return;
            }
            mutation.mutate();
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>Upgrade Plan or Expand Seats</DialogTitle>
            <DialogDescription>
              Generates an itemized tax invoice. Your workspace unlocks the new tier and seat quota automatically once Finance verifies your payment reference.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField id="upg-plan" label="Target plan">
              <Select
                value={targetPlan}
                onValueChange={(v) => handlePlanChange(v as "bronze" | "silver" | "gold")}
              >
                <SelectTrigger id="upg-plan">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bronze">Bronze (300 GB · OCR &amp; Doc Chat)</SelectItem>
                  <SelectItem value="silver">Silver (1 TB · AI Classification)</SelectItem>
                  <SelectItem value="gold">Gold (5 TB · LMS &amp; Public Chat)</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <FormField id="upg-cycle" label="Billing cycle">
              <Select
                value={cycle}
                onValueChange={(v) => setCycle(v as "monthly" | "yearly")}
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
          </div>

          <FormField
            id="upg-seats"
            label="Total licensed seats"
            hint={`Minimum ${MIN_SEATS_MAP[targetPlan]} seats for ${targetPlan}`}
          >
            <Input
              id="upg-seats"
              type="number"
              min={MIN_SEATS_MAP[targetPlan]}
              max={10000}
              className="font-mono tabular-nums"
              value={seats}
              onChange={(e) => setSeats(Number.parseInt(e.target.value, 10) || 1)}
            />
          </FormField>

          {quoteQuery.data && (
            <div className="xt-surface-muted space-y-1.5 p-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--xt-ink-secondary)]">Subtotal</span>
                <span className="font-mono tabular-nums text-[var(--xt-ink)]">
                  {formatMinorCurrency(quoteQuery.data.subtotalMinor, currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--xt-ink-secondary)]">
                  {quoteQuery.data.taxName} ({(quoteQuery.data.taxRateBps / 100).toFixed(0)}%)
                </span>
                <span className="font-mono tabular-nums text-[var(--xt-ink-secondary)]">
                  {formatMinorCurrency(quoteQuery.data.taxMinor, currency)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[var(--xt-border)] pt-2 text-sm font-bold text-[var(--xt-brand-deep)]">
                <span>Upgrade Invoice Total</span>
                <span className="font-mono tabular-nums">
                  {formatMinorCurrency(quoteQuery.data.totalMinor, currency)}
                </span>
              </div>
            </div>
          )}

          <FormField id="upg-notes" label="Notes" hint="Optional PO or billing instructions">
            <Textarea
              id="upg-notes"
              placeholder="Optional note for Finance / Onboarding..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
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
              {mutation.isPending ? "Generating invoice..." : "Generate Upgrade Invoice"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
