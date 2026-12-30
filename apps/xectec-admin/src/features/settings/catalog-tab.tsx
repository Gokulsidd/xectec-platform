"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Layers, Pencil, RefreshCw } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DataTableFrame,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  ValidationSummaryBanner,
  toast,
} from "@xectec/ui";
import { isSuperAdmin } from "@/config/route-manifest";
import { getAdminErrorMessage } from "@/lib/admin-error";
import { formatBytes, formatMinor } from "@/lib/format";
import { adminQueryKeys } from "@/lib/query-keys";
import {
  adminApi,
  type AdminPlanSummary,
  type TaxRule,
} from "@/services/domains/admin.api";
import { useAdminAuthStore } from "@/store/admin-auth-store";

interface PriceDraft {
  THB: { monthly: string; yearly: string };
  INR: { monthly: string; yearly: string };
  USD: { monthly: string; yearly: string };
}

function buildPriceDraft(plan: AdminPlanSummary): PriceDraft {
  const get = (cc: "THB" | "INR" | "USD") => {
    const found = plan.currentVersion.prices.find((p) => p.currencyCode === cc);
    return {
      monthly: found ? String(found.monthlyMinor / 100) : "0",
      yearly: found ? String(found.yearlyMinor / 100) : "0",
    };
  };
  return { THB: get("THB"), INR: get("INR"), USD: get("USD") };
}

export function CatalogTab() {
  const queryClient = useQueryClient();
  const admin = useAdminAuthStore((s) => s.admin);
  const superAdmin = isSuperAdmin(admin?.role);

  const [selectedPlan, setSelectedPlan] = React.useState<AdminPlanSummary | null>(null);
  const [planName, setPlanName] = React.useState("");
  const [tagline, setTagline] = React.useState("");
  const [minUsers, setMinUsers] = React.useState("1");
  const [maxUsers, setMaxUsers] = React.useState("");
  const [storageGb, setStorageGb] = React.useState("100");
  const [trialDays, setTrialDays] = React.useState("0");
  const [prices, setPrices] = React.useState<PriceDraft>({
    THB: { monthly: "0", yearly: "0" },
    INR: { monthly: "0", yearly: "0" },
    USD: { monthly: "0", yearly: "0" },
  });
  const [publishReason, setPublishReason] = React.useState("");
  const [planErrors, setPlanErrors] = React.useState<Record<string, string>>({});

  // Tax rule editor state
  const [editTax, setEditTax] = React.useState<TaxRule | null>(null);
  const [taxName, setTaxName] = React.useState("");
  const [taxPct, setTaxPct] = React.useState("7");
  const [taxReason, setTaxReason] = React.useState("");
  const [taxErrors, setTaxErrors] = React.useState<Record<string, string>>({});

  const plansQuery = useQuery({
    queryKey: adminQueryKeys.catalogPlans,
    queryFn: () => adminApi.listCatalogPlans(),
  });

  const taxQuery = useQuery({
    queryKey: adminQueryKeys.taxRules,
    queryFn: () => adminApi.listTaxRules(),
  });

  const publishMutation = useMutation({
    mutationFn: () => {
      if (!selectedPlan) throw new Error("No plan selected");
      const v = selectedPlan.currentVersion;
      const parsedMin = Number(minUsers);
      const parsedMax = maxUsers.trim() ? Number(maxUsers) : null;
      const parsedGb = Number(storageGb);
      const storageLabel =
        parsedGb >= 1024
          ? `${Number((parsedGb / 1024).toFixed(2))} TB`
          : `${parsedGb} GB`;
      const seatLabel =
        parsedMax && parsedMax > parsedMin
          ? `${parsedMin}–${parsedMax} users`
          : parsedMax === parsedMin
            ? `Up to ${parsedMax} user${parsedMax === 1 ? "" : "s"}`
            : `${parsedMin}+ users`;

      return adminApi.publishPlanVersion(selectedPlan.code, {
        name: planName.trim(),
        badge: v.badge ?? null,
        tagline: tagline.trim(),
        priceMode: v.priceMode,
        minUsers: parsedMin,
        maxUsers: parsedMax,
        seatLabel,
        storageLabel,
        storageQuotaBytes: Math.round(parsedGb * 1024 ** 3),
        termNote:
          v.minTermMonths > 0
            ? `${v.minTermMonths}-month minimum commitment`
            : Number(trialDays) > 0
              ? `${trialDays}-day free trial`
              : "Free forever",
        minTermMonths: v.minTermMonths,
        trialDays: Number(trialDays),
        popular: v.popular,
        ctaLabel: selectedPlan.code === "gold" ? "Contact Sales" : "Get Started",
        ctaAction: selectedPlan.code === "gold" ? "sales" : "signup",
        features: v.features,
        prices: (["THB", "INR", "USD"] as const).map((cc) => ({
          currencyCode: cc,
          monthlyMinor: Math.round(Number(prices[cc].monthly) * 100),
          yearlyMinor: Math.round(Number(prices[cc].yearly) * 100),
        })),
        reason: publishReason.trim(),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.catalogPlans });
      toast.success(
        `Published new immutable version for ${selectedPlan?.currentVersion.name}. Active subscriptions keep their locked version until renewal.`
      );
      setSelectedPlan(null);
      setPublishReason("");
      setPlanErrors({});
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  const taxMutation = useMutation({
    mutationFn: () => {
      if (!editTax) throw new Error("No tax rule selected");
      return adminApi.upsertTaxRule(editTax.countryCode, {
        currencyCode: editTax.currencyCode,
        taxName: taxName.trim(),
        rateBps: Math.round(Number(taxPct) * 100),
        isActive: true,
        reason: taxReason.trim(),
      });
    },
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: adminQueryKeys.taxRules });
      toast.success(
        `Updated ${updated.countryCode} tax rule (${updated.taxName} ${(updated.rateBps / 100).toFixed(2)}%).`
      );
      setEditTax(null);
      setTaxReason("");
      setTaxErrors({});
    },
    onError: (err) => toast.error(getAdminErrorMessage(err)),
  });

  function openPublishDialog(plan: AdminPlanSummary) {
    const v = plan.currentVersion;
    setSelectedPlan(plan);
    setPlanName(v.name);
    setTagline(v.tagline);
    setMinUsers(String(v.minUsers));
    setMaxUsers(v.maxUsers ? String(v.maxUsers) : "");
    setStorageGb(String(Math.max(1, Math.round(v.storageQuotaBytes / 1024 ** 3))));
    setTrialDays(String(v.trialDays));
    setPrices(buildPriceDraft(plan));
    setPublishReason("");
    setPlanErrors({});
  }

  function focusField(fieldId: string) {
    const el = document.getElementById(fieldId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus();
    }
  }

  function handlePublishSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (planName.trim().length < 2) errs["plan-name"] = "Plan name must be at least 2 characters.";
    if (tagline.trim().length < 4) errs["plan-tagline"] = "Tagline must be at least 4 characters.";
    if (!Number.isInteger(Number(minUsers)) || Number(minUsers) < 1) {
      errs["plan-min"] = "Min seats must be at least 1.";
    }
    if (maxUsers.trim() && Number(maxUsers) < Number(minUsers)) {
      errs["plan-max"] = "Max seats must be greater than or equal to min seats.";
    }
    if (Number(storageGb) < 1) errs["plan-gb"] = "Storage quota must be at least 1 GB.";
    for (const cc of ["THB", "INR", "USD"] as const) {
      if (Number(prices[cc].monthly) < 0 || Number(prices[cc].yearly) < 0) {
        errs["price-THB-mo"] = `${cc} prices cannot be negative.`;
      }
    }
    if (publishReason.trim().length < 4) {
      errs["plan-reason"] = "Provide an audit reason for publishing a new plan version.";
    }
    setPlanErrors(errs);
    const firstKey = Object.keys(errs)[0];
    if (firstKey) {
      focusField(firstKey);
      return;
    }
    publishMutation.mutate();
  }

  function openTaxDialog(rule: TaxRule) {
    setEditTax(rule);
    setTaxName(rule.taxName);
    setTaxPct(String(rule.rateBps / 100));
    setTaxReason("");
    setTaxErrors({});
  }

  function handleTaxSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (taxName.trim().length < 2) errs["tax-name"] = "Tax name is required (e.g. VAT, GST).";
    const pct = Number(taxPct);
    if (Number.isNaN(pct) || pct < 0 || pct > 50) {
      errs["tax-pct"] = "Rate must be between 0% and 50%.";
    }
    if (taxReason.trim().length < 4) errs["tax-reason"] = "Provide an audit reason (min 4 chars).";
    setTaxErrors(errs);
    const firstKey = Object.keys(errs)[0];
    if (firstKey) {
      focusField(firstKey);
      return;
    }
    taxMutation.mutate();
  }

  const plans = plansQuery.data ?? [];
  const taxes = taxQuery.data ?? [];

  return (
    <div className="space-y-6">
      {/* Database-Versioned Plans */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-sm font-bold text-[var(--xt-ink)]">
              Database-Versioned Plan Catalog
            </h2>
            <p className="text-xs text-[var(--xt-ink-secondary)]">
              Published directly to the public <code>/pricing</code> page and quote engine.
              Updating a plan publishes an immutable <code>v+1</code> snapshot so existing contracts stay unaffected.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void plansQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
        </div>

        {plansQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-52 w-full" />
            ))}
          </div>
        ) : plansQuery.isError ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-10 text-center">
              <AlertCircle className="h-7 w-7 text-[var(--xt-danger)]" aria-hidden="true" />
              <p className="mt-2 text-xs text-[var(--xt-ink-secondary)]">
                {getAdminErrorMessage(plansQuery.error)}
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                onClick={() => void plansQuery.refetch()}
              >
                Retry
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {plans.map((plan) => {
              const v = plan.currentVersion;
              const enabledFeatures = Object.entries(v.features).filter(([, on]) => on).length;
              return (
                <Card key={plan.id} accentStrip={v.popular}>
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <CardTitle className="text-base">{v.name}</CardTitle>
                          <Badge variant="brand">v{v.versionNumber}</Badge>
                          {v.popular && <Badge variant="info">Popular</Badge>}
                        </div>
                        <CardDescription className="mt-1 text-xs">
                          {v.tagline}
                        </CardDescription>
                      </div>
                      {superAdmin && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openPublishDialog(plan)}
                        >
                          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                          Publish v{v.versionNumber + 1}
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid grid-cols-3 gap-2 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2.5 text-xs">
                      <div>
                        <p className="xt-label-micro">Seats</p>
                        <p className="mt-0.5 font-semibold text-[var(--xt-ink)] tabular-nums">
                          {v.minUsers}
                          {v.maxUsers ? `–${v.maxUsers}` : "+"}
                        </p>
                      </div>
                      <div>
                        <p className="xt-label-micro">Storage</p>
                        <p className="mt-0.5 font-semibold text-[var(--xt-ink)] tabular-nums">
                          {formatBytes(v.storageQuotaBytes)}
                        </p>
                      </div>
                      <div>
                        <p className="xt-label-micro">Trial / Features</p>
                        <p className="mt-0.5 font-semibold text-[var(--xt-ink)] tabular-nums">
                          {v.trialDays > 0 ? `${v.trialDays}d trial` : "No trial"} • {enabledFeatures} flags
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {v.prices.map((p) => (
                        <div
                          key={p.currencyCode}
                          className="rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] px-2.5 py-2"
                        >
                          <p className="font-mono text-[10.5px] font-bold text-[var(--xt-ink-muted)]">
                            {p.currencyCode}
                          </p>
                          <p className="mt-0.5 font-semibold text-[var(--xt-ink)] tabular-nums">
                            {formatMinor(p.monthlyMinor, p.currencyCode)}
                            <span className="text-[10.5px] font-normal text-[var(--xt-ink-muted)]">
                              /mo
                            </span>
                          </p>
                          <p className="text-[11px] text-[var(--xt-ink-secondary)] tabular-nums">
                            {formatMinor(p.yearlyMinor, p.currencyCode)}/yr
                          </p>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Regional Tax Rules */}
      <div className="space-y-3">
        <div>
          <h2 className="font-heading text-sm font-bold text-[var(--xt-ink)]">
            Regional Tax Rules
          </h2>
          <p className="text-xs text-[var(--xt-ink-secondary)]">
            Automatically applied in live quote previews and generated invoice totals.
          </p>
        </div>

        <DataTableFrame
          isLoading={taxQuery.isLoading}
          error={taxQuery.isError ? getAdminErrorMessage(taxQuery.error) : null}
          onRetry={() => void taxQuery.refetch()}
          isEmpty={taxes.length === 0}
          emptyTitle="No tax rules configured"
          skeletonColumns={5}
          skeletonRows={3}
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Country</TableHead>
                <TableHead>Currency</TableHead>
                <TableHead>Tax Label</TableHead>
                <TableHead>Rate</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {taxes.map((rule) => (
                <TableRow key={rule.countryCode}>
                  <TableCell className="font-mono text-xs font-semibold">
                    {rule.countryCode}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{rule.currencyCode}</TableCell>
                  <TableCell className="text-xs font-medium">{rule.taxName}</TableCell>
                  <TableCell className="font-mono text-xs tabular-nums">
                    {(rule.rateBps / 100).toFixed(2)}% ({rule.rateBps} bps)
                  </TableCell>
                  <TableCell className="text-right">
                    {superAdmin ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openTaxDialog(rule)}
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        Edit
                      </Button>
                    ) : (
                      <span className="text-[11px] text-[var(--xt-ink-muted)]">
                        Super Admin only
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DataTableFrame>
      </div>

      {/* Publish New Plan Version Dialog */}
      <Dialog
        open={Boolean(selectedPlan)}
        onOpenChange={(open) => !open && setSelectedPlan(null)}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Publish {selectedPlan?.currentVersion.name} v
              {(selectedPlan?.currentVersion.versionNumber ?? 0) + 1}
            </DialogTitle>
            <DialogDescription>
              Creates an immutable new catalog version immediately reflected on the customer pricing page. Existing active tenants keep their signed plan version.
            </DialogDescription>
          </DialogHeader>
          <form noValidate onSubmit={handlePublishSubmit} className="space-y-4">
            <ValidationSummaryBanner
              errors={Object.entries(planErrors).map(([field, message]) => ({
                field,
                label: field.replace(/^plan-/, "").replace(/-/g, " "),
                message,
              }))}
              onSelectField={focusField}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Plan Name" id="plan-name" required error={planErrors["plan-name"]}>
                <Input
                  id="plan-name"
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  aria-invalid={Boolean(planErrors["plan-name"])}
                />
              </FormField>
              <FormField label="Trial Days" id="plan-trial">
                <Input
                  id="plan-trial"
                  type="number"
                  min={0}
                  max={90}
                  value={trialDays}
                  onChange={(e) => setTrialDays(e.target.value)}
                />
              </FormField>
            </div>
            <FormField label="Tagline" id="plan-tagline" required error={planErrors["plan-tagline"]}>
              <Input
                id="plan-tagline"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                aria-invalid={Boolean(planErrors["plan-tagline"])}
              />
            </FormField>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FormField label="Min Seats" id="plan-min" required error={planErrors["plan-min"]}>
                <Input
                  id="plan-min"
                  type="number"
                  min={1}
                  value={minUsers}
                  onChange={(e) => setMinUsers(e.target.value)}
                  aria-invalid={Boolean(planErrors["plan-min"])}
                />
              </FormField>
              <FormField label="Max Seats (blank = unlimited)" id="plan-max" error={planErrors["plan-max"]}>
                <Input
                  id="plan-max"
                  type="number"
                  min={1}
                  value={maxUsers}
                  onChange={(e) => setMaxUsers(e.target.value)}
                  placeholder="Unlimited"
                  aria-invalid={Boolean(planErrors["plan-max"])}
                />
              </FormField>
              <FormField label="Storage Quota (GB)" id="plan-gb" required error={planErrors["plan-gb"]}>
                <Input
                  id="plan-gb"
                  type="number"
                  min={1}
                  value={storageGb}
                  onChange={(e) => setStorageGb(e.target.value)}
                  aria-invalid={Boolean(planErrors["plan-gb"])}
                />
              </FormField>
            </div>

            <div className="space-y-2">
              <p className="xt-label-micro">Multi-Currency Prices (Major Units)</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(["THB", "INR", "USD"] as const).map((cc) => (
                  <div
                    key={cc}
                    className="space-y-2 rounded-[var(--xt-radius-sm)] border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-2.5"
                  >
                    <p className="font-mono text-xs font-bold text-[var(--xt-ink)]">{cc}</p>
                    <FormField label="Monthly" id={`price-${cc}-mo`}>
                      <Input
                        id={`price-${cc}-mo`}
                        type="number"
                        min={0}
                        step="0.01"
                        value={prices[cc].monthly}
                        onChange={(e) =>
                          setPrices((prev) => ({
                            ...prev,
                            [cc]: { ...prev[cc], monthly: e.target.value },
                          }))
                        }
                      />
                    </FormField>
                    <FormField label="Yearly (per mo)" id={`price-${cc}-yr`}>
                      <Input
                        id={`price-${cc}-yr`}
                        type="number"
                        min={0}
                        step="0.01"
                        value={prices[cc].yearly}
                        onChange={(e) =>
                          setPrices((prev) => ({
                            ...prev,
                            [cc]: { ...prev[cc], yearly: e.target.value },
                          }))
                        }
                      />
                    </FormField>
                  </div>
                ))}
              </div>
              {planErrors["price-THB-mo"] && (
                <p className="text-xs font-medium text-[var(--xt-danger)]">
                  {planErrors["price-THB-mo"]}
                </p>
              )}
            </div>

            <FormField label="Audit Reason" id="plan-reason" required error={planErrors["plan-reason"]}>
              <Textarea
                id="plan-reason"
                rows={2}
                value={publishReason}
                onChange={(e) => setPublishReason(e.target.value)}
                placeholder="e.g. Q3 annual pricing update for Thailand region"
                aria-invalid={Boolean(planErrors["plan-reason"])}
              />
            </FormField>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setSelectedPlan(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={publishMutation.isPending}>
                {publishMutation.isPending ? "Publishing..." : "Publish New Version"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Tax Rule Dialog */}
      <Dialog open={Boolean(editTax)} onOpenChange={(open) => !open && setEditTax(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Update Tax Rule ({editTax?.countryCode})</DialogTitle>
            <DialogDescription>
              Updates tax rate for new quotes and invoices in {editTax?.countryCode} ({editTax?.currencyCode}).
            </DialogDescription>
          </DialogHeader>
          <form noValidate onSubmit={handleTaxSubmit} className="space-y-4">
            <ValidationSummaryBanner
              errors={Object.entries(taxErrors).map(([field, message]) => ({
                field,
                label: field.replace(/^tax-/, "").replace(/-/g, " "),
                message,
              }))}
              onSelectField={focusField}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Tax Label" id="tax-name" required error={taxErrors["tax-name"]}>
                <Input
                  id="tax-name"
                  value={taxName}
                  onChange={(e) => setTaxName(e.target.value)}
                  placeholder="VAT"
                  aria-invalid={Boolean(taxErrors["tax-name"])}
                />
              </FormField>
              <FormField label="Rate (%)" id="tax-pct" required error={taxErrors["tax-pct"]}>
                <Input
                  id="tax-pct"
                  type="number"
                  min={0}
                  max={50}
                  step="0.01"
                  value={taxPct}
                  onChange={(e) => setTaxPct(e.target.value)}
                  aria-invalid={Boolean(taxErrors["tax-pct"])}
                />
              </FormField>
            </div>
            <FormField label="Audit Reason" id="tax-reason" required error={taxErrors["tax-reason"]}>
              <Textarea
                id="tax-reason"
                rows={2}
                value={taxReason}
                onChange={(e) => setTaxReason(e.target.value)}
                placeholder="e.g. Statutory VAT rate adjustment"
                aria-invalid={Boolean(taxErrors["tax-reason"])}
              />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setEditTax(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={taxMutation.isPending}>
                {taxMutation.isPending ? "Saving..." : "Save Tax Rule"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
