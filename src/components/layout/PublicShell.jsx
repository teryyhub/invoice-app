// src/components/layout/PublicShell.jsx
// Executive frosted public shell for landing, calculators, help, and legal pages.
import { Link, Outlet, useLocation } from "react-router-dom";
import { Calculator, Award, LogIn, ExternalLink, HelpCircle } from "lucide-react";
import { BrandLogo } from "@/components/shared/PagePrimitives";
import ThemeToggle from "./ThemeToggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const PUBLIC_LINKS = [
  { to: "/emi-calculator", label: "EMI Calc", icon: Calculator },
  { to: "/incentive-calculator", label: "Incentives", icon: Award },
  { to: "/portal", label: "Portal", icon: ExternalLink },
  { to: "/help", label: "Help", icon: HelpCircle },
];

export default function PublicShell({ children }) {
  const { pathname } = useLocation();
  const content = children || <Outlet />;

  return (
    <div className="min-h-dvh flex flex-col bg-transparent text-foreground">
      <header className="sticky top-0 z-40 px-2.5 sm:px-4 pt-2 pt-safe">
        <div className="mx-auto flex h-11 max-w-7xl items-center justify-between gap-2 rounded-xl surface-glass px-3 sm:px-4">
          <Link
            to="/"
            className="shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          >
            <BrandLogo showSub size="sm" />
          </Link>

          <nav
            className="hidden md:flex items-center gap-1 rounded-xl border border-border/60 bg-muted/50 p-1"
            aria-label="Public navigation"
          >
            {PUBLIC_LINKS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                    active
                      ? "bg-card text-primary shadow-soft border border-border/60"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            <Button asChild size="sm" className="h-9 px-4">
              <Link to="/login">
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full mx-auto max-w-7xl px-3 py-3.5 sm:px-4 sm:py-4">
        {content}
      </main>

      <footer className="border-t border-border/60 bg-card/50 backdrop-blur-md pb-safe">
        <div className="mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 max-w-7xl px-4 py-5 sm:px-6 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <BrandLogo size="sm" />
            <span className="text-border">|</span>
            <span>&copy; {new Date().getFullYear()} Billing &amp; finance tools for retail dealers.</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4 font-semibold">
            <Link to="/emi-calculator" className="hover:text-primary transition-colors">EMI Calc</Link>
            <Link to="/incentive-calculator" className="hover:text-primary transition-colors">Incentives</Link>
            <Link to="/help" className="hover:text-primary transition-colors">Help</Link>
            <Link to="/privacypolicy" className="hover:text-primary transition-colors">Privacy</Link>
            <Link to="/termsofservice" className="hover:text-primary transition-colors">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
