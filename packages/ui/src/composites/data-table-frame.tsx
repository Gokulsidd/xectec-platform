"use client";

import * as React from "react";
import { AlertCircle, Inbox, RefreshCw } from "lucide-react";
import { Button } from "../primitives/button";
import { Skeleton } from "../primitives/skeleton";
import { cn } from "../lib/cn";

export interface DataTableFrameProps {
  toolbar?: React.ReactNode;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  onResetFilters?: () => void;
  skeletonColumns?: number;
  skeletonRows?: number;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function DataTableFrame({
  toolbar,
  isLoading = false,
  error = null,
  onRetry,
  isEmpty = false,
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting your search query or filters.",
  onResetFilters,
  skeletonColumns = 5,
  skeletonRows = 5,
  footer,
  children,
  className,
}: DataTableFrameProps) {
  return (
    <div className={cn("xt-surface-card overflow-hidden", className)}>
      {toolbar && (
        <div className="border-b border-[var(--xt-border)] bg-[var(--xt-surface-subtle)]/70 px-4 py-3">
          {toolbar}
        </div>
      )}

      {isLoading ? (
        <div className="divide-y divide-[var(--xt-border)] p-4">
          {Array.from({ length: skeletonRows }).map((_, rowIdx) => (
            <div
              key={rowIdx}
              className="grid gap-4 py-3"
              style={{
                gridTemplateColumns: `repeat(${skeletonColumns}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: skeletonColumns }).map((__, colIdx) => (
                <Skeleton key={colIdx} className="h-4 w-full" />
              ))}
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <AlertCircle
            className="h-8 w-8 text-[var(--xt-danger)]"
            aria-hidden="true"
          />
          <p className="mt-3 font-heading text-sm font-bold text-[var(--xt-ink)]">
            Unable to load records
          </p>
          <p className="mt-1 max-w-md text-xs text-[var(--xt-ink-secondary)]">
            {error}
          </p>
          {onRetry && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onRetry}
              className="mt-4"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </Button>
          )}
        </div>
      ) : isEmpty ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <Inbox
            className="h-8 w-8 text-[var(--xt-ink-muted)]"
            aria-hidden="true"
          />
          <p className="mt-3 font-heading text-sm font-bold text-[var(--xt-ink)]">
            {emptyTitle}
          </p>
          <p className="mt-1 max-w-md text-xs text-[var(--xt-ink-secondary)]">
            {emptyDescription}
          </p>
          {onResetFilters && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onResetFilters}
              className="mt-4"
            >
              Reset filters
            </Button>
          )}
        </div>
      ) : (
        children
      )}

      {footer && (
        <div className="border-t border-[var(--xt-border)] bg-[var(--xt-surface-subtle)]/50 px-4 py-2.5">
          {footer}
        </div>
      )}
    </div>
  );
}
