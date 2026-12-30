import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/cn";

const alertVariants = cva(
  "relative flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-[13px] leading-relaxed",
  {
    variants: {
      variant: {
        info: "border-[var(--xt-info-border)] bg-[var(--xt-info-soft)] text-[var(--xt-brand-deep)]",
        success:
          "border-[var(--xt-success-border)] bg-[var(--xt-success-soft)] text-[var(--xt-success)]",
        warning:
          "border-[var(--xt-warning-border)] bg-[var(--xt-warning-soft)] text-[var(--xt-warning)]",
        danger:
          "border-[var(--xt-danger-border)] bg-[var(--xt-danger-soft)] text-[var(--xt-danger)]",
        neutral:
          "border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] text-[var(--xt-ink-secondary)]",
      },
    },
    defaultVariants: {
      variant: "info",
    },
  }
);

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {}

export function Alert({ className, variant, ...props }: AlertProps) {
  return (
    <div
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

export function AlertTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h4
      className={cn("font-heading text-[13.5px] font-bold leading-snug", className)}
      {...props}
    />
  );
}

export function AlertDescription({
  className,
  ...props
}: React.HTMLAttributes<HTMLParagraphElement>) {
  return <div className={cn("mt-0.5 text-[13px]", className)} {...props} />;
}
