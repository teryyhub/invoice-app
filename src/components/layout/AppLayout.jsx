// src/components/layout/AppLayout.jsx
// Executive Fintech Floating Shell: frosted inset sidebar, glass command header,
// floating mobile bottom dock with elevated + action, strict 2FA gate,
// and dynamic Capacitor StatusBar theme sync (single safe-area inset, no top gap).
import { useState, useEffect, useMemo } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { StatusBar, Style } from "@capacitor/status-bar";
import {
  LayoutDashboard,
  FilePlus2,
  FileText,
  Users,
  FileBarChart2,
  BarChart3,
  Calculator,
  Award,
  Store,
  UserCheck,
  ShieldCheck,
  HelpCircle,
  LogOut,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  Plus,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import ThemeToggle from "./ThemeToggle";
import TfaVerifyModal from "@/components/TfaVerifyModal";
import CommandSearch from "@/components/shared/CommandSearch";
import { BrandLogo } from "@/components/shared/PagePrimitives";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const NAV_GROUPS = [
  {
    label: "Workspace",
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/generate", label: "Create Invoice", icon: FilePlus2 },
      { to: "/invoices", label: "Invoices", icon: FileText },
      { to: "/customers", label: "Customers", icon: Users },
    ],
  },
  {
    label: "Analytics",
    items: [
      { to: "/reports", label: "Reports", icon: FileBarChart2 },
      { to: "/statistics", label: "Statistics", icon: BarChart3 },
    ],
  },
  {
    label: "Tools",
    items: [
      { to: "/emi-calculator", label: "EMI Calculator", icon: Calculator },
      { to: "/incentive-calculator", label: "Incentives", icon: Award },
    ],
  },
  {
    label: "System",
    items: [
      { to: "/settings", label: "Vendor Setup", icon: Store },
      { to: "/profile", label: "Profile & Security", icon: UserCheck },
      { to: "/help", label: "Help & FAQ", icon: HelpCircle },
    ],
  },
];

const ROUTE_TITLES = {
  "/dashboard": { title: "Dashboard", section: "Workspace" },
  "/generate": { title: "Create Invoice", section: "Workspace" },
  "/invoices": { title: "Invoices", section: "Workspace" },
  "/customers": { title: "Customers", section: "Workspace" },
  "/reports": { title: "Reports", section: "Analytics" },
  "/statistics": { title: "Statistics", section: "Analytics" },
  "/emi-calculator": { title: "EMI Calculator", section: "Tools" },
  "/incentive-calculator": { title: "Incentive Simulator", section: "Tools" },
  "/settings": { title: "Vendor Setup", section: "System" },
  "/profile": { title: "Profile & Security", section: "System" },
  "/help": { title: "Help & FAQ", section: "System" },
  "/admin": { title: "Admin Panel", section: "Administration" },
};

const SIDEBAR_PREF_KEY = "cminvoice_sidebar_collapsed";

export default function AppLayout({ children }) {
  const { user, isAdmin, signOut, tfaRequired } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_PREF_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_PREF_KEY, collapsed ? "1" : "0");
    } catch {
      // ignore
    }
  }, [collapsed]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen]);

  // Dynamically sync browser theme-color & native Capacitor StatusBar with .dark class
  useEffect(() => {
    const applyStatusBarTheme = () => {
      const isDark = document.documentElement.classList.contains("dark");
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute("content", isDark ? "#070B14" : "#1456D9");
      }

      if (!Capacitor.isNativePlatform()) return;

      void (async () => {
        try {
          // overlay: true prevents double-padding with CSS pt-safe (env(safe-area-inset-top))
          await StatusBar.setOverlaysWebView({ overlay: true });
          await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
          if (Capacitor.getPlatform() === "android") {
            await StatusBar.setBackgroundColor({
              color: isDark ? "#070B14" : "#F4F7FC",
            });
          }
        } catch (err) {
          console.warn("StatusBar sync skipped:", err);
        }
      })();
    };

    applyStatusBarTheme();
    const observer = new MutationObserver(applyStatusBarTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  const groups = useMemo(() => {
    if (!isAdmin) return NAV_GROUPS;
    return [
      ...NAV_GROUPS.slice(0, 3),
      {
        label: "System",
        items: [
          ...NAV_GROUPS[3].items,
          { to: "/admin", label: "Admin Panel", icon: ShieldCheck },
        ],
      },
    ];
  }, [isAdmin]);

  const currentMeta = useMemo(() => {
    if (location.pathname.startsWith("/customer/")) {
      return { title: "Customer Profile", section: "Workspace" };
    }
    if (location.pathname.startsWith("/invoice/")) {
      return { title: "Invoice View", section: "Workspace" };
    }
    return ROUTE_TITLES[location.pathname] || { title: "CM Invoice", section: "Suite" };
  }, [location.pathname]);

  const userEmail = user?.email || "";
  const userName = user?.user_metadata?.full_name || userEmail.split("@")[0] || "Merchant";
  const userInitial = (userName[0] || "M").toUpperCase();

  const handleLogout = async () => {
    setDrawerOpen(false);
    try {
      await signOut();
      navigate("/login", { replace: true });
    } catch (err) {
      toast.error(err?.message || "Failed to sign out");
    }
  };

  if (tfaRequired) {
    return <TfaVerifyModal />;
  }

  const isActive = (to) =>
    location.pathname === to || (to === "/customers" && location.pathname.startsWith("/customer/"));

  return (
    <div className="min-h-dvh flex bg-transparent text-foreground">
      {/* Desktop Floating Frosted Sidebar */}
      <aside
        className={cn(
          "hidden md:flex fixed top-2 bottom-2 left-2 z-30 flex-col rounded-xl surface-glass transition-[width] duration-200",
          collapsed ? "w-[60px]" : "w-[216px]"
        )}
        aria-label="Primary navigation"
      >
        <div
          className={cn(
            "flex h-12 items-center border-b border-border/65 px-2.5 shrink-0",
            collapsed ? "justify-center" : "justify-between"
          )}
        >
          <Link
            to="/dashboard"
            className="min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          >
            {collapsed ? (
              <div className="brand-mark h-8 w-8 rounded-lg flex items-center justify-center font-black text-xs tracking-tight">
                CM
              </div>
            ) : (
              <BrandLogo showSub size="sm" />
            )}
          </Link>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-2 py-2.5 space-y-3 no-scrollbar">
          {groups.map((group) => (
            <div key={group.label} className="space-y-0.5">
              {!collapsed && (
                <p className="eyebrow px-2.5 pb-0.5 text-muted-foreground/80">
                  {group.label}
                </p>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      "group relative flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all duration-150",
                      collapsed && "justify-center px-0",
                      active
                        ? "bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_14px_-5px_hsl(var(--primary)/0.6)]"
                        : "text-muted-foreground hover:bg-muted/75 hover:text-foreground"
                    )}
                  >
                    <Icon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 transition-transform duration-150",
                        !active && "group-hover:scale-105"
                      )}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Sidebar Footer Dock */}
        <div className="border-t border-border/65 p-2 space-y-1.5 shrink-0">
          {!collapsed && (
            <div className="flex items-center gap-1.5 rounded-lg border border-primary/20 bg-primary/10 px-2.5 py-1.5 text-[10px] font-semibold text-primary">
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="truncate">Low-Egress Cache Active</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground hover:bg-muted/75 hover:text-foreground transition-colors",
              collapsed && "justify-center px-0"
            )}
          >
            {collapsed ? <PanelLeftOpen className="h-3.5 w-3.5" /> : <PanelLeftClose className="h-3.5 w-3.5" />}
            {!collapsed && <span>Collapse</span>}
          </button>

          <div
            className={cn(
              "flex items-center gap-2 rounded-lg border border-border/75 bg-muted/45 p-1.5",
              collapsed && "justify-center p-1"
            )}
          >
            <Link
              to="/profile"
              className="brand-mark flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[11px] font-extrabold"
            >
              {userInitial}
            </Link>
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-bold text-foreground truncate leading-tight">{userName}</div>
                <div className="text-[9.5px] text-muted-foreground truncate">{userEmail || "Internal account"}</div>
              </div>
            )}
            {!collapsed && (
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign out"
                title="Sign out"
                className="rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0 transition-[padding] duration-200",
          collapsed ? "md:pl-[76px]" : "md:pl-[232px]"
        )}
      >
        {/* Floating Top Command Bar */}
        <header className="sticky top-0 z-20 px-2.5 sm:px-4 pt-safe">
          <div
            className={cn(
              "mx-auto mt-1.5 flex h-11 max-w-[1400px] items-center justify-between gap-2 rounded-xl surface-glass px-3 sm:px-4 transition-shadow",
              scrolled && "shadow-card"
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open menu"
                className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border/80 bg-card/75 text-foreground hover:bg-muted shrink-0"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex items-center gap-2">
                <span className="hidden sm:inline eyebrow text-muted-foreground">
                  {currentMeta.section}
                </span>
                <span className="hidden sm:inline text-border">/</span>
                <span className="text-sm font-extrabold tracking-tight text-foreground truncate">
                  {currentMeta.title}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex h-9 items-center gap-2 rounded-xl border border-border/80 bg-muted/45 px-2.5 sm:px-3 text-xs font-medium text-muted-foreground hover:bg-card hover:text-foreground hover:border-primary/35 transition-all"
                aria-label="Quick search"
              >
                <Search className="h-3.5 w-3.5 text-primary" />
                <span className="hidden sm:inline">Quick jump…</span>
                <kbd className="hidden lg:inline-flex rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] font-mono font-semibold text-muted-foreground">
                  Ctrl K
                </kbd>
              </button>
              <ThemeToggle />
              <Link
                to="/profile"
                aria-label="Account profile"
                className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl brand-mark text-xs font-extrabold hover:brightness-110 transition-all"
              >
                {userInitial}
              </Link>
            </div>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 w-full mx-auto max-w-[1400px] px-3 py-3 sm:px-4 sm:py-3.5 pb-20 md:pb-6">
          {children || <Outlet />}
        </main>
      </div>

      {/* Floating Frosted Mobile Bottom Navigation Dock */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed inset-x-2.5 bottom-2 z-30 pb-safe"
      >
        <div className="grid grid-cols-5 h-14 items-center rounded-xl surface-glass shadow-elevated px-1">
          {[
            { to: "/dashboard", label: "Home", icon: LayoutDashboard },
            { to: "/invoices", label: "Bills", icon: FileText },
          ].map((item) => {
            const Icon = item.icon;
            const active = isActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10.5px] font-semibold transition-colors",
                  active ? "text-primary" : "text-muted-foreground"
                )}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          <div className="flex items-center justify-center">
            <Link
              to="/generate"
              aria-label="Create new invoice"
              className="brand-mark flex h-10 w-10 -mt-5 items-center justify-center rounded-xl ring-4 ring-background transition-transform active:scale-95"
            >
              <Plus className="h-6 w-6" />
            </Link>
          </div>

          <Link
            to="/reports"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10.5px] font-semibold transition-colors",
              isActive("/reports") ? "text-primary" : "text-muted-foreground"
            )}
          >
            <FileBarChart2 className="h-5 w-5" />
            <span>Reports</span>
          </Link>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[10.5px] font-semibold transition-colors",
              drawerOpen ? "text-primary" : "text-muted-foreground"
            )}
          >
            <Menu className="h-5 w-5" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile Bottom Sheet Drawer (Tile Grid) */}
      {drawerOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="More navigation"
        >
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 flex max-h-[82dvh] w-full flex-col rounded-t-3xl border-t border-border/80 bg-card/95 backdrop-blur-xl shadow-2xl pb-safe animate-fade-up">
            {/* Drag Handle + Header */}
            <div className="flex flex-col items-center pt-2.5 pb-2 px-4 border-b border-border/60 shrink-0">
              <div className="h-1 w-10 rounded-full bg-muted-foreground/30 mb-2" />
              <div className="flex w-full items-center justify-between">
                <BrandLogo showSub size="sm" />
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Tile Grid Groups */}
            <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3.5">
              {groups.map((group) => (
                <div key={group.label} className="space-y-1.5">
                  <p className="eyebrow px-1 text-muted-foreground/80">{group.label}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item.to);
                      return (
                        <Link
                          key={item.to}
                          to={item.to}
                          className={cn(
                            "flex flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-center transition-all active:scale-95",
                            active
                              ? "border-primary/40 bg-primary text-primary-foreground shadow-sm"
                              : "border-border/70 bg-muted/45 text-foreground hover:border-primary/30 hover:bg-primary/5"
                          )}
                        >
                          <span
                            className={cn(
                              "flex h-8 w-8 items-center justify-center rounded-lg",
                              active
                                ? "bg-white/20 text-primary-foreground"
                                : "bg-card text-primary border border-border/60 shadow-soft"
                            )}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <span className="text-[10.5px] font-bold leading-tight line-clamp-1">
                            {item.label}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Compact Account + Sign Out Bar */}
            <div className="border-t border-border/65 px-3.5 py-2.5 flex items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="brand-mark flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold">
                  {userInitial}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-foreground truncate">{userName}</div>
                  <div className="text-[10px] text-muted-foreground truncate">{userEmail || "Internal account"}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-destructive/25 bg-destructive/10 px-2.5 py-1.5 text-[11px] font-bold text-destructive hover:bg-destructive/15 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      <CommandSearch open={searchOpen} onOpenChange={setSearchOpen} isAdmin={isAdmin} />
    </div>
  );
}