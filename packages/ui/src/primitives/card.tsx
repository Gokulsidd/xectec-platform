import * as React from "react";
import { cn } from "../lib/cn";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  featured?: boolean;
  interactive?: boolean;
  accentStrip?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, featured, interactive, accentStrip, children, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "overflow-hidden",
        featured
          ? "xt-surface-card-featured"
          : interactive
            ? "xt-surface-card-interactive"
            : "xt-surface-card",
        className
      )}
      {...props}
    >
      {accentStrip && (
        <div
          aria-hidden="true"
          className={cn(
            "h-1 w-full",
            featured ? "bg-[var(--xt-brand)]" : "bg-[var(--xt-surface-tint)]"
          )}
        />
      )}
      {children}
    </div>
  )
);
Card.displayName = "Card";

export const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex flex-col gap-1 border-b border-[var(--xt-border)] px-5 py-4",
      className
    )}
    {...props}
  />
));
CardHeader.displayName = "CardHeader";

export const CardTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3 ref={ref} className={cn("xt-section-title", className)} {...props} />
));
CardTitle.displayName = "CardTitle";

export const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-[13px] leading-relaxed text-[var(--xt-ink-secondary)]", className)}
    {...props}
  />
));
CardDescription.displayName = "CardDescription";

export const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-5", className)} {...props} />
));
CardContent.displayName = "CardContent";

export const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex items-center justify-between gap-3 border-t border-[var(--xt-border)] bg-[var(--xt-surface-subtle)]/60 px-5 py-3.5",
      className
    )}
    {...props}
  />
));
CardFooter.displayName = "CardFooter";
