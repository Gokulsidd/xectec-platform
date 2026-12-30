import type { BillingCycle, CurrencyCode, PlanId } from "./catalog-types";

export function formatCurrencyAmount(amount: number, locale = "th-TH"): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(amount);
}

export function buildLoginUrl(): string {
  return "/login";
}

export function buildPlanActionUrl(
  action: "signup" | "sales",
  planId: PlanId,
  billing: BillingCycle,
  seats?: number,
  currency?: CurrencyCode
): string {
  const route = action === "sales" ? "/contact-sales" : "/signup";
  const params = new URLSearchParams({
    plan: planId,
    billing,
  });
  if (seats && seats > 0) {
    params.set("seats", String(seats));
  }
  if (currency) {
    params.set("currency", currency);
  }
  return `${route}?${params.toString()}`;
}
