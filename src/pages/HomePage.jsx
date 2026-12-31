// src/pages/HomePage.jsx
// Executive Fintech landing page with floating nav, interactive GST/EMI preview deck,
// metrics strip, bento feature grid, and sapphire CTA band.
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  FileText,
  Calculator,
  Award,
  BarChart3,
  ShieldCheck,
  Smartphone,
  ArrowRight,
  LogIn,
  ExternalLink,
  CheckCircle2,
  Sparkles,
  Zap,
  Database,
} from "lucide-react";
import { BrandLogo } from "@/components/shared/PagePrimitives";
import ThemeToggle from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const METRICS = [
  { value: "±0.00", label: "GST Paisa Drift", sub: "Exact inclusive split" },
  { value: "60 mo", label: "Max EMI Tenure", sub: "Auto closest rounding" },
  { value: "100%", label: "Local DO Parsing", sub: "Zero forced cloud upload" },
  { value: "Web + APK", label: "Unified Suite", sub: "Desktop & Android ready" },
];

const FEATURES = [
  {
    icon: FileText,
    tone: "bg-primary/10 text-primary border-primary/20",
    title: "DO PDF to GST Invoice",
    desc: "Auto-extract Delivery Order PDFs and issue exact paisa-balanced 18% GST tax invoices with vendor stamps.",
  },
  {
    icon: Calculator,
    tone: "bg-info/10 text-info border-info/20",
    title: "Smart EMI Schedules",
    desc: "Up to 60-month schedules with Auto (Closest) / Floor / Ceil rounding, month-end clamping, and crisp PDF export.",
  },
  {
    icon: BarChart3,
    tone: "bg-success/10 text-success border-success/20",
    title: "Analytics & Excel Exports",
    desc: "Daily trends, brand, vendor, and add-on breakdowns, repeat customer history, and formula-safe Excel reports.",
  },
  {
    icon: Award,
    tone: "bg-warning/15 text-amber-600 dark:text-amber-300 border-warning/25",
    title: "Incentive Slab Simulator",
    desc: "Contiguous gap-free slabs track Mobile RPC, CD RPC, Disbursal tiers, and CS penetration boosters live.",
  },
  {
    icon: ShieldCheck,
    tone: "bg-primary/10 text-primary border-primary/20",
    title: "2FA & Tenant Isolation",
    desc: "6-digit security PIN gate across every protected view, role-guarded admin console, and validated uploads.",
  },
  {
    icon: Database,
    tone: "bg-info/10 text-info border-info/20",
    title: "Ultra-Low Cloud Usage",
    desc: "IndexedDB-first caching, delta sync pulls, compressed WebP stamps, and optional DO archiving slash usage.",
  },
];

export default function HomePage() {
  const [previewTab, setPreviewTab] = useState("gst");

  return (
    <div className="min-h-dvh flex flex-col bg-transparent text-foreground pb-safe">
      {/* Floating Frosted Header */}
      <header className="sticky top-0 z-30 px-3 sm:px-6 pt-3 pt-safe">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between rounded-2xl surface-glass px-3.5 sm:px-5">
          <BrandLogo showSub />
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link to="/emi-calculator">EMI Calc</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link to="/incentive-calculator">Incentives</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="hidden md:inline-flex">
              <Link to="/help">Help</Link>
            </Button>
            <ThemeToggle />
            <Button asChild size="sm" className="px-4">
              <Link to="/login">
                <LogIn className="h-3.5 w-3.5" /> Sign In
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero with Subtle Architectural Dot Grid */}
        <section className="relative overflow-hidden">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-55 [mask-image:radial-gradient(ellipse_at_center,black_45%,transparent_80%)]" />
          <div className="relative mx-auto max-w-6xl px-4 sm:px-6 pt-12 pb-14 sm:pt-20 sm:pb-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6 animate-fade-up">
              <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-card/85 backdrop-blur-md px-3.5 py-1 text-xs font-bold text-primary shadow-soft">
                <Sparkles className="h-3.5 w-3.5" />
                Retail Finance &amp; GST Billing Suite
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-[-0.035em] leading-[1.06] text-foreground">
                Precision invoices,{" "}
                <span className="text-gradient-brand">smart EMI schedules</span> &amp; live incentives.
              </h1>
              <p className="text-sm sm:text-base text-muted-foreground max-w-xl leading-relaxed">
                Built for electronics and mobile retail dealers. Parse Delivery Orders right on your device, compute exact paisa-balanced GST splits, export executive PDFs, and track monthly slab payouts effortlessly.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button asChild size="lg" className="shadow-glow">
                  <Link to="/login">
                    Open Workspace <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="surface-glass">
                  <Link to="/portal">
                    <ExternalLink className="h-4 w-4" /> Customer Portal
                  </Link>
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-muted-foreground pt-2">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-success" /> Exact paisa GST math
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-success" /> Free public calculators
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone className="h-4 w-4 text-info" /> Light &amp; Dark obsidian
                </span>
              </div>
            </div>

            {/* Interactive Floating Fintech Preview Deck */}
            <div className="lg:col-span-5 relative animate-fade-up">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-4 rounded-[32px] bg-gradient-to-tr from-primary/20 via-info/15 to-success/10 blur-2xl opacity-75"
              />
              <div className="relative rounded-3xl surface-glass p-6 shadow-elevated space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="eyebrow text-muted-foreground">Live Engine Preview</p>
                    <p className="text-lg font-extrabold font-mono tracking-tight text-foreground mt-0.5">
                      {previewTab === "gst" ? "Dec26 001" : "₹27,049 ÷ 8"}
                    </p>
                  </div>
                  <div className="inline-flex rounded-xl border border-border/70 bg-muted/60 p-1">
                    <button
                      type="button"
                      onClick={() => setPreviewTab("gst")}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all ${
                        previewTab === "gst"
                          ? "bg-card text-primary shadow-soft"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      GST
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab("emi")}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all ${
                        previewTab === "emi"
                          ? "bg-card text-primary shadow-soft"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      EMI
                    </button>
                  </div>
                </div>

                {previewTab === "gst" ? (
                  <div className="rounded-2xl border border-border/70 bg-muted/45 p-4 space-y-2.5 text-xs font-mono">
                    <div className="flex items-center justify-between pb-1">
                      <span className="font-sans text-muted-foreground font-medium">18% GST-Inclusive</span>
                      <Badge variant="success">Exact Balance</Badge>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-muted-foreground">Taxable Base</span>
                      <span className="font-semibold text-foreground">₹16,949.15</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-muted-foreground">CGST (9%)</span>
                      <span className="font-semibold text-foreground">₹1,525.43</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-muted-foreground">SGST (9%)</span>
                      <span className="font-semibold text-foreground">₹1,525.42</span>
                    </div>
                    <div className="flex justify-between border-t border-border/80 pt-2.5 text-sm font-extrabold">
                      <span className="font-sans text-foreground">Grand Total</span>
                      <span className="text-primary">₹20,000.00</span>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-border/70 bg-muted/45 p-4 space-y-2.5 text-xs font-mono">
                    <div className="flex items-center justify-between pb-1">
                      <span className="font-sans text-muted-foreground font-medium">Auto (Closest) Split</span>
                      <Badge variant="info">Min Gap ₹1</Badge>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-muted-foreground">Base Loan + Add-ons</span>
                      <span className="font-semibold text-foreground">₹27,049</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-muted-foreground">EMIs 1 to 7 (Equal)</span>
                      <span className="font-semibold text-foreground">7 × ₹3,381</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-muted-foreground">Last EMI (8th)</span>
                      <span className="font-semibold text-success">₹3,382</span>
                    </div>
                    <div className="flex justify-between border-t border-border/80 pt-2.5 text-sm font-extrabold">
                      <span className="font-sans text-foreground">Total Payable</span>
                      <span className="text-primary">₹27,049</span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <Link
                    to="/emi-calculator"
                    className="group rounded-2xl border border-border/80 bg-card/85 p-3.5 hover:border-primary/45 hover:bg-primary/5 transition-all"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <Calculator className="h-4 w-4 text-primary" />
                      <ArrowRight className="h-3 w-3 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                    </div>
                    <div className="text-xs font-bold text-foreground">EMI Calculator</div>
                    <div className="text-[11px] text-muted-foreground">Launch free tool</div>
                  </Link>
                  <Link
                    to="/incentive-calculator"
                    className="group rounded-2xl border border-border/80 bg-card/85 p-3.5 hover:border-success/45 hover:bg-success/5 transition-all"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <Award className="h-4 w-4 text-success" />
                      <ArrowRight className="h-3 w-3 text-muted-foreground group-hover:text-success group-hover:translate-x-0.5 transition-all" />
                    </div>
                    <div className="text-xs font-bold text-foreground">Incentive Sim</div>
                    <div className="text-[11px] text-muted-foreground">Simulate payouts</div>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Executive Metrics Strip */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pb-12">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {METRICS.map((m) => (
              <div key={m.label} className="rounded-2xl surface-card p-4 sm:p-5 text-center sm:text-left">
                <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gradient-brand num">
                  {m.value}
                </div>
                <div className="text-xs font-bold text-foreground mt-1">{m.label}</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">{m.sub}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Bento Feature Grid */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 py-10 space-y-8">
          <div className="text-center space-y-2 max-w-xl mx-auto">
            <p className="eyebrow text-primary">Core Platform</p>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-[-0.03em] text-foreground">
              Everything dealers need daily
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Engineered for high-speed mobile entry at the counter and razor-sharp reporting on desktop.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className="rounded-2xl surface-card surface-card-interactive p-5 space-y-3"
                >
                  <span
                    className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${f.tone}`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="text-sm font-bold text-foreground tracking-tight">{f.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Sapphire Executive CTA Banner */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-6 pb-16">
          <div className="hero-sapphire rounded-3xl p-7 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/20 px-3 py-1 text-[11px] font-bold text-white">
                <Zap className="h-3.5 w-3.5 text-sky-300" /> Ready for daily counter billing
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-[-0.03em] text-white">
                Move from messy spreadsheets to one exact workspace.
              </h2>
              <p className="text-xs sm:text-sm text-white/80 leading-relaxed">
                Sign in to sync invoices across devices with low cloud egress and instant PDF exports.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Button
                asChild
                size="lg"
                className="bg-white text-slate-900 hover:bg-white/95 shadow-lg from-white to-white"
              >
                <Link to="/login">
                  Get Started <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white hover:border-white/40"
              >
                <Link to="/help">Explore FAQ</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border/60 bg-card/55 backdrop-blur-md">
        <div className="mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 max-w-6xl px-4 py-5 sm:px-6 text-xs text-muted-foreground">
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <span className="text-border">|</span>
            <span>&copy; {new Date().getFullYear()} CM Invoice</span>
          </div>
          <div className="flex flex-wrap items-center gap-4 font-semibold">
            <Link to="/help" className="hover:text-primary transition-colors">Help &amp; FAQ</Link>
            <Link to="/privacypolicy" className="hover:text-primary transition-colors">Privacy Policy</Link>
            <Link to="/termsofservice" className="hover:text-primary transition-colors">Terms of Service</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
