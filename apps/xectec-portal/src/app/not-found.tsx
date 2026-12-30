import Link from "next/link";

export default function NotFoundPage() {
  return (
    <section className="mx-auto max-w-lg px-6 py-24 text-center">
      <span className="xt-eyebrow">404</span>
      <h1 className="mt-4 xt-page-title">Page not found</h1>
      <p className="mt-2 text-sm text-[var(--xt-ink-secondary)]">
        The page you requested does not exist or has moved.
      </p>
      <div className="mt-6">
        <Link
          href="/pricing"
          className="inline-flex items-center rounded-md bg-[var(--xt-brand)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--xt-brand-hover)]"
        >
          Back to Plans &amp; Pricing
        </Link>
      </div>
    </section>
  );
}
