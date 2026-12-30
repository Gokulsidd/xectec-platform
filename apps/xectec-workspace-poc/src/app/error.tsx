"use client";

import * as React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button, Card, CardContent } from "@xectec/ui";

export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isDev = process.env.NODE_ENV === "development";

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <Card className="w-full max-w-md" accentStrip>
        <CardContent className="flex flex-col items-center py-10 text-center">
          <AlertTriangle
            className="h-9 w-9 text-[var(--xt-danger)]"
            aria-hidden="true"
          />
          <h1 className="mt-4 font-heading text-lg font-bold text-[var(--xt-ink)]">
            Workspace encountered an unexpected error
          </h1>
          <p className="mt-2 text-xs text-[var(--xt-ink-secondary)]">
            {isDev
              ? error.message
              : "An unexpected client error occurred. Please retry or sign in again."}
          </p>
          {error.digest && (
            <p className="mt-2 font-mono text-[11px] text-[var(--xt-ink-muted)]">
              Ref: {error.digest}
            </p>
          )}
          <Button size="sm" className="mt-5" onClick={reset}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reload workspace
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
