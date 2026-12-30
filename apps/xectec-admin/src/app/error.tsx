"use client";

import { Button } from "@xectec/ui";

export default function AdminErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isDev = process.env.NODE_ENV === "development";
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
      <h1 className="xt-page-title">Unable to render console view</h1>
      <p className="mt-2 max-w-md text-xs text-[var(--xt-ink-secondary)]">
        {isDev ? error.message : "An unexpected error occurred."}
      </p>
      {error.digest && (
        <p className="mt-1 font-mono text-xs text-[var(--xt-ink-muted)]">
          Digest: {error.digest}
        </p>
      )}
      <Button className="mt-5" onClick={reset}>
        Retry
      </Button>
    </div>
  );
}
