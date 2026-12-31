// src/components/shared/PagePrimitives.jsx
// Executive Fintech design-system building blocks for CM Invoice.
import React from "react";
import { AlertCircle, Inbox, RefreshCw, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function BrandLogo({ className = "", showSub = false, size = "md", inverse = false }) {
  const boxClass =
    size === "sm"
      ? "h-8 w-8 rounded-xl"
      : size === "lg"
      ? "h-11 w-11 rounded-2xl"
      : "h-9 w-9 rounded-xl";
  const textClass = size === "sm" ? "text-sm" : size === "lg" ? "text-lg" : "text-[15px]";
  return (
    <div className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <div
        className={cn(
          boxClass,
          inverse
            ? "bg-white/15 border border-white/25 text-white backdrop-blur-md"
            : "brand-mark",
          "flex items-center justify-center shrink-0"
        )}
      >
        <svg
          viewBox="0 0 24 24"
          className={size === "lg" ? "h-6 w-6" : "h-5 w-5"}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M6 3h12a1 1 0 0 1 1 1v16l-3-2-2 2-2-2-2 2-2-2-3 2V4a1 1 0 0 1 1-1Z" />
          <path d="M9 8h6" />
          <path d="M9 12h6" />
          <path d="M9 16h3" />
        </svg>
      </div>
      <div className="min-w-0 leading-tight">
        <div
          className={cn(
            textClass,
            "font-extrabold tracking-[-0.02em] truncate",
            inverse ? "text-white" : "text-foreground"
          )}
        >
          CM{" "}
          <span className={inverse ? "text-sky-300" : "text-gradient-brand"}>
            Invoice
          </span>
        </div>
        {showSub && (
          <div
            className={cn(
              "text-[9.5px] font-bold uppercase tracking-[0.16em]",
              inverse ? "text-white/70" : "text-muted-foreground"
            )}
          >
            Billing &amp; Finance
          </div>
        )}
      </div>
    </div>
  );
}

export function PageHeader({ eyebrow, title, description, badge, actions, className }) {
  return (
    <header
      className={cn(
        "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between pb-3 border-b border-border/70",
        className
      )}
    >
      <div className="min-w-0 space-y-0.5">
        {eyebrow && (
          <p className="eyebrow text-primary leading-none">{eyebrow}</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg sm:text-xl font-extrabold tracking-[-0.025em] text-foreground leading-tight">
            {title}
          </h1>
          {badge}
        </div>
        {description && (
          <p className="text-[11.5px] sm:text-xs text-muted-foreground max-w-2xl leading-snug">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">{actions}</div>
      )}
    </header>
  );
}

const TONE_MAP = {
  primary: {
    icon: "bg-primary/10 text-primary border-primary/20",
    glow: "from-primary/15 via-transparent to-transparent",
    bar: "bg-primary",
  },
  success: {
    icon: "bg-success/10 text-success border-success/20",
    glow: "from-success/15 via-transparent to-transparent",
    bar: "bg-success",
  },
  warning: {
    icon: "bg-warning/15 text-amber-600 dark:text-amber-300 border-warning/25",
    glow: "from-warning/15 via-transparent to-transparent",
    bar: "bg-warning",
  },
  info: {
    icon: "bg-info/10 text-info border-info/20",
    glow: "from-info/15 via-transparent to-transparent",
    bar: "bg-info",
  },
  destructive: {
    icon: "bg-destructive/10 text-destructive border-destructive/20",
    glow: "from-destructive/15 via-transparent to-transparent",
    bar: "bg-destructive",
  },
  muted: {
    icon: "bg-muted text-muted-foreground border-border",
    glow: "from-muted/40 via-transparent to-transparent",
    bar: "bg-muted-foreground",
  },
};

export function StatCard({ label, value, sub, icon: Icon, tone = "primary", onClick, className }) {
  const Comp = onClick ? "button" : "div";
  const palette = TONE_MAP[tone] || TONE_MAP.primary;
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "group relative overflow-hidden flex flex-col justify-between rounded-xl surface-card px-3.5 py-3 text-left",
        onClick && "cursor-pointer surface-card-interactive",
        !onClick && "hover:border-primary/25",
        className
      )}
    >
      {/* Subtle corner radial bloom */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -right-6 -top-6 h-16 w-16 rounded-full bg-gradient-to-br opacity-75 transition-opacity group-hover:opacity-100",
          palette.glow
        )}
      />
      <div className="relative flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        {Icon && (
          <span
            className={cn(
              "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
              palette.icon
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
      <div className="relative mt-1.5 text-lg sm:text-xl font-extrabold tracking-[-0.025em] text-foreground num truncate leading-tight">
        {value}
      </div>
      {sub && (
        <div className="relative mt-0.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="truncate">{sub}</span>
          {onClick && (
            <ArrowUpRight className="h-3 w-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity text-primary" />
          )}
        </div>
      )}
    </Comp>
  );
}

export function SectionCard({ title, description, actions, children, className, contentClassName }) {
  return (
    <section className={cn("rounded-xl surface-card overflow-hidden", className)}>
      {(title || description || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-border/65">
          <div className="min-w-0">
            {title && (
              <h2 className="text-[13px] font-bold text-foreground tracking-[-0.01em] leading-tight">
                {title}
              </h2>
            )}
            {description && (
              <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{description}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
        </div>
      )}
      <div className={cn("p-3.5", contentClassName)}>{children}</div>
    </section>
  );
}

export function EmptyState({ icon: Icon = Inbox, title = "Nothing here yet", description, action, className }) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/45 px-4 py-8 text-center",
        className
      )}
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted/80 border border-border/60 text-muted-foreground mb-2.5 shadow-soft">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="text-xs font-bold text-foreground">{title}</h3>
      {description && (
        <p className="mt-0.5 text-[11px] text-muted-foreground max-w-sm leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = "Something went wrong", message, onRetry, className }) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center",
        className
      )}
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive mb-3">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-bold text-foreground">{title}</h3>
      {message && <p className="mt-1 text-xs text-muted-foreground max-w-md">{message}</p>}
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry} className="mt-4">
          <RefreshCw className="h-3.5 w-3.5" /> Try Again
        </Button>
      )}
    </div>
  );
}

export function LoadingScreen({ label = "Loading..." }) {
  return (
    <div className="flex min-h-[50dvh] w-full flex-col items-center justify-center gap-3.5 p-6">
      <div className="relative h-10 w-10">
        <div className="absolute inset-0 rounded-full border-2 border-primary/20" />
        <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-primary animate-spin" />
      </div>
      <p className="text-xs font-semibold tracking-wide text-muted-foreground">{label}</p>
    </div>
  );
}

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error("App ErrorBoundary caught:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh w-full items-center justify-center bg-background p-6">
          <div className="w-full max-w-md rounded-2xl surface-card p-7 text-center shadow-elevated">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-extrabold tracking-tight text-foreground">Unexpected Error</h1>
            <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
              {this.state.error?.message || "A rendering error occurred. Please reload the page."}
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <Button variant="outline" onClick={() => this.setState({ hasError: false, error: null })}>
                Try Again
              </Button>
              <Button onClick={() => window.location.reload()}>
                <RefreshCw className="h-3.5 w-3.5" /> Reload App
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
