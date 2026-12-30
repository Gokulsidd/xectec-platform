"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  BarChart3,
  Check,
  ChevronDown,
  FolderKanban,
  MessageSquareText,
  Minus,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "@xectec/ui";
import type {
  BillingCycle,
  MatrixCategory,
  MatrixCellValue,
  MatrixIconKey,
  PlanCatalog,
  PlanTier,
} from "@/lib/catalog-types";
import { buildPlanActionUrl, formatCurrencyAmount } from "@/lib/format";
import { FeatureTooltip } from "./feature-tooltip";

interface FeatureMatrixProps {
  plans: PlanTier[];
  categories: MatrixCategory[];
  currency: PlanCatalog["currency"];
  cycle: BillingCycle;
  seats: number;
}

const CATEGORY_ICONS: Record<MatrixIconKey, typeof FolderKanban> = {
  folder: FolderKanban,
  message: MessageSquareText,
  search: Search,
  chart: BarChart3,
  sparkles: Sparkles,
  shield: ShieldCheck,
};

function CellContent({ value }: { value: MatrixCellValue }) {
  if (value === true) {
    return (
      <span
        className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--xt-success-soft)] text-[var(--xt-success)]"
        aria-label="Included"
      >
        <Check className="h-3.5 w-3.5 stroke-[2.75]" aria-hidden="true" />
      </span>
    );
  }

  if (value === false) {
    return (
      <span
        className="inline-flex items-center justify-center text-[#9CA3AF]"
        aria-label="Not included"
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }

  return (
    <span className="inline-block max-w-[195px] text-[12.5px] font-medium leading-snug text-[var(--xt-ink)] tabular-nums">
      {value}
    </span>
  );
}

function getCompactPriceLabel(
  plan: PlanTier,
  currency: PlanCatalog["currency"],
  cycle: BillingCycle
): string {
  if (plan.priceDisplay.mode === "free") {
    return `${currency.symbol}0`;
  }
  const amount =
    cycle === "yearly" ? plan.priceDisplay.yearly : plan.priceDisplay.monthly;
  const formatted = `${currency.symbol}${formatCurrencyAmount(
    amount,
    currency.locale
  )}`;
  if (plan.priceDisplay.mode === "starting_at") {
    return `From ${formatted}${plan.priceDisplay.unit}`;
  }
  return `${formatted}${plan.priceDisplay.unit}`;
}

export function FeatureMatrix({
  plans,
  categories,
  currency,
  cycle,
  seats,
}: FeatureMatrixProps) {
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const filteredCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories
      .filter((cat) => selectedCategory === "all" || cat.id === selectedCategory)
      .map((cat) => {
        if (!q) return cat;
        const rows = cat.rows.filter(
          (row) =>
            row.label.toLowerCase().includes(q) ||
            (row.tooltip && row.tooltip.toLowerCase().includes(q)) ||
            Object.values(row.values).some(
              (v) => typeof v === "string" && v.toLowerCase().includes(q)
            )
        );
        return { ...cat, rows };
      })
      .filter((cat) => cat.rows.length > 0);
  }, [categories, query, selectedCategory]);

  const toggleCategory = (id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section
      id="compare-features"
      aria-labelledby="compare-features-heading"
      className="border-t border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] py-14 lg:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header + Filter Controls */}
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div>
            <h2
              id="compare-features-heading"
              className="font-heading text-[28px] font-bold tracking-[-0.02em] text-[var(--xt-ink)] sm:text-[34px]"
            >
              Compare plans &amp; capabilities
            </h2>
            <p className="mt-1.5 text-[14.5px] text-[var(--xt-ink-secondary)]">
              Detailed specification matrix across workspace modules, AI tools,
              storage, licensing, and support.
            </p>
          </div>

          {/* Search Input */}
          <div className="relative w-full lg:w-80">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--xt-ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter features (e.g. OCR, LMS, support)..."
              aria-label="Filter features in comparison table"
              className="w-full rounded-md border border-[var(--xt-border-strong)] bg-white py-2 pl-9 pr-8 text-[13px] text-[var(--xt-ink)] placeholder:text-[var(--xt-ink-muted)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--xt-ink-muted)] hover:text-[var(--xt-ink)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="mt-6 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            className={cn(
              "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
              selectedCategory === "all"
                ? "border-[var(--xt-brand)] bg-[var(--xt-brand)] text-white"
                : "border-[var(--xt-border)] bg-white text-[var(--xt-ink-secondary)] hover:border-[var(--xt-border-strong)] hover:text-[var(--xt-ink)]"
            )}
          >
            All modules
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={cn(
                "rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                selectedCategory === cat.id
                  ? "border-[var(--xt-brand)] bg-[var(--xt-brand)] text-white"
                  : "border-[var(--xt-border)] bg-white text-[var(--xt-ink-secondary)] hover:border-[var(--xt-border-strong)] hover:text-[var(--xt-ink)]"
              )}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Comparison Table */}
        <div className="mt-6 overflow-x-auto lg:overflow-visible">
          <div className="min-w-[800px] rounded-lg border border-[var(--xt-border)] bg-white shadow-[0_1px_2px_rgba(17,24,39,0.04)]">
            {/* Sticky Tier Header Row */}
            <div className="sticky top-16 z-20 grid grid-cols-[minmax(250px,1.55fr)_repeat(4,minmax(130px,1fr))] rounded-t-lg border-b border-[var(--xt-border-strong)] bg-white/97 backdrop-blur-sm">
              <div className="flex flex-col justify-end px-5 py-4">
                <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--xt-ink-muted)]">
                  Module &amp; Capability
                </span>
              </div>

              {plans.map((plan) => {
                const effectiveSeats = plan.seatConstraints.maxUsers
                  ? Math.min(
                      Math.max(seats, plan.seatConstraints.minUsers),
                      plan.seatConstraints.maxUsers
                    )
                  : Math.max(seats, plan.seatConstraints.minUsers);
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
                      "flex flex-col items-center justify-between gap-2.5 border-l border-[var(--xt-border)] p-4 text-center",
                      plan.popular && "bg-[var(--xt-brand-soft)]/55"
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-center gap-1.5">
                        <span className="font-heading text-[15px] font-bold text-[var(--xt-ink)]">
                          {plan.name}
                        </span>
                        {plan.popular && (
                          <span className="rounded bg-[var(--xt-brand)] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            Recommended
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 font-mono text-[11.5px] text-[var(--xt-ink-secondary)] tabular-nums">
                        {getCompactPriceLabel(plan, currency, cycle)}
                      </p>
                    </div>

                    <Link
                      href={actionHref}
                      className={cn(
                        "w-full rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                        plan.popular
                          ? "bg-[var(--xt-brand)] text-white hover:bg-[var(--xt-brand-hover)]"
                          : "border border-[var(--xt-border-strong)] bg-white text-[var(--xt-ink)] hover:bg-[var(--xt-surface-subtle)]"
                      )}
                    >
                      {plan.cta.label}
                    </Link>
                  </div>
                );
              })}
            </div>

            {/* Empty Search State */}
            {filteredCategories.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <p className="text-sm font-medium text-[var(--xt-ink)]">
                  No features match &ldquo;{query}&rdquo;
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setSelectedCategory("all");
                  }}
                  className="mt-3 rounded-md border border-[var(--xt-border-strong)] bg-white px-3.5 py-1.5 text-xs font-medium text-[var(--xt-ink)] hover:bg-[var(--xt-surface-subtle)]"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              filteredCategories.map((category) => {
                const Icon = CATEGORY_ICONS[category.icon] ?? FolderKanban;
                const isCollapsed = Boolean(collapsed[category.id]);

                return (
                  <div key={category.id}>
                    {/* Collapsible Category Header */}
                    <button
                      type="button"
                      onClick={() => toggleCategory(category.id)}
                      aria-expanded={!isCollapsed}
                      className="flex w-full items-center justify-between border-b border-[var(--xt-border)] bg-[var(--xt-surface-tint)]/80 px-5 py-3 text-left transition-colors hover:bg-[var(--xt-surface-tint)]"
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          className="h-4 w-4 text-[var(--xt-brand)]"
                          aria-hidden="true"
                        />
                        <span className="font-heading text-[14px] font-bold text-[var(--xt-ink)]">
                          {category.name}
                        </span>
                        <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--xt-ink-muted)]">
                          {category.rows.length}
                        </span>
                      </span>

                      <ChevronDown
                        className={cn(
                          "h-4 w-4 text-[var(--xt-ink-muted)] transition-transform duration-150",
                          isCollapsed && "-rotate-90"
                        )}
                        aria-hidden="true"
                      />
                    </button>

                    {/* Rows */}
                    {!isCollapsed &&
                      category.rows.map((row, idx) => (
                        <div
                          key={row.id}
                          className={cn(
                            "grid grid-cols-[minmax(250px,1.55fr)_repeat(4,minmax(130px,1fr))] border-b border-[var(--xt-border)] last:border-b-0 transition-colors hover:bg-[var(--xt-brand-soft)]/25",
                            idx % 2 === 1 && "bg-[var(--xt-surface-subtle)]/45"
                          )}
                        >
                          <div className="flex items-center px-5 py-3">
                            <FeatureTooltip
                              label={row.label}
                              tooltip={row.tooltip}
                            />
                          </div>

                          {plans.map((plan) => (
                            <div
                              key={`${row.id}-${plan.id}`}
                              className={cn(
                                "flex items-center justify-center border-l border-[var(--xt-border)] px-3 py-3 text-center",
                                plan.popular && "bg-[var(--xt-brand-soft)]/35"
                              )}
                            >
                              <CellContent value={row.values[plan.id] ?? false} />
                            </div>
                          ))}
                        </div>
                      ))}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
