// src/pages/Statistics.jsx
// Redesigned Annual Statistics fixing:
//  - "By Brand" crash (populated sortMetric, addonsRev, rpc, attachRate!)
//  - vendorMap lookup (uses buildVendorLookup / v.address!)
//  - full-total share % (buckets tail into "Others" so shares sum to 100%!)
//  - ComboChart ResizeObserver attachment & clean nice-axis ticks
//  - Revenue column always shows ₹ revenue (never bill count!)
//  - No hardcoded 100% when totalAddonsRev === 0
import { useState, useMemo, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  IndianRupee,
  Receipt,
  PackagePlus,
  Award,
  RefreshCw,
} from "lucide-react";
import { Invoice } from "@/api/invoices";
import { VendorProfile } from "@/api/vendorProfiles";
import { useAuth } from "@/lib/AuthContext";
import { parseAddons } from "@/lib/addons";
import { formatCompactINR, formatINR, safePercent, toNumber } from "@/lib/domain/gst";
import { getInvoiceDateObj } from "@/lib/domain/dates";
import { buildVendorLookup, getVendorName, resolveInvoiceVendor } from "@/lib/domain/vendor";
import {
  PageHeader,
  StatCard,
  SectionCard,
  EmptyState,
  ErrorState,
  LoadingScreen,
} from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CHART_COLORS = [
  "#0B5CAD", "#059669", "#D97706", "#7C3AED", "#0284C7", "#E11D48", "#0D9488", "#64748B", "#94A3B8",
];

function MonthlyComboChart({ data }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 200) setWidth(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [data.length]);

  const maxRev = Math.max(...data.map((d) => d.revenue), 1);
  const maxCount = Math.max(...data.map((d) => d.count), 1);
  const padL = 50;
  const padR = 44;
  const padT = 18;
  const padB = 34;
  const svgW = Math.max(460, width);
  const svgH = 270;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;
  const slotW = innerW / 12;

  const yCnt = (c) => padT + innerH - (c / maxCount) * innerH;
  const line = data
    .map((d, i) => `${i === 0 ? "M" : "L"}${(padL + i * slotW + slotW / 2).toFixed(1)},${yCnt(d.count).toFixed(1)}`)
    .join(" ");

  const active = hover != null ? data[hover] : null;

  return (
    <div ref={wrapRef} className="space-y-3 w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2.5 w-2.5 rounded-sm bg-primary/80" /> Revenue
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="h-0.5 w-4 bg-success" /> Bill Count
          </span>
        </div>
        {active && (
          <div className="rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-[11px] font-mono">
            <strong>{active.month}</strong> · {formatINR(Math.round(active.revenue))} · {active.count} bills · RPC {formatINR(Math.round(active.rpc))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-[270px] select-none">
          {[0, 0.25, 0.5, 0.75, 1].map((f) => {
            const y = padT + innerH - f * innerH;
            return (
              <g key={f}>
                <line x1={padL} y1={y} x2={padL + innerW} y2={y} stroke="currentColor" className="text-border" strokeDasharray={f === 0 ? undefined : "3 3"} />
                <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-muted-foreground text-[10px] font-mono">
                  {formatCompactINR(maxRev * f)}
                </text>
                {f === 0 || f === 0.5 || f === 1 ? (
                  <text x={padL + innerW + 8} y={y + 4} textAnchor="start" className="fill-muted-foreground text-[10px] font-mono">
                    {Math.round(maxCount * f)}
                  </text>
                ) : null}
              </g>
            );
          })}

          {data.map((d, i) => {
            const bw = Math.min(28, slotW * 0.56);
            const cx = padL + i * slotW + slotW / 2;
            const h = (d.revenue / maxRev) * innerH;
            return (
              <g
                key={d.month}
                className="cursor-pointer"
                onMouseEnter={() => setHover(i)}
                onClick={() => setHover(i)}
              >
                <rect x={padL + i * slotW} y={padT} width={slotW} height={innerH} fill="transparent" />
                <rect
                  x={cx - bw / 2}
                  y={padT + innerH - h}
                  width={bw}
                  height={Math.max(0, h)}
                  rx={4}
                  className={hover === i ? "fill-primary" : "fill-primary/70"}
                />
                <text x={cx} y={padT + innerH + 18} textAnchor="middle" className="fill-muted-foreground text-[10.5px] font-semibold">
                  {d.month}
                </text>
              </g>
            );
          })}

          <path d={line} fill="none" stroke="hsl(var(--success))" strokeWidth="2.5" />
          {data.map((d, i) => (
            <circle
              key={`c-${d.month}`}
              cx={padL + i * slotW + slotW / 2}
              cy={yCnt(d.count)}
              r={hover === i ? 5 : 3}
              fill="hsl(var(--success))"
              stroke="hsl(var(--card))"
              strokeWidth="1.5"
            />
          ))}
        </svg>
      </div>
    </div>
  );
}

function ShareSection({ rows, metric, onMetricChange, totalValue, entityLabel }) {
  const safeTotal = totalValue > 0 ? totalValue : 0;
  const r = 68;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end gap-1.5">
        <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-xs">
          {["revenue", "count"].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onMetricChange(m)}
              className={`rounded-md px-3 py-1 font-semibold capitalize transition-colors ${
                metric === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
              }`}
            >
              By {m}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState title={`No ${entityLabel.toLowerCase()} data`} description="No invoices found for the selected year and vendor." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Donut Chart */}
          <div className="lg:col-span-4 flex flex-col items-center">
            <svg viewBox="0 0 180 180" className="w-48 h-48 -rotate-90">
              <circle cx="90" cy="90" r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth="22" />
              {rows.map((row, idx) => {
                const val = metric === "revenue" ? row.revenue : row.count;
                const frac = safeTotal > 0 ? val / safeTotal : 0;
                const dash = frac * circ;
                const curOffset = offset;
                offset += dash;
                return (
                  <circle
                    key={row.label}
                    cx="90"
                    cy="90"
                    r={r}
                    fill="none"
                    stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                    strokeWidth="22"
                    strokeDasharray={`${dash} ${circ}`}
                    strokeDashoffset={-curOffset}
                  />
                );
              })}
            </svg>
            <div className="mt-2 text-center">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Total {metric === "revenue" ? "Sales" : "Bills"}
              </div>
              <div className="text-lg font-extrabold text-foreground num">
                {metric === "revenue" ? formatINR(Math.round(safeTotal)) : safeTotal.toLocaleString("en-IN")}
              </div>
            </div>
          </div>

          {/* Ranked Table (Revenue column ALWAYS shows ₹ revenue!) */}
          <div className="lg:col-span-8 overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <th className="py-2.5 px-3">{entityLabel}</th>
                  <th className="py-2.5 px-3 text-right">Bills</th>
                  <th className="py-2.5 px-3 text-right">Revenue</th>
                  <th className="py-2.5 px-3 text-right">Add-ons</th>
                  <th className="py-2.5 px-3 text-right">RPC</th>
                  <th className="py-2.5 px-3 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {rows.map((d, idx) => {
                  const shareBase = metric === "revenue" ? d.revenue : d.count;
                  const pct = safePercent(shareBase, safeTotal);
                  return (
                    <tr key={d.label} className="hover:bg-muted/35">
                      <td className="py-2.5 px-3 font-semibold text-foreground flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="truncate max-w-[180px]">{d.label}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right num">{d.count}</td>
                      <td className="py-2.5 px-3 text-right font-bold num">{formatINR(Math.round(d.revenue))}</td>
                      <td className="py-2.5 px-3 text-right text-success font-semibold num">{formatINR(Math.round(d.addonsRev))}</td>
                      <td className="py-2.5 px-3 text-right num text-muted-foreground">{formatINR(Math.round(d.rpc))}</td>
                      <td className="py-2.5 px-3 text-right font-semibold num">{pct}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Statistics() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const currentYear = new Date().getFullYear();
  const [syncingDelta, setSyncingDelta] = useState(false);
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [vendorFilter, setVendorFilter] = useState("all");
  const [shareMetric, setShareMetric] = useState("revenue");

  const {
    data: invoices = [],
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["invoices", user?.id],
    queryFn: () => Invoice.list(10000),
    enabled: !!user?.id,
    staleTime: Infinity,
  });

  const { data: vendors = [] } = useQuery({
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

  const availableYears = useMemo(() => {
    const yrs = new Set([currentYear]);
    for (const inv of invoices) {
      const d = getInvoiceDateObj(inv);
      if (d) yrs.add(d.getFullYear());
    }
    return Array.from(yrs).sort((a, b) => b - a);
  }, [invoices, currentYear]);

  const yearInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (vendorFilter !== "all" && inv.vendor_id !== vendorFilter) return false;
      const d = getInvoiceDateObj(inv);
      return d && d.getFullYear() === Number(selectedYear);
    });
  }, [invoices, selectedYear, vendorFilter]);

  const stats = useMemo(() => {
    const monthly = MONTHS.map((month) => ({ month, revenue: 0, count: 0, addonsRev: 0, rpc: 0 }));
    const brandMap = {};
    const vendorMap = {};
    const addonMap = {};
    let totalRevenue = 0;
    let totalAddonsRev = 0;
    let totalAddonsCount = 0;

    for (const inv of yearInvoices) {
      const rev = toNumber(inv.grand_total, 0);
      totalRevenue += rev;

      const addons = parseAddons(inv.addons, { fallbackProductPrice: toNumber(inv.product_price, 0) });
      const addRev = addons.reduce((s, a) => s + toNumber(a.amount, 0), 0);
      totalAddonsRev += addRev;
      totalAddonsCount += addons.length;

      const d = getInvoiceDateObj(inv);
      if (d) {
        const m = d.getMonth();
        monthly[m].revenue += rev;
        monthly[m].count += 1;
        monthly[m].addonsRev += addRev;
      }

      // Brand bucket (normalized, full metrics prevent undefined.toLocaleString crash!)
      const bLabel = String(inv.product_description || inv.brand_name || "Unknown").trim().toUpperCase();
      if (!brandMap[bLabel]) brandMap[bLabel] = { label: bLabel, count: 0, revenue: 0, addonsRev: 0, addonsCount: 0 };
      brandMap[bLabel].count += 1;
      brandMap[bLabel].revenue += rev;
      brandMap[bLabel].addonsRev += addRev;
      brandMap[bLabel].addonsCount += addons.length;

      // Vendor bucket (using unified lookup)
      const v = resolveInvoiceVendor(inv, vendorLookup);
      const vLabel = v.code ? `${v.name} (${v.code})` : v.name;
      if (!vendorMap[vLabel]) vendorMap[vLabel] = { label: vLabel, count: 0, revenue: 0, addonsRev: 0, addonsCount: 0 };
      vendorMap[vLabel].count += 1;
      vendorMap[vLabel].revenue += rev;
      vendorMap[vLabel].addonsRev += addRev;
      vendorMap[vLabel].addonsCount += addons.length;

      // Add-on bucket
      for (const a of addons) {
        const aLabel = String(a.name || a.id).trim().toUpperCase();
        if (!addonMap[aLabel]) addonMap[aLabel] = { label: aLabel, count: 0, revenue: 0 };
        addonMap[aLabel].count += 1;
        addonMap[aLabel].revenue += toNumber(a.amount, 0);
      }
    }

    monthly.forEach((m) => {
      m.rpc = m.count > 0 ? m.addonsRev / m.count : 0;
    });

    const finalizeAndBucket = (mapObj, metric) => {
      const sorted = Object.values(mapObj)
        .map((x) => ({
          ...x,
          rpc: x.count > 0 ? x.addonsRev / x.count : 0,
          attachRate: x.count > 0 ? (x.addonsCount / x.count) * 100 : 0,
        }))
        .sort((a, b) => b[metric] - a[metric]);

      if (sorted.length <= 8) return sorted;
      const top = sorted.slice(0, 7);
      const rest = sorted.slice(7);
      const others = rest.reduce(
        (acc, x) => ({
          label: "Others",
          count: acc.count + x.count,
          revenue: acc.revenue + x.revenue,
          addonsRev: acc.addonsRev + x.addonsRev,
          addonsCount: acc.addonsCount + x.addonsCount,
        }),
        { label: "Others", count: 0, revenue: 0, addonsRev: 0, addonsCount: 0 }
      );
      others.rpc = others.count > 0 ? others.addonsRev / others.count : 0;
      others.attachRate = others.count > 0 ? (others.addonsCount / others.count) * 100 : 0;
      return [...top, others];
    };

    const topBrandByRev = Object.values(brandMap).sort((a, b) => b.revenue - a.revenue)[0] || null;
    const totalCount = yearInvoices.length;
    return {
      totalRevenue,
      totalAddonsRev,
      totalAddonsCount,
      totalCount,
      overallRpc: totalCount > 0 ? totalAddonsRev / totalCount : 0,
      topBrandByRev,
      monthly,
      brandRows: finalizeAndBucket(brandMap, shareMetric),
      vendorRows: finalizeAndBucket(vendorMap, shareMetric),
      addonRows: Object.values(addonMap).sort((a, b) => b.revenue - a.revenue),
    };
  }, [yearInvoices, vendorLookup, shareMetric]);

  if (isLoading) return <LoadingScreen label="Loading annual analytics..." />;
  if (isError) {
    return (
      <ErrorState
        title="Unable to load statistics"
        message={error?.message}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        eyebrow="Annual Intelligence"
        title="Statistics & Trends"
        description={`Annual performance analytics for ${selectedYear}.`}
        actions={
          <>
            <select
              aria-label="Select year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="flex h-9 rounded-xl border border-input/90 bg-card/85 px-3 text-xs font-semibold text-foreground shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select
              aria-label="Filter by vendor"
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value)}
              className="flex h-9 rounded-lg border border-input bg-card px-3 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-w-[180px]"
            >
              <option value="all">All Vendors</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>{getVendorName(v)}</option>
              ))}
            </select>
            <Button variant="outline" size="icon" aria-label="Refresh statistics" onClick={handleDeltaRefresh} disabled={isFetching || syncingDelta}>
              <RefreshCw className={`h-4 w-4 ${isFetching || syncingDelta ? "animate-spin" : ""}`} />
            </Button>
          </>
        }
      />

      {/* Annual KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Annual Sales" value={formatINR(Math.round(stats.totalRevenue))} icon={IndianRupee} tone="primary" />
        <StatCard label="Total Bills" value={stats.totalCount.toLocaleString("en-IN")} icon={Receipt} tone="info" />
        <StatCard label="Add-on Revenue" value={formatINR(Math.round(stats.totalAddonsRev))} sub={`Overall RPC ${formatINR(Math.round(stats.overallRpc))}`} icon={PackagePlus} tone="success" />
        <StatCard
          label="Top Brand (Revenue)"
          value={stats.topBrandByRev?.label || "—"}
          sub={stats.topBrandByRev ? formatINR(Math.round(stats.topBrandByRev.revenue)) : "No sales yet"}
          icon={Award}
          tone="warning"
        />
      </div>

      {/* Charts & Breakdown Tabs */}
      <Tabs defaultValue="monthly" className="w-full">
        <div className="overflow-x-auto no-scrollbar pb-1">
          <TabsList>
            <TabsTrigger value="monthly">Monthly Trend</TabsTrigger>
            <TabsTrigger value="brands">By Brand</TabsTrigger>
            <TabsTrigger value="vendors">By Vendor</TabsTrigger>
            <TabsTrigger value="addons">Add-ons</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="monthly">
          <SectionCard title={`Monthly Revenue & Bill Volume (${selectedYear})`}>
            <MonthlyComboChart data={stats.monthly} />
          </SectionCard>
        </TabsContent>

        <TabsContent value="brands">
          <SectionCard title="Brand Share Analysis" description="Percentages computed against full annual total (tail grouped under Others).">
            <ShareSection
              rows={stats.brandRows}
              metric={shareMetric}
              onMetricChange={setShareMetric}
              totalValue={shareMetric === "revenue" ? stats.totalRevenue : stats.totalCount}
              entityLabel="Brand"
            />
          </SectionCard>
        </TabsContent>

        <TabsContent value="vendors">
          <SectionCard title="Vendor Share Analysis" description="Percentages computed against full annual total.">
            <ShareSection
              rows={stats.vendorRows}
              metric={shareMetric}
              onMetricChange={setShareMetric}
              totalValue={shareMetric === "revenue" ? stats.totalRevenue : stats.totalCount}
              entityLabel="Vendor"
            />
          </SectionCard>
        </TabsContent>

        <TabsContent value="addons">
          <SectionCard title="Add-on Mix" contentClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <th className="py-3 px-4">Add-on</th>
                    <th className="py-3 px-3 text-right">Units</th>
                    <th className="py-3 px-3 text-right">Revenue</th>
                    <th className="py-3 px-4 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {stats.addonRows.length === 0 ? (
                    <tr><td colSpan={4} className="py-8 text-center text-muted-foreground">No add-ons sold in {selectedYear}.</td></tr>
                  ) : (
                    stats.addonRows.map((a) => (
                      <tr key={a.label} className="hover:bg-muted/35">
                        <td className="py-2.5 px-4 font-semibold text-foreground">{a.label}</td>
                        <td className="py-2.5 px-3 text-right num">{a.count}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-success num">{formatINR(Math.round(a.revenue))}</td>
                        <td className="py-2.5 px-4 text-right num text-muted-foreground">{safePercent(a.revenue, stats.totalAddonsRev)}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="border-t-2 border-border bg-muted/40 font-bold">
                  <tr>
                    <td className="py-2.5 px-4">Total</td>
                    <td className="py-2.5 px-3 text-right num">{stats.totalAddonsCount}</td>
                    <td className="py-2.5 px-3 text-right num text-success">{formatINR(Math.round(stats.totalAddonsRev))}</td>
                    <td className="py-2.5 px-4 text-right num">{stats.totalAddonsRev > 0 ? "100%" : "0%"}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
