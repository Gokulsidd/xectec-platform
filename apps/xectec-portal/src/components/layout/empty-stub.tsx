import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function EmptyStub({ section }: { section: string }) {
  return (
    <section className="mx-auto max-w-2xl px-6 py-24 text-center">
      <span className="inline-flex items-center rounded-md border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--xt-ink-secondary)]">
        {section}
      </span>
      <h1 className="mt-4 font-heading text-3xl font-bold tracking-[-0.02em] text-[var(--xt-ink)]">
        {section} content is not configured yet
      </h1>
      <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[var(--xt-ink-secondary)]">
        This section is reserved for marketing content while the XecTec Control
        Plane, Onboarding, and Admin platform phases are completed.
      </p>
      <div className="mt-7">
        <Link
          href="/pricing"
          className="inline-flex items-center gap-2 rounded-md bg-[var(--xt-brand)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--xt-brand-hover)]"
        >
          View Plans &amp; Pricing
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
