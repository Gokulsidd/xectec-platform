"use client";

import * as React from "react";
import { Search, X } from "lucide-react";
import { cn } from "../lib/cn";

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
}

export interface FilterToolbarProps {
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  filters?: FilterOption[];
  activeFilter?: string;
  onFilterChange?: (value: string) => void;
  rightSlot?: React.ReactNode;
  className?: string;
}

export function FilterToolbar({
  search = "",
  onSearchChange,
  searchPlaceholder = "Search...",
  filters,
  activeFilter,
  onFilterChange,
  rightSlot,
  className,
}: FilterToolbarProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {filters?.map((item) => {
          const active = activeFilter === item.value;
          return (
            <button
              key={item.value}
              type="button"
              onClick={() => onFilterChange?.(item.value)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "border-[var(--xt-brand)] bg-[var(--xt-brand)] text-white"
                  : "border-[var(--xt-border)] bg-white text-[var(--xt-ink-secondary)] hover:border-[var(--xt-border-strong)] hover:text-[var(--xt-ink)]"
              )}
            >
              <span>{item.label}</span>
              {typeof item.count === "number" && (
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums",
                    active
                      ? "bg-white/20 text-white"
                      : "bg-[var(--xt-surface-subtle)] text-[var(--xt-ink-muted)]"
                  )}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {onSearchChange && (
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--xt-ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-9 w-full rounded-md border border-[var(--xt-border-strong)] bg-white pl-9 pr-8 text-[13px] text-[var(--xt-ink)] placeholder:text-[var(--xt-ink-muted)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--xt-ink-muted)] hover:text-[var(--xt-ink)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {rightSlot}
      </div>
    </div>
  );
}
