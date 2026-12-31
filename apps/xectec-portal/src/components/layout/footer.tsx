import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-[var(--xt-border)] bg-white/95">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 py-5 sm:flex-row sm:items-center sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/xectec-logo.png"
            alt="XecTec"
            width={500}
            height={142}
            className="h-5 w-auto object-contain"
          />
          <span className="text-xs text-[var(--xt-ink-muted)]">
            © {new Date().getFullYear()} XecTec Document Management Systems. All
            rights reserved.
          </span>
        </div>

        <div className="flex items-center gap-5 text-xs font-medium text-[var(--xt-ink-secondary)]">
          <Link
            href="/pricing"
            className="transition-colors hover:text-[var(--xt-brand)]"
          >
            Pricing
          </Link>
          <a
            href="#compare-features"
            className="transition-colors hover:text-[var(--xt-brand)]"
          >
            Compare plans
          </a>
          <a
            href="#pricing-faq"
            className="transition-colors hover:text-[var(--xt-brand)]"
          >
            FAQ
          </a>
        </div>
      </div>
    </footer>
  );
}
