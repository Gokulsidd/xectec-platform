"use client";

import { Button } from "@xectec/ui";

export default function GlobalPortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isDev = process.env.NODE_ENV === "development";

  return (
    <section className="mx-auto max-w-lg px-6 py-24 text-center">
      <h1 className="xt-page-title">Something went wrong</h1>
      <p className="mt-2 text-sm text-[var(--xt-ink-secondary)]">
        {isDev
          ? error.message
          : "An unexpected error occurred while loading this page."}
      </p>
      {error.digest && (
        <p className="mt-2 font-mono text-xs text-[var(--xt-ink-muted)]">
          Reference: {error.digest}
        </p>
      )}
      <div className="mt-6">
        <Button onClick={reset}>Try again</Button>
      </div>
    </section>
  );
}
