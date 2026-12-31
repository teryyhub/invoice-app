import * as React from "react";
import { cva } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-xs font-semibold transition-all duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-gradient-to-b from-primary to-primary/90 text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_14px_-4px_hsl(var(--primary)/0.55)] hover:brightness-105",
        destructive:
          "bg-destructive text-destructive-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_12px_-4px_hsl(var(--destructive)/0.45)] hover:brightness-105",
        success:
          "bg-success text-success-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_12px_-4px_hsl(var(--success)/0.45)] hover:brightness-105",
        outline:
          "border border-border bg-card/90 text-foreground shadow-soft hover:bg-muted/80 hover:border-primary/35 hover:text-foreground",
        secondary:
          "bg-secondary/90 text-secondary-foreground border border-border/50 hover:bg-secondary",
        ghost: "text-foreground hover:bg-muted/80 hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline p-0 h-auto",
      },
      size: {
        default: "h-9 px-3.5 py-1.5",
        xs: "h-6 px-2 text-[11px] rounded-md gap-1",
        sm: "h-7 px-2.5 text-[11.5px] rounded-md gap-1.5",
        md: "h-8 px-3 text-xs rounded-lg gap-1.5",
        lg: "h-9 px-4 text-xs rounded-lg",
        icon: "h-8 w-8 rounded-lg",
        "icon-sm": "h-7 w-7 rounded-md",
        "icon-xs": "h-6 w-6 rounded-md",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

const Button = React.forwardRef(
  ({ className, variant, size, asChild = false, type = "button", ...props }, ref) => {
    const Comp = asChild ? Slot.Root : "button";
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : type}
        data-slot="button"
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
