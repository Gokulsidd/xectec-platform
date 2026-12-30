"use client";

import Link from "next/link";
import { ArrowRight, Building2, Check, HardDrive, ShieldCheck, Users } from "lucide-react";
import { cn } from "@xectec/ui";
import type { BillingCycle, PlanCatalog, PlanTier } from "@/lib/catalog-types";
import { buildPlanActionUrl, formatCurrencyAmount } from "@/lib/format";

interface PricingCardsProps {
  plans: PlanTier[];
  currency: PlanCatalog["currency"];
  cycle: BillingCycle;
  seats: number;
}

function getEffectiveSeats(plan: PlanTier, requestedSeats: number): number {
  const { minUsers, maxUsers } = plan.seatConstraints;
  if (maxUsers !== null) {
    return Math.min(Math.max(requestedSeats, minUsers), maxUsers);
  }
  return Math.max(requestedSeats, minUsers);
}

function CardPriceBlock({
  plan,
  currency,
  cycle,
  seats,
}: {
  plan: PlanTier;
  currency: PlanCatalog["currency"];
  cycle: BillingCycle;
  seats: number;
}) {
  const { priceDisplay } = plan;

  if (priceDisplay.mode === "free") {
    return (
      <div className="min-h-[82px]">
        <div className="flex items-baseline gap-1.5">
          <span className="font-heading text-[34px] font-bold leading-none tracking-[-0.03em] text-[var(--xt-ink)] tabular-nums">
            {currency.symbol}0
          </span>
          <span className="text-xs font-medium text-[var(--xt-ink-muted)]">
            / {priceDisplay.freeLabel ?? "Always free"}
          </span>
        </div>
        <p className="mt-2 text-xs text-[var(--xt-ink-muted)]">
          {priceDisplay.billingNote}
        </p>
      </div>
    );
  }

  const unitAmount =
    cycle === "yearly" ? priceDisplay.yearly : priceDisplay.monthly;
  const effectiveSeats = getEffectiveSeats(plan, seats);
  const estimatedMonthlyTotal = unitAmount * effectiveSeats;

  return (
    <div className="min-h-[82px]">
      <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
        {priceDisplay.prefix && (
          <span className="text-xs font-medium text-[var(--xt-ink-muted)]">
            {priceDisplay.prefix}
          </span>
        )}
        <span className="font-heading text-[34px] font-bold leading-none tracking-[-0.03em] text-[var(--xt-ink)] tabular-nums">
          {currency.symbol}
          {formatCurrencyAmount(unitAmount, currency.locale)}
        </span>
        <span className="text-xs font-medium text-[var(--xt-ink-muted)]">
          {priceDisplay.unit}
        </span>
      </div>

      <p className="mt-2 font-mono text-[11.5px] font-medium text-[var(--xt-brand-deep)] tabular-nums">
        Est. {currency.symbol}
        {formatCurrencyAmount(estimatedMonthlyTotal, currency.locale)}/mo for{" "}
        {effectiveSeats} users
        {effectiveSeats > seats ? ` (min ${plan.seatConstraints.minUsers})` : ""}
      </p>

      <p className="mt-0.5 text-[11.5px] text-[var(--xt-ink-muted)]">
        {cycle === "yearly" ? "Billed annually" : "Billed monthly"} ·{" "}
        {plan.termNote}
      </p>
    </div>
  );
}

export function PricingCards({
  plans,
  currency,
  cycle,
  seats,
}: PricingCardsProps) {
  return (
    <section
      aria-label="Subscription plans"
      className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-14"
    >
      <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((plan) => {
          const isRecommended = plan.popular;
          const effectiveSeats = getEffectiveSeats(plan, seats);
          const actionHref = buildPlanActionUrl(
            plan.cta.action,
            plan.id,
            cycle,
            effectiveSeats,
            currency.code
          );

          return (
            <div
              key={plan.id}
              className={cn(
                "relative flex flex-col overflow-hidden rounded-lg bg-white transition-shadow duration-150",
                isRecommended
                  ? "border-2 border-[var(--xt-brand)] shadow-[0_6px_20px_-6px_rgba(15,108,189,0.2)]"
                  : "border border-[var(--xt-border)] shadow-[0_1px_2px_rgba(17,24,39,0.04)] hover:border-[var(--xt-border-strong)] hover:shadow-[0_6px_18px_-8px_rgba(17,24,39,0.12)]"
              )}
            >
              {/* Top Enterprise Accent Strip */}
              <div
                className={cn(
                  "h-1 w-full",
                  isRecommended ? "bg-[var(--xt-brand)]" : "bg-[var(--xt-surface-tint)]"
                )}
                aria-hidden="true"
              />

              <div className="flex flex-1 flex-col p-6">
                {/* Plan Title & Badge */}
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-heading text-[20px] font-bold tracking-[-0.02em] text-[var(--xt-ink)]">
                    {plan.name}
                  </h2>

                  {plan.badge && (
                    <span
                      className={cn(
                        "rounded px-2 py-0.5 text-[11px] font-semibold",
                        isRecommended
                          ? "bg-[var(--xt-brand-soft)] text-[var(--xt-brand-deep)]"
                          : "border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] text-[var(--xt-ink-secondary)]"
                      )}
                    >
                      {plan.badge}
                    </span>
                  )}
                </div>

                {/* Tagline */}
                <p className="mt-2 min-h-[40px] text-[13px] leading-relaxed text-[var(--xt-ink-secondary)]">
                  {plan.tagline}
                </p>

                {/* Price & Dynamic Estimate */}
                <div className="mt-5 border-t border-[var(--xt-border)] pt-5">
                  <CardPriceBlock
                    plan={plan}
                    currency={currency}
                    cycle={cycle}
                    seats={seats}
                  />
                </div>

                {/* Primary Action Button */}
                <Link
                  href={actionHref}
                  className={cn(
                    "group mt-5 inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-[13.5px] font-semibold transition-colors",
                    isRecommended
                      ? "bg-[var(--xt-brand)] text-white hover:bg-[var(--xt-brand-hover)]"
                      : "border border-[var(--xt-brand)] bg-white text-[var(--xt-brand)] hover:bg-[var(--xt-brand-soft)]"
                  )}
                >
                  <span>{plan.cta.label}</span>
                  <ArrowRight
                    className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>

                {/* Structured Key Specs Block */}
                <div className="mt-5 grid grid-cols-2 gap-2 rounded-md border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-3 text-xs">
                  <div>
                    <div className="text-[10.5px] font-medium uppercase tracking-[0.05em] text-[var(--xt-ink-muted)]">
                      Storage
                    </div>
                    <div className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)] tabular-nums">
                      {plan.storage}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-medium uppercase tracking-[0.05em] text-[var(--xt-ink-muted)]">
                      Users
                    </div>
                    <div className="mt-0.5 font-mono font-semibold text-[var(--xt-ink)] tabular-nums">
                      {plan.seatConstraints.label}
                    </div>
                  </div>
                </div>

                {/* Key Capabilities */}
                <div className="mt-5 flex-1 border-t border-[var(--xt-border)] pt-5">
                  <p className="text-xs font-semibold text-[var(--xt-ink)]">
                    {plan.highlightsHeading}
                  </p>
                  <ul className="mt-3 space-y-2.5">
                    {plan.highlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2 text-[13px] leading-snug text-[var(--xt-ink-secondary)]"
                      >
                        <Check
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--xt-success)] stroke-[2.5]"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Enterprise Capability Strip */}
      <div className="mt-8 grid grid-cols-1 gap-3 rounded-lg border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-center gap-2.5 text-xs text-[var(--xt-ink-secondary)]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--xt-brand)]" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-[var(--xt-ink)]">Folder-level security</strong>{" "}
            on every tier
          </span>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-[var(--xt-ink-secondary)]">
          <HardDrive className="h-4 w-4 shrink-0 text-[var(--xt-brand)]" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-[var(--xt-ink)]">100 GB to 5 TB</strong>{" "}
            document storage
          </span>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-[var(--xt-ink-secondary)]">
          <Building2 className="h-4 w-4 shrink-0 text-[var(--xt-brand)]" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-[var(--xt-ink)]">School &amp; LMS ready</strong>{" "}
            with IDP integrations
          </span>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-[var(--xt-ink-secondary)]">
          <Users className="h-4 w-4 shrink-0 text-[var(--xt-brand)]" aria-hidden="true" />
          <span>
            <strong className="font-semibold text-[var(--xt-ink)]">Relationship Manager</strong>{" "}
            on Silver &amp; Gold
          </span>
        </div>
      </div>
    </section>
  );
}
