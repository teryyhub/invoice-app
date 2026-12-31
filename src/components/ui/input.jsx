import * as React from "react";
import { cn } from "@/lib/utils";

const Input = React.forwardRef(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    data-slot="input"
    className={cn(
      "flex h-8 w-full rounded-lg border border-input/90 bg-card/85 px-2.5 py-1 text-xs text-foreground shadow-soft transition-all placeholder:text-muted-foreground/80 hover:border-primary/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/30",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

export { Input };
