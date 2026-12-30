import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/cn";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-semibold leading-tight tracking-[0.01em] whitespace-nowrap",
  {
    variants: {
      variant: {
        success: "xt-badge-success",
        warning: "xt-badge-warning",
        info: "xt-badge-info",
        danger: "xt-badge-danger",
        neutral: "xt-badge-neutral",
        brand: "bg-[var(--xt-brand)] text-white",
      },
      shape: {
        chip: "rounded",
        pill: "rounded-full px-2.5",
      },
    },
    defaultVariants: {
      variant: "neutral",
      shape: "chip",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, shape, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant, shape }), className)} {...props} />
  );
}
