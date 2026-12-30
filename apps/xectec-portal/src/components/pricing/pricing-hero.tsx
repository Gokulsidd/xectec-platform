"use client";

import { Globe, Minus, Plus, Users } from "lucide-react";
import { cn } from "@xectec/ui";
import type {
  BillingCycle,
  CurrencyCode,
  CurrencyInfo,
  PlanCatalog,
} from "@/lib/catalog-types";

interface PricingHeroProps {
  hero: PlanCatalog["hero"];
  billing: PlanCatalog["billing"];
  currency: CurrencyInfo;
  availableCurrencies?: CurrencyInfo[];
  currencyLoading?: boolean;
  cycle: BillingCycle;
  seats: number;
  onCycleChange: (cycle: BillingCycle) => void;
  onSeatsChange: (seats: number) => void;
  onCurrencyChange: (code: CurrencyCode) => void;
}

const SEAT_PRESETS = [5, 10, 25, 50] as const;

export function PricingHero({
  hero,
  billing,
  currency,
  availableCurrencies,
  currencyLoading = false,
  cycle,
  seats,
  onCycleChange,
  onSeatsChange,
  onCurrencyChange,
}: PricingHeroProps) {
  const clampSeats = (val: number) => Math.max(1, Math.min(500, val));
  const currencies =
    availableCurrencies && availableCurrencies.length > 0
      ? availableCurrencies
      : [currency];

  return (
    <section className="xt-enterprise-hero border-b border-[var(--xt-border)]">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-md border border-[var(--xt-brand-border)] bg-[var(--xt-brand-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--xt-brand-deep)]">
            {hero.eyebrow}
          </div>

          <h1 className="mt-4 font-heading text-[32px] font-bold leading-[1.16] tracking-[-0.025em] text-[var(--xt-ink)] sm:text-[42px]">
            {hero.title}
          </h1>

          <p className="mt-3.5 max-w-2xl text-[15.5px] leading-relaxed text-[var(--xt-ink-secondary)]">
            {hero.subtitle}
          </p>
        </div>

        {/* Enterprise Controls Bar: Billing Cadence + Currency + Interactive Seat Estimator */}
        <div className="mt-8 flex flex-col items-stretch justify-between gap-4 rounded-lg border border-[var(--xt-border)] bg-white p-3.5 shadow-[0_1px_2px_rgba(17,24,39,0.04)] lg:flex-row lg:items-center">
          {/* Left: Billing Toggle */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--xt-ink-muted)]">
              Billing
            </span>
            <div
              role="radiogroup"
              aria-label="Billing cycle"
              className="inline-flex rounded-md border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-0.5"
            >
              <button
                type="button"
                role="radio"
                aria-checked={cycle === "yearly"}
                onClick={() => onCycleChange("yearly")}
                className={cn(
                  "inline-flex items-center gap-2 rounded-[5px] px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                  cycle === "yearly"
                    ? "bg-white text-[var(--xt-ink)] shadow-[0_1px_2px_rgba(17,24,39,0.08)]"
                    : "text-[var(--xt-ink-secondary)] hover:text-[var(--xt-ink)]"
                )}
              >
                <span>{billing.yearlyLabel}</span>
                {billing.yearlyBadge && (
                  <span className="rounded bg-[var(--xt-success-soft)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--xt-success)]">
                    {billing.yearlyBadge}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={cycle === "monthly"}
                onClick={() => onCycleChange("monthly")}
                className={cn(
                  "rounded-[5px] px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                  cycle === "monthly"
                    ? "bg-white text-[var(--xt-ink)] shadow-[0_1px_2px_rgba(17,24,39,0.08)]"
                    : "text-[var(--xt-ink-secondary)] hover:text-[var(--xt-ink)]"
                )}
              >
                {billing.monthlyLabel}
              </button>
            </div>
          </div>

          {/* Right: Currency Selector + Seat Estimator */}
          <div className="flex flex-wrap items-center gap-4 border-t border-[var(--xt-border)] pt-3 lg:border-t-0 lg:pt-0">
            {currencies.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--xt-ink-muted)]">
                  <Globe className="h-3.5 w-3.5 text-[var(--xt-brand)]" aria-hidden="true" />
                  <span>Currency</span>
                </span>
                <div
                  role="radiogroup"
                  aria-label="Display currency"
                  className="inline-flex rounded-md border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] p-0.5"
                >
                  {currencies.map((curr) => (
                    <button
                      key={curr.code}
                      type="button"
                      role="radio"
                      aria-checked={currency.code === curr.code}
                      disabled={currencyLoading}
                      onClick={() => onCurrencyChange(curr.code)}
                      className={cn(
                        "rounded-[5px] px-2.5 py-1 font-mono text-[11.5px] font-semibold transition-colors",
                        currency.code === curr.code
                          ? "bg-white text-[var(--xt-brand-deep)] shadow-[0_1px_2px_rgba(17,24,39,0.08)]"
                          : "text-[var(--xt-ink-secondary)] hover:text-[var(--xt-ink)]"
                      )}
                    >
                      {curr.symbol} {curr.code}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--xt-ink-muted)]">
                <Users className="h-3.5 w-3.5 text-[var(--xt-brand)]" aria-hidden="true" />
                <span>Team size</span>
              </div>

              <div className="inline-flex items-center rounded-md border border-[var(--xt-border-strong)] bg-white">
                <button
                  type="button"
                  aria-label="Decrease user count"
                  onClick={() => onSeatsChange(clampSeats(seats - 1))}
                  className="inline-flex h-8 w-8 items-center justify-center text-[var(--xt-ink-secondary)] transition-colors hover:bg-[var(--xt-surface-subtle)] hover:text-[var(--xt-ink)]"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={seats}
                  aria-label="Estimated number of users"
                  onChange={(e) => {
                    const parsed = Number.parseInt(e.target.value, 10);
                    if (!Number.isNaN(parsed)) {
                      onSeatsChange(clampSeats(parsed));
                    }
                  }}
                  className="h-8 w-14 border-x border-[var(--xt-border)] bg-white text-center font-mono text-[13px] font-semibold text-[var(--xt-ink)] tabular-nums focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="Increase user count"
                  onClick={() => onSeatsChange(clampSeats(seats + 1))}
                  className="inline-flex h-8 w-8 items-center justify-center text-[var(--xt-ink-secondary)] transition-colors hover:bg-[var(--xt-surface-subtle)] hover:text-[var(--xt-ink)]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="hidden items-center gap-1 sm:flex">
                {SEAT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onSeatsChange(preset)}
                    className={cn(
                      "rounded-md border px-2 py-1 font-mono text-[11px] font-medium transition-colors tabular-nums",
                      seats === preset
                        ? "border-[var(--xt-brand)] bg-[var(--xt-brand-soft)] text-[var(--xt-brand-deep)]"
                        : "border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] text-[var(--xt-ink-secondary)] hover:border-[var(--xt-border-strong)] hover:text-[var(--xt-ink)]"
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
