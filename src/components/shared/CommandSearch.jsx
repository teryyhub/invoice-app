// src/components/shared/CommandSearch.jsx
// Executive frosted command palette (Cmd/Ctrl+K) with grouped navigation.
import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Search,
  LayoutDashboard,
  PlusCircle,
  FileText,
  Users,
  FileBarChart2,
  BarChart3,
  Calculator,
  Award,
  Store,
  UserCheck,
  HelpCircle,
  ShieldCheck,
  ArrowRight,
  Command,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

const BASE_ITEMS = [
  { label: "Dashboard", sub: "Overview, sales & live incentives", path: "/dashboard", icon: LayoutDashboard, group: "Workspace" },
  { label: "Create Invoice", sub: "Parse DO PDF & generate GST bill", path: "/generate", icon: PlusCircle, group: "Workspace" },
  { label: "All Invoices", sub: "Search, edit add-ons & export", path: "/invoices", icon: FileText, group: "Workspace" },
  { label: "Customers", sub: "Directory, spend & repeat bills", path: "/customers", icon: Users, group: "Workspace" },
  { label: "Reports", sub: "Vendor, brand, product & Excel export", path: "/reports", icon: FileBarChart2, group: "Analytics" },
  { label: "Statistics", sub: "Annual charts & monthly trends", path: "/statistics", icon: BarChart3, group: "Analytics" },
  { label: "EMI Calculator", sub: "Auto/Floor/Ceil schedule & PDF export", path: "/emi-calculator", icon: Calculator, group: "Tools" },
  { label: "Incentive Calculator", sub: "Simulate contiguous slab payouts", path: "/incentive-calculator", icon: Award, group: "Tools" },
  { label: "Vendor Setup", sub: "Dealer profiles, GSTIN & WebP stamps", path: "/settings", icon: Store, group: "System" },
  { label: "Profile & Security", sub: "2FA PIN, sync cache & password", path: "/profile", icon: UserCheck, group: "System" },
  { label: "Help & FAQ", sub: "GST guide & troubleshooting", path: "/help", icon: HelpCircle, group: "System" },
];

export default function CommandSearch({ open, onOpenChange, isAdmin = false }) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const grouped = useMemo(() => {
    const all = isAdmin
      ? [...BASE_ITEMS, { label: "Admin Panel", sub: "Users, portal accounts & slabs", path: "/admin", icon: ShieldCheck, group: "Admin" }]
      : BASE_ITEMS;
    const q = query.trim().toLowerCase();
    const filtered = !q
      ? all
      : all.filter(
          (it) =>
            it.label.toLowerCase().includes(q) ||
            it.sub.toLowerCase().includes(q) ||
            it.group.toLowerCase().includes(q)
        );

    const map = new Map();
    for (const item of filtered) {
      if (!map.has(item.group)) map.set(item.group, []);
      map.get(item.group).push(item);
    }
    return Array.from(map.entries());
  }, [query, isAdmin]);

  const go = (path) => {
    onOpenChange(false);
    navigate(path);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="p-0 max-w-lg overflow-hidden gap-0 surface-glass border-border/90"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">Quick navigation search</DialogTitle>
        <div className="flex items-center gap-3 border-b border-border/70 px-4 py-3.5 bg-card/60">
          <Search className="h-4 w-4 text-primary shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to any page, report, or calculator…"
            className="w-full bg-transparent text-sm font-medium text-foreground placeholder:text-muted-foreground outline-none"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-md border border-border bg-muted/80 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-muted-foreground">
            ESC
          </kbd>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-2.5 space-y-3">
          {grouped.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              No matching pages found for &ldquo;{query}&rdquo;.
            </p>
          ) : (
            grouped.map(([groupName, list]) => (
              <div key={groupName} className="space-y-1">
                <p className="eyebrow text-muted-foreground px-2.5 pb-0.5">{groupName}</p>
                <ul className="space-y-0.5">
                  {list.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.path}>
                        <button
                          type="button"
                          onClick={() => go(item.path)}
                          className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-all hover:bg-primary/10 focus-visible:bg-primary/10 focus-visible:outline-none"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-card text-primary shadow-soft group-hover:border-primary/35 group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-foreground truncate">
                              {item.label}
                            </div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {item.sub}
                            </div>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-hover:text-primary transition-all shrink-0" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border/65 bg-muted/35 px-4 py-2 text-[10px] font-medium text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Command className="h-3 w-3" /> Press <kbd className="font-mono font-bold text-foreground">Ctrl K</kbd> anytime
          </span>
          <span>Quick Navigator</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
