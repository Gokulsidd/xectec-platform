import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/cn";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-[13.5px] font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-[var(--xt-brand)] text-white hover:bg-[var(--xt-brand-hover)] active:bg-[var(--xt-brand-deep)]",
        "brand-outline":
          "border border-[var(--xt-brand)] bg-white text-[var(--xt-brand)] hover:bg-[var(--xt-brand-soft)]",
        secondary:
          "border border-[var(--xt-border-strong)] bg-white text-[var(--xt-ink)] hover:bg-[var(--xt-surface-subtle)]",
        subtle:
          "border border-[var(--xt-border)] bg-[var(--xt-surface-subtle)] text-[var(--xt-ink)] hover:border-[var(--xt-border-strong)] hover:bg-[var(--xt-surface-tint)]",
        ghost:
          "text-[var(--xt-ink-secondary)] hover:bg-[var(--xt-surface-subtle)] hover:text-[var(--xt-ink)]",
        danger:
          "bg-[var(--xt-danger)] text-white hover:bg-[#a62216]",
        "danger-outline":
          "border border-[var(--xt-danger-border)] bg-[var(--xt-danger-soft)] text-[var(--xt-danger)] hover:bg-[#fbd5d9]",
        link: "text-[var(--xt-brand)] underline-offset-4 hover:underline",
      },
      size: {
        xs: "h-7 px-2.5 text-xs",
        sm: "h-8 px-3 text-xs",
        md: "h-9 px-4 text-[13.5px]",
        lg: "h-10 px-5 text-sm",
        icon: "h-9 w-9 p-0",
        "icon-sm": "h-8 w-8 p-0",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
