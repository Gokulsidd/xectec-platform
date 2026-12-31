import * as React from "react";
import { cn } from "@xectec/ui";

export interface AdminPageBarProps {
  leading?: React.ReactNode;
  title: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export function AdminPageBar({
  leading,
  title,
  meta,
  actions,
  className,
}: AdminPageBarProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-b border-[#cfd8e3] pb-2.5",
        className
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {leading}
        <h1 className="truncate font-heading text-[16px] font-bold leading-none tracking-[-0.02em] text-[#0f172a] sm:text-[17px]">
          {title}
        </h1>
        {meta}
      </div>

      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {actions}
        </div>
      )}
    </div>
  );
}
