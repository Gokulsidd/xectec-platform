"use client";

import { useState } from "react";
import { withApiPath } from "@/lib/base-path";
import type {
  BillingCycle,
  CurrencyCode,
  PlanCatalog,
} from "@/lib/catalog-types";
import { PricingHero } from "./pricing-hero";
import { PricingCards } from "./pricing-cards";
import { FeatureMatrix } from "./feature-matrix";
import { PricingFaq } from "./pricing-faq";

interface PricingShellProps {
  initialCatalog: PlanCatalog;
}

export function PricingShell({ initialCatalog }: PricingShellProps) {
  const [catalog, setCatalog] = useState<PlanCatalog>(initialCatalog);
  const [cycle, setCycle] = useState<BillingCycle>(
    initialCatalog.billing.defaultCycle ?? "yearly"
  );
  const [seats, setSeats] = useState<number>(10);
  const [currencyLoading, setCurrencyLoading] = useState(false);

  const handleCurrencyChange = async (nextCurrency: CurrencyCode) => {
    if (nextCurrency === catalog.currency.code || currencyLoading) return;
    setCurrencyLoading(true);
    try {
      const res = await fetch(
        withApiPath(`/api/catalog?currency=${encodeURIComponent(nextCurrency)}`),
        {
          cache: "no-store",
          headers: { Accept: "application/json" },
        }
      );
      if (res.ok) {
        const data = (await res.json()) as PlanCatalog;
        if (data?.plans?.length) {
          setCatalog(data);
        }
      }
    } catch {
      // Keep current catalog if control plane is momentarily unreachable
    } finally {
      setCurrencyLoading(false);
    }
  };

  return (
    <div className="flex flex-col">
      <PricingHero
        hero={catalog.hero}
        billing={catalog.billing}
        currency={catalog.currency}
        availableCurrencies={catalog.availableCurrencies}
        currencyLoading={currencyLoading}
        cycle={cycle}
        seats={seats}
        onCycleChange={setCycle}
        onSeatsChange={setSeats}
        onCurrencyChange={handleCurrencyChange}
      />

      <PricingCards
        plans={catalog.plans}
        currency={catalog.currency}
        cycle={cycle}
        seats={seats}
      />

      <FeatureMatrix
        plans={catalog.plans}
        categories={catalog.matrixCategories}
        currency={catalog.currency}
        cycle={cycle}
        seats={seats}
      />

      <PricingFaq faqs={catalog.faqs} footnote={catalog.footnote} />
    </div>
  );
}
