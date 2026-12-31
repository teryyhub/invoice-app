// src/pages/Help.jsx
// Complete Help & FAQ page with searchable Q&A, category filters, offline sync specs,
// EMI/ACKO/slab rules, quick navigation cards, and local cache diagnostics.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  BookOpen,
  Calculator,
  FilePlus2,
  Store,
  ShieldCheck,
  ArrowUpRight,
  Search,
  Database,
  Award,
  MessageSquare,
  RotateCcw,
  CheckCircle2,
  X,
} from "lucide-react";
import { PageHeader, SectionCard } from "@/components/shared/PagePrimitives";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SLABS_STORAGE_KEY, SLABS_UPDATED_EVENT } from "@/lib/domain/incentives";
import { toast } from "sonner";

const CATEGORIES = [
  { id: "all", label: "All" },
  { id: "gst", label: "GST & Billing" },
  { id: "emi", label: "EMI & ACKO" },
  { id: "sync", label: "Offline & Sync" },
  { id: "incentives", label: "Incentives & Ops" },
];

const FAQS = [
  {
    id: "gst",
    category: "gst",
    q: "How is 18% GST calculated on invoices?",
    a: "Product prices entered on invoices are GST-inclusive (18%). We compute Taxable Base = Grand Total ÷ 1.18, round to the nearest paisa, subtract to get Total Tax, split CGST (9%) = round(Tax ÷ 2), and set SGST (9%) = Tax − CGST. This guarantees Taxable Base + CGST + SGST equals Grand Total to the exact paisa.",
  },
  {
    id: "numbering",
    category: "gst",
    q: "How does invoice numbering handle dates and duplicates?",
    a: "Invoice numbers are generated in a year-aware sequence from your existing records and invoice_date. Duplicate IMEI / serial checks run case-insensitively before saving so you can catch re-billed devices early.",
  },
  {
    id: "upload",
    category: "gst",
    q: "Which file formats are supported for Delivery Orders and Stamps?",
    a: "Delivery Orders are parsed locally right in your browser (PDF selectable text auto-fills fields; image DOs attach for manual entry). Archiving the DO file in cloud storage is optional and off by default to keep storage minimal. Vendor stamps auto-compress to WebP (max 600px, up to 2 MB upload limit).",
  },
  {
    id: "acko",
    category: "emi",
    q: "Is ACKO Mobile Insurance automatically added to new invoices?",
    a: "No. All add-ons are unchecked by default on Create Invoice. Your exact selections and eligibility flag are saved explicitly so ACKO is never added unexpectedly when viewing or editing an invoice later.",
  },
  {
    id: "emi",
    category: "emi",
    q: "How does the EMI Calculator split Net Loan Amount and Add-ons?",
    a: "Base Loan Amount excludes optional add-ons. Any checked add-ons (ACKO, One Assist, Anmol, HDFC) are added once to compute Total Principal. By default, Auto (Closest) picks Floor or Ceil for the smallest gap on the last EMI (e.g., ₹27,049 ÷ 8 → 7× ₹3,381 + Last ₹3,382). You can switch between Auto, Floor, and Ceil anytime, and export A4 schedules in greyscale (default) or Color.",
  },
  {
    id: "emi-dates",
    category: "emi",
    q: "How do billing day clamping and late unlock notices work?",
    a: "Short months (such as February) clamp automatically to the last valid calendar day. The repayment sheet prints bilingual English + Telugu guidelines, due-before reminders, and the Rs. 649/- device unlock penalty notice.",
  },
  {
    id: "offline-sync",
    category: "sync",
    q: "How do offline-first storage, delta refresh, and deletes stay in sync?",
    a: "Records cache locally in Dexie (IndexedDB) alongside React Query so views load without constant Supabase egress. Hard deletes are tracked via sync tombstones so deleted invoices do not reappear, and the Dashboard refresh button runs a delta sync.",
  },
  {
    id: "storage-errors",
    category: "sync",
    q: "What should I check if DO or stamp uploads fail?",
    a: "Verify the Supabase storage bucket exists and allows authenticated uploads for your user ID, confirm the file is within size limits, or leave DO archiving off to save invoices locally/in Postgres without storing the raw PDF/image.",
  },
  {
    id: "slabs",
    category: "incentives",
    q: "How do Incentive Slabs avoid 0% decimal gaps?",
    a: "All slabs use contiguous half-open ranges (each tier starts immediately after the previous tier maximum), preventing values like ₹1,700.50 from dropping to 0%. Legacy cond/val1/val2 saves are normalized automatically, and edits in Admin Panel update both the Dashboard banner and Incentive Simulator.",
  },
  {
    id: "setup",
    category: "incentives",
    q: "Where do I add or edit my dealer GSTIN and stamp?",
    a: "Open Vendor Setup from the sidebar (or More menu on mobile). Enter your dealer/CDAP code, 15-character GSTIN, business name, address, and optional transparent stamp image.",
  },
  {
    id: "sms-reminders",
    category: "incentives",
    q: "Can I use exported data for English/Telugu EMI reminders?",
    a: "Yes—export reports from Reports to Excel/CSV, verify customer mobile numbers and loan/application IDs, and keep daily per-SIM SMS limits in mind when sending from a mobile bulk SMS utility.",
  },
];

const QUICK_LINKS = [
  { to: "/generate", label: "Create Invoice", sub: "Parse DO & bill", icon: FilePlus2, tone: "bg-primary/10 text-primary border-primary/20" },
  { to: "/settings", label: "Vendor Setup", sub: "GSTIN & stamp", icon: Store, tone: "bg-success/10 text-success border-success/20" },
  { to: "/emi-calculator", label: "EMI Calculator", sub: "Auto / Floor / Ceil", icon: Calculator, tone: "bg-info/10 text-info border-info/20" },
  { to: "/incentive-calculator", label: "Incentive Sim", sub: "RPC & slab ladder", icon: Award, tone: "bg-primary/10 text-primary border-primary/20" },
  { to: "/reports", label: "Reports", sub: "Excel & GST sheets", icon: Database, tone: "bg-success/10 text-success border-success/20" },
  { to: "/profile", label: "Profile & 2FA", sub: "Security PIN & cache", icon: ShieldCheck, tone: "bg-warning/15 text-amber-600 dark:text-amber-300 border-warning/25" },
];

const SPECS = [
  { area: "GST Split", rule: "Inclusive 18% → Base + 9% CGST + 9% SGST (paisa-exact)" },
  { area: "EMI Tenure", rule: "1–60 months, month-end clamping, Auto / Floor / Ceil" },
  { area: "A4 Schedule", rule: "794px sheet, greyscale default, Color toggle, 1.5× QR codes" },
  { area: "Slab Engine", rule: "Half-open contiguous tiers + legacy v2 key migration" },
  { area: "Stamp Upload", rule: "Auto-compressed WebP, max 600px, up to 2 MB" },
];

export default function Help() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");

  const filteredFaqs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FAQS.filter((item) => {
      const matchesCat = category === "all" || item.category === category;
      if (!matchesCat) return false;
      if (!q) return true;
      return item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q);
    });
  }, [query, category]);

  const handleResetSlabCache = () => {
    try {
      localStorage.removeItem(SLABS_STORAGE_KEY);
      window.dispatchEvent(new CustomEvent(SLABS_UPDATED_EVENT));
      toast.success("Custom slab cache cleared; reverted to default slabs.");
    } catch {
      toast.error("Could not clear slab cache in this browser.");
    }
  };

  return (
    <div className="space-y-3.5 animate-fade-up max-w-5xl mx-auto">
      <PageHeader
        eyebrow="Knowledge Base"
        title="Help & FAQ"
        description="Quick answers about exact GST splits, local DO parsing, smart EMI schedules, offline sync, and slabs."
      />

      {/* Quick Navigation */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {QUICK_LINKS.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.to}
              to={card.to}
              className="group rounded-2xl surface-card surface-card-interactive p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border ${card.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 group-hover:text-primary transition-all" />
              </div>
              <div>
                <div className="text-xs font-bold text-foreground">{card.label}</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">{card.sub}</div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Search + Category Filter */}
      <SectionCard contentClassName="p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search GST, ACKO, EMI rounding, slabs, sync, stamps…"
              className="pl-9 pr-8"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                  category === c.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </SectionCard>

      {/* Main FAQ + Reference Specs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        <SectionCard
          title="Frequently Asked Questions"
          description={`${filteredFaqs.length} of ${FAQS.length} topics shown`}
          actions={<BookOpen className="h-4 w-4 text-primary" />}
          className="lg:col-span-8"
        >
          {filteredFaqs.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-xs font-bold text-foreground">No matching FAQ entries</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setCategory("all");
                }}
              >
                Reset Filters
              </Button>
            </div>
          ) : (
            <Accordion type="single" collapsible className="w-full">
              {filteredFaqs.map((item) => (
                <AccordionItem key={item.id} value={item.id}>
                  <AccordionTrigger className="text-left">
                    <span className="flex items-center gap-2 pr-2">
                      <span>{item.q}</span>
                      <Badge variant="secondary" className="text-[10px] uppercase shrink-0">
                        {item.category}
                      </Badge>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent>{item.a}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          )}
        </SectionCard>

        <div className="lg:col-span-4 space-y-3.5">
          <SectionCard title="Calculation & Export Specs" description="Current engine defaults">
            <div className="divide-y divide-border/60 text-xs">
              {SPECS.map((row) => (
                <div key={row.area} className="py-2.5 space-y-0.5">
                  <div className="font-bold text-foreground flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />
                    {row.area}
                  </div>
                  <div className="text-[11px] text-muted-foreground pl-5">{row.rule}</div>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="Troubleshooting Actions"
            description="Safe local-only resets"
            actions={<MessageSquare className="h-4 w-4 text-muted-foreground" />}
          >
            <div className="space-y-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={handleResetSlabCache}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Custom Slab Cache
              </Button>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Clears <code className="font-mono text-[10px]">{SLABS_STORAGE_KEY}</code> in this browser without touching your invoices or vendor profiles.
              </p>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}