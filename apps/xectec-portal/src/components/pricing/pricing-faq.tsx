"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@xectec/ui";
import type { FaqItem } from "@/lib/catalog-types";

interface PricingFaqProps {
  faqs: FaqItem[];
  footnote: string;
}

export function PricingFaq({ faqs, footnote }: PricingFaqProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section
      id="pricing-faq"
      aria-labelledby="pricing-faq-heading"
      className="border-t border-[var(--xt-border)] bg-white py-14 lg:py-20"
    >
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--xt-brand)]">
            Licensing &amp; Billing FAQ
          </p>
          <h2
            id="pricing-faq-heading"
            className="mt-1.5 font-heading text-[28px] font-bold tracking-[-0.02em] text-[var(--xt-ink)] sm:text-[32px]"
          >
            Frequently asked questions
          </h2>
        </div>

        <div className="mt-8 divide-y divide-[var(--xt-border)] rounded-lg border border-[var(--xt-border)] bg-white">
          {faqs.map((faq, index) => {
            const isOpen = openIndex === index;
            return (
              <div key={faq.question}>
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[var(--xt-surface-subtle)]"
                >
                  <span className="text-[14.5px] font-semibold text-[var(--xt-ink)]">
                    {faq.question}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 text-[var(--xt-ink-muted)] transition-transform duration-150",
                      isOpen && "rotate-180 text-[var(--xt-brand)]"
                    )}
                    aria-hidden="true"
                  />
                </button>

                {isOpen && (
                  <div className="px-5 pb-4 text-[13.5px] leading-relaxed text-[var(--xt-ink-secondary)]">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {footnote && (
          <p className="mt-7 rounded-md border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] px-4 py-3 text-xs leading-relaxed text-[var(--xt-ink-muted)]">
            {footnote}
          </p>
        )}
      </div>
    </section>
  );
}
