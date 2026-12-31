// src/pages/Dashboard.jsx
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  FilePlus2,
  Receipt,
  IndianRupee,
  PackagePlus,
  TrendingUp,
  RefreshCw,
  ArrowRight,
  Store,
  Calculator,
  FileBarChart2,
} from "lucide-react";
import { startOfMonth, endOfMonth, subMonths, isWithinInterval } from "date-fns";
import { Invoice } from "@/api/invoices";
import { VendorProfile } from "@/api/vendorProfiles";
import { useAuth } from "@/lib/AuthContext";
import { parseAddons } from "@/lib/addons";
import { formatINR, toNumber } from "@/lib/domain/gst";
import { formatDateIN, getInvoiceDateObj, getInvoiceTimestamp } from "@/lib/domain/dates";
import { buildVendorLookup, resolveInvoiceVendor } from "@/lib/domain/vendor";
import IncentiveBanner from "@/components/dashboard/IncentiveBanner";
import {
  PageHeader,
  StatCard,
  SectionCard,
  EmptyState,
  ErrorState,
  LoadingScreen,
} from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const PERIODS = [
  { id: "this_month", label: "This Month" },
  { id: "last_month", label: "Last Month" },
  { id: "all", label: "All Time" },
];

export default function Dashboard() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState("this_month");
  const [syncingDelta, setSyncingDelta] = useState(false);

  const {
    data: invoices = [],
    isLoading: loadingInv,
    isFetching: fetchingInv,
    isError: errorInv,
    error: invError,
    refetch: refetchInv,
  } = useQuery({
    queryKey: ["invoices", user?.id],
    queryFn: () => Invoice.list(10000),
    enabled: !!user?.id,
    staleTime: Infinity,
  });

  const {
    data: vendors = [],
    isLoading: loadingVendors,
    isFetching: fetchingVendors,
    refetch: refetchVendors,
  } = useQuery({
    queryKey: ["vendor-profiles", user?.id],
    queryFn: () => VendorProfile.list(500),
    enabled: !!user?.id,
    staleTime: Infinity,
  });

  const handleDeltaRefresh = async () => {
    setSyncingDelta(true);
    try {
      const [invRows, venRows] = await Promise.all([
        Invoice.list(10000, { delta: true }),
        VendorProfile.list(500, { delta: true }),
      ]);
      queryClient.setQueryData(["invoices", user?.id], invRows);
      queryClient.setQueryData(["vendor-profiles", user?.id], venRows);
    } finally {
      setSyncingDelta(false);
    }
  };

  const vendorLookup = useMemo(() => buildVendorLookup(vendors), [vendors]);

  const filtered = useMemo(() => {
    const now = new Date();
    if (period === "all") return invoices;
    const range =
      period === "this_month"
        ? { start: startOfMonth(now), end: endOfMonth(now) }
        : { start: startOfMonth(subMonths(now, 1)), end: endOfMonth(subMonths(now, 1)) };

    return invoices.filter((inv) => {
      const d = getInvoiceDateObj(inv);
      if (!d) return false;
      return isWithinInterval(d, range);
    });
  }, [invoices, period]);

  const metrics = useMemo(() => {
    let sales = 0;
    let addonsRev = 0;
    let addonsCount = 0;
    const addonBuckets = {};

    for (const inv of filtered) {
      sales += toNumber(inv?.grand_total, 0);
      const list = parseAddons(inv?.addons, { fallbackProductPrice: toNumber(inv?.product_price, 0) });
      addonsCount += list.length;
      for (const a of list) {
        const amt = toNumber(a.amount, 0);
        addonsRev += amt;
        const key = a.name || a.id;
        if (!addonBuckets[key]) addonBuckets[key] = { name: key, count: 0, revenue: 0 };
        addonBuckets[key].count += 1;
        addonBuckets[key].revenue += amt;
      }
    }

    const count = filtered.length;
    const overallRpc = count > 0 ? addonsRev / count : 0;
    const csPct = count > 0 ? (addonsCount / count) * 100 : 0;
    const avgTicket = count > 0 ? sales / count : 0;
    const topAddons = Object.values(addonBuckets).sort((a, b) => b.revenue - a.revenue);
    return { sales, addonsRev, addonsCount, count, overallRpc, csPct, avgTicket, topAddons };
  }, [filtered]);

  // Sort strictly by invoice_date DESC (never created_at!)
  const recentInvoices = useMemo(() => {
    return [...filtered]
      .sort((a, b) => {
        const ta = getInvoiceTimestamp(a);
        const tb = getInvoiceTimestamp(b);
        return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
      })
      .slice(0, 8);
  }, [filtered]);

  const periodLabel = PERIODS.find((p) => p.id === period)?.label || "This Month";
  const displayName = user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Merchant";
  const isRefreshing = fetchingInv || fetchingVendors || syncingDelta;

  if (loadingInv || loadingVendors) {
    return <LoadingScreen label="Loading dashboard metrics..." />;
  }

  if (errorInv) {
    return (
      <ErrorState
        title="Unable to load dashboard"
        message={invError?.message || "Please check your connection and try again."}
        onRetry={() => {
          refetchInv();
          refetchVendors();
        }}
      />
    );
  }

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        title={`Welcome back, ${displayName}`}
        actions={
          <>
            <div className="inline-flex rounded-lg border border-border/80 bg-card/80 backdrop-blur-md p-0.5 shadow-soft">
              {PERIODS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriod(p.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-all ${
                    period === p.id
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <Button
              variant="outline"
              size="icon"
              aria-label="Refresh dashboard"
              onClick={handleDeltaRefresh}
              disabled={isRefreshing}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            </Button>
            <Button asChild size="md" className="shadow-glow">
              <Link to="/generate">
                <FilePlus2 className="h-3.5 w-3.5" />
                <span>New Invoice</span>
              </Link>
            </Button>
          </>
        }
      />

      {/* Live Executive Incentive Card — TOP priority */}
      <IncentiveBanner invoices={filtered} periodLabel={periodLabel} />

      {/* Vendor Setup Alert */}
      {vendors.length === 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-warning/40 bg-warning/10 backdrop-blur-sm px-3.5 py-2.5 shadow-soft">
          <div className="flex items-start gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warning/20 text-amber-600 dark:text-amber-300">
              <Store className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-bold text-foreground">Vendor profile setup required</p>
              <p className="text-[11px] text-muted-foreground">
                Add at least one dealer GSTIN and stamp before generating tax invoices.
              </p>
            </div>
          </div>
          <Button asChild size="sm" variant="default">
            <Link to="/settings">Set Up Vendor</Link>
          </Button>
        </div>
      )}

      {/* KPI Bento Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <StatCard
          label="Total Sales"
          value={formatINR(Math.round(metrics.sales))}
          sub={`Avg ticket ${formatINR(Math.round(metrics.avgTicket))}`}
          icon={IndianRupee}
          tone="primary"
        />
        <StatCard
          label="Invoices"
          value={metrics.count.toLocaleString("en-IN")}
          sub={`${periodLabel} billing count`}
          icon={Receipt}
          tone="info"
        />
        <StatCard
          label="Add-on Revenue"
          value={formatINR(Math.round(metrics.addonsRev))}
          sub={`${metrics.addonsCount} add-ons attached`}
          icon={PackagePlus}
          tone="success"
        />
        <StatCard
          label="Overall RPC"
          value={formatINR(metrics.overallRpc, { decimals: 2 })}
          sub={`CS penetration ${metrics.csPct.toFixed(1)}%`}
          icon={TrendingUp}
          tone="warning"
        />
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
        {/* Recent Invoices Ledger */}
        <SectionCard
          title="Recent Invoices"
          className="lg:col-span-2"
          contentClassName="p-0"
          actions={
            <Link
              to="/invoices"
              className="inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary/15 transition-colors"
            >
              View All <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          }
        >
          {recentInvoices.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Receipt}
                title={`No invoices in ${periodLabel}`}
                description="Parse a Delivery Order PDF to create your first exact GST invoice."
                action={
                  <Button asChild size="sm">
                    <Link to="/generate">
                      <FilePlus2 className="h-3.5 w-3.5" /> Create Invoice
                    </Link>
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/65 bg-muted/40 text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                    <th className="py-3 px-4">Invoice</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4 hidden sm:table-cell">Date</th>
                    <th className="py-3 px-4 hidden md:table-cell">Vendor</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/55 text-sm">
                  {recentInvoices.map((inv) => {
                    const vendor = resolveInvoiceVendor(inv, vendorLookup);
                    const addonsCount = parseAddons(inv?.addons, {
                      fallbackProductPrice: toNumber(inv?.product_price, 0),
                    }).length;
                    const initial = (inv.customer_name || "?").trim().charAt(0).toUpperCase();
                    return (
                      <tr key={inv.id} className="group hover:bg-primary/[0.035] transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <Link
                            to={`/invoice/${inv.id}`}
                            className="font-mono text-xs font-bold text-primary hover:underline"
                          >
                            {inv.invoice_number}
                          </Link>
                          {addonsCount > 0 && (
                            <Badge variant="success" className="ml-2 text-[10px]">
                              +{addonsCount}
                            </Badge>
                          )}
                        </td>
                        <td className="py-3 px-4 min-w-[160px]">
                          <div className="flex items-center gap-2.5">
                            <span className="hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-muted border border-border/70 text-[11px] font-extrabold text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary group-hover:border-primary/20 transition-colors">
                              {initial}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground truncate max-w-[170px]">
                                {inv.customer_name}
                              </div>
                              <div className="text-[11px] text-muted-foreground truncate max-w-[170px]">
                                {inv.product_model || inv.product_description || "—"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 hidden sm:table-cell text-xs text-muted-foreground whitespace-nowrap num">
                          {formatDateIN(inv.invoice_date || inv.created_at)}
                        </td>
                        <td className="py-3 px-4 hidden md:table-cell text-xs text-muted-foreground truncate max-w-[150px]">
                          {vendor.name}
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold text-foreground whitespace-nowrap num">
                          {formatINR(toNumber(inv.grand_total, 0), { maxDecimals: 2 })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        {/* Right Column: Add-ons Breakdown & Quick Tools */}
        <div className="space-y-3.5">
          <SectionCard title="Add-on Performance">
            {metrics.topAddons.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No add-ons attached during this period.
              </p>
            ) : (
              <div className="space-y-3.5">
                {metrics.topAddons.map((a) => {
                  const pct = metrics.addonsRev > 0 ? (a.revenue / metrics.addonsRev) * 100 : 0;
                  return (
                    <div key={a.name} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-foreground truncate">{a.name}</span>
                        <span className="font-bold text-foreground num shrink-0">
                          {formatINR(Math.round(a.revenue))}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                            style={{ width: `${Math.max(pct, 3)}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-semibold text-muted-foreground num w-14 text-right">
                          {a.count} · {pct.toFixed(0)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard title="Quick Actions">
            <div className="grid grid-cols-1 gap-2.5">
              {[
                {
                  to: "/emi-calculator",
                  title: "EMI Schedule Generator",
                  sub: "Auto / Floor / Ceil splits",
                  icon: Calculator,
                  tone: "bg-primary/10 text-primary border-primary/20",
                },
                {
                  to: "/reports",
                  title: "Export Excel Report",
                  sub: "Vendor, brand & add-on sheets",
                  icon: FileBarChart2,
                  tone: "bg-info/10 text-info border-info/20",
                },
                {
                  to: "/settings",
                  title: `Manage Vendors (${vendors.length})`,
                  sub: "GSTINs & compressed stamps",
                  icon: Store,
                  tone: "bg-success/10 text-success border-success/20",
                },
              ].map((action) => {
                const Icon = action.icon;
                return (
                  <Link
                    key={action.to}
                    to={action.to}
                    className="group flex items-center gap-3 rounded-xl border border-border/75 bg-muted/35 px-3 py-2.5 hover:border-primary/40 hover:bg-primary/[0.04] transition-all"
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${action.tone}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-foreground truncate">{action.title}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{action.sub}</div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                  </Link>
                );
              })}
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
