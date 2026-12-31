// src/pages/Reports.jsx
// Redesigned Reports page fixing vendorMap schema bug, Excel Scheme->scheme_name mapping,
// hardcoded 100% footers, unbounded custom range, DayWiseChart ticks, and Android scoped storage.
import { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import {
  FileSpreadsheet,
  RefreshCw,
  IndianRupee,
  Receipt,
  PackagePlus,
  TrendingUp,
  ArrowUpDown,
  BarChart3,
} from "lucide-react";
import {
  eachDayOfInterval,
  endOfMonth,
  format,
  startOfMonth,
  subMonths,
} from "date-fns";
import { Invoice } from "@/api/invoices";
import { VendorProfile } from "@/api/vendorProfiles";
import { useAuth } from "@/lib/AuthContext";
import { parseAddons } from "@/lib/addons";
import {
  formatCompactINR,
  formatINR,
  round2,
  safePercent,
  toNumber,
} from "@/lib/domain/gst";
import {
  endOfLocalDayMs,
  formatDateIN,
  getInvoiceDateObj,
  getInvoiceTimestamp,
  parseDateLocal,
  startOfLocalDayMs,
  todayISO,
} from "@/lib/domain/dates";
import {
  buildVendorLookup,
  getVendorName,
  resolveInvoiceVendor,
} from "@/lib/domain/vendor";
import { exportFile, sanitizeCsvCell } from "@/lib/domain/exports";
import { FlowCalendarPicker } from "@/components/shared/FlowCalendarPicker";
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
import { toast } from "sonner";

function getNiceCountTicks(maxVal) {
  const max = Math.max(1, Math.ceil(maxVal));
  if (max <= 4) return Array.from({ length: max + 1 }, (_, i) => i);
  const step = Math.ceil(max / 4);
  return [0, step, step * 2, step * 3, step * 4];
}

function DayWiseChart({ days }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  if (!days || days.length === 0) {
    return (
      <EmptyState
        icon={BarChart3}
        title="No daily activity"
        description="No invoices recorded during this date range."
      />
    );
  }

  const maxCount = Math.max(...days.map((d) => d.count), 1);
  const maxRev = Math.max(...days.map((d) => d.revenue), 1);
  const countTicks = getNiceCountTicks(maxCount);
  const topCountTick = countTicks[countTicks.length - 1] || 1;

  const padL = 44;
  const padR = 60;
  const padT = 20;
  const padB = 42;
  const slotW = Math.max(26, Math.min(48, 720 / Math.max(days.length, 1)));
  const innerW = Math.max(300, days.length * slotW);
  const svgW = padL + innerW + padR;
  const svgH = 260;
  const innerH = svgH - padT - padB;

  const xOf = (i) => padL + i * slotW + slotW / 2;
  const yCount = (c) => padT + innerH - (c / topCountTick) * innerH;
  const yRev = (r) => padT + innerH - (r / maxRev) * innerH;
  const labelEvery = days.length > 24 ? 3 : days.length > 14 ? 2 : 1;

  const linePath = days
    .map((d, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yRev(d.revenue).toFixed(1)}`)
    .join(" ");

  const active = hoverIdx != null ? days[hoverIdx] : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2.5 w-2.5 rounded-sm bg-primary/75" /> Invoices (left)
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="h-0.5 w-4 bg-success" /> Revenue (right)
          </span>
        </div>
        {active && (
          <div className="rounded-lg border border-border bg-muted/60 px-2.5 py-1 text-[11px] font-mono">
            <strong>{active.label}</strong> · {active.count} bills · {formatINR(Math.round(active.revenue))} · Add-ons {formatINR(Math.round(active.addonsRev))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto pb-1">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full min-w-[520px] h-[260px] select-none">
          {/* Grid + Left Y ticks */}
          {countTicks.map((t) => {
            const y = yCount(t);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={padL + innerW} y2={y} stroke="currentColor" className="text-border" strokeDasharray={t === 0 ? undefined : "3 3"} />
                <text x={padL - 8} y={y + 4} textAnchor="end" className="fill-muted-foreground text-[10px] font-mono">
                  {t}
                </text>
              </g>
            );
          })}

          {/* Right Y ticks */}
          {[0, 0.5, 1].map((f) => {
            const val = maxRev * f;
            const y = padT + innerH - f * innerH;
            return (
              <text key={f} x={padL + innerW + 8} y={y + 4} textAnchor="start" className="fill-muted-foreground text-[10px] font-mono">
                {formatCompactINR(val)}
              </text>
            );
          })}

          {/* Bars */}
          {days.map((d, i) => {
            const barW = Math.min(20, slotW * 0.58);
            const h = (d.count / topCountTick) * innerH;
            const x = xOf(i) - barW / 2;
            const y = padT + innerH - h;
            return (
              <g
                key={d.key}
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(i)}
                onClick={() => setHoverIdx(i)}
              >
                <rect
                  x={xOf(i) - slotW / 2}
                  y={padT}
                  width={slotW}
                  height={innerH}
                  fill="transparent"
                />
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={Math.max(0, h)}
                  rx={3}
                  className={hoverIdx === i ? "fill-primary" : "fill-primary/70"}
                />
                {i % labelEvery === 0 && (
                  <text
                    x={xOf(i)}
                    y={padT + innerH + 18}
                    textAnchor="middle"
                    className="fill-muted-foreground text-[9.5px] font-mono"
                  >
                    {d.shortLabel}
                  </text>
                )}
              </g>
            );
          })}

          {/* Revenue line */}
          <path d={linePath} fill="none" stroke="hsl(var(--success))" strokeWidth="2" />
          {days.map((d, i) => (
            <circle
              key={`dot-${d.key}`}
              cx={xOf(i)}
              cy={yRev(d.revenue)}
              r={hoverIdx === i ? 4 : 2.5}
              fill="hsl(var(--success))"
            />
          ))}
        </svg>
      </div>
    </div>
  );
}

export default function Reports() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [preset, setPreset] = useState("this_month");
  const [syncingDelta, setSyncingDelta] = useState(false);
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [vendorFilter, setVendorFilter] = useState("all");
  const [sortCol, setSortCol] = useState("date");
  const [sortDir, setSortDir] = useState("desc");
  const [exporting, setExporting] = useState(false);

  const {
    data: invoices = [],
    isLoading: loadingInv,
    isFetching: fetchingInv,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ["invoices", user?.id],
    queryFn: () => Invoice.list(10000),
    enabled: !!user?.id,
    staleTime: Infinity,
  });

  const { data: vendors = [], isFetching: fetchingVendors } = useQuery({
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
      toast.success("Reports synced (delta).");
    } catch (err) {
      toast.error(err?.message || "Sync failed.");
    } finally {
      setSyncingDelta(false);
    }
  };

  const vendorLookup = useMemo(() => buildVendorLookup(vendors), [vendors]);

  const { startMs, endMs, rangeLabel } = useMemo(() => {
    const now = new Date();
    if (preset === "this_month") {
      return {
        startMs: startOfLocalDayMs(startOfMonth(now)),
        endMs: endOfLocalDayMs(endOfMonth(now)),
        rangeLabel: format(now, "MMMM yyyy"),
      };
    }
    if (preset === "last_month") {
      const prev = subMonths(now, 1);
      return {
        startMs: startOfLocalDayMs(startOfMonth(prev)),
        endMs: endOfLocalDayMs(endOfMonth(prev)),
        rangeLabel: format(prev, "MMMM yyyy"),
      };
    }
    if (preset === "custom" && customStart) {
      const safeEnd = customEnd || customStart;
      const s = parseDateLocal(customStart);
      const e = parseDateLocal(safeEnd);
      if (s && e) {
        return {
          startMs: startOfLocalDayMs(s),
          endMs: endOfLocalDayMs(e),
          rangeLabel: `${format(s, "dd MMM")} – ${format(e, "dd MMM yyyy")}`,
        };
      }
    }
    return { startMs: null, endMs: null, rangeLabel: "All Records" };
  }, [preset, customStart, customEnd]);

  const filtered = useMemo(() => {
    return invoices.filter((inv) => {
      if (vendorFilter !== "all" && inv.vendor_id !== vendorFilter) return false;
      if (startMs !== null || endMs !== null) {
        const ts = getInvoiceTimestamp(inv);
        if (!Number.isFinite(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
      }
      return true;
    });
  }, [invoices, vendorFilter, startMs, endMs]);

  const aggregated = useMemo(() => {
    let totalSales = 0;
    let totalAddonsRev = 0;
    let totalAddonsCount = 0;

    const vendorMap = {};
    const brandMap = {};
    const productMap = {};
    const addonMap = {};
    const dayMap = {};

    for (const inv of filtered) {
      const amt = toNumber(inv.grand_total, 0);
      totalSales += amt;

      const addons = parseAddons(inv.addons, { fallbackProductPrice: toNumber(inv.product_price, 0) });
      const invAddonRev = addons.reduce((s, a) => s + toNumber(a.amount, 0), 0);
      totalAddonsRev += invAddonRev;
      totalAddonsCount += addons.length;

      // Vendor aggregation
      const v = resolveInvoiceVendor(inv, vendorLookup);
      const vKey = v.code || inv.vendor_id || v.name;
      if (!vendorMap[vKey]) vendorMap[vKey] = { key: vKey, code: v.code || "—", name: v.name, count: 0, revenue: 0, addonsRev: 0, addonsCount: 0 };
      vendorMap[vKey].count += 1;
      vendorMap[vKey].revenue += amt;
      vendorMap[vKey].addonsRev += invAddonRev;
      vendorMap[vKey].addonsCount += addons.length;

      // Brand aggregation (trimmed & normalized to avoid "VIVO" vs "Vivo ")
      const rawBrand = String(inv.product_description || inv.brand_name || "Unknown").trim().toUpperCase();
      if (!brandMap[rawBrand]) brandMap[rawBrand] = { key: rawBrand, name: rawBrand, count: 0, revenue: 0, addonsRev: 0 };
      brandMap[rawBrand].count += 1;
      brandMap[rawBrand].revenue += amt;
      brandMap[rawBrand].addonsRev += invAddonRev;

      // Product aggregation
      const rawProd = String(inv.product_model || "Unspecified").trim().toUpperCase();
      if (!productMap[rawProd]) productMap[rawProd] = { key: rawProd, name: rawProd, count: 0, revenue: 0, addonsRev: 0 };
      productMap[rawProd].count += 1;
      productMap[rawProd].revenue += amt;
      productMap[rawProd].addonsRev += invAddonRev;

      // Add-on aggregation
      for (const a of addons) {
        const aKey = String(a.name || a.id).trim().toUpperCase();
        if (!addonMap[aKey]) addonMap[aKey] = { key: aKey, name: aKey, count: 0, revenue: 0 };
        addonMap[aKey].count += 1;
        addonMap[aKey].revenue += toNumber(a.amount, 0);
      }

      // Day bucket
      const d = getInvoiceDateObj(inv);
      if (d) {
        const key = format(d, "yyyy-MM-dd");
        if (!dayMap[key]) dayMap[key] = { key, label: format(d, "dd MMM yyyy"), shortLabel: format(d, "dd/MM"), count: 0, revenue: 0, addonsRev: 0 };
        dayMap[key].count += 1;
        dayMap[key].revenue += amt;
        dayMap[key].addonsRev += invAddonRev;
      }
    }

    // Fill zero-invoice days when bounded range <= 95 days so chart X-axis is uniform
    let daySeries = Object.values(dayMap).sort((a, b) => a.key.localeCompare(b.key));
    if (startMs !== null && endMs !== null && endMs - startMs <= 95 * 86400000) {
      const fullDays = eachDayOfInterval({ start: new Date(startMs), end: new Date(endMs) });
      daySeries = fullDays.map((d) => {
        const key = format(d, "yyyy-MM-dd");
        return dayMap[key] || { key, label: format(d, "dd MMM yyyy"), shortLabel: format(d, "dd/MM"), count: 0, revenue: 0, addonsRev: 0 };
      });
    }

    const totalCount = filtered.length;
    return {
      totalSales: round2(totalSales),
      totalAddonsRev: round2(totalAddonsRev),
      totalAddonsCount,
      totalCount,
      overallRpc: totalCount > 0 ? round2(totalAddonsRev / totalCount) : 0,
      vendorRows: Object.values(vendorMap).sort((a, b) => b.revenue - a.revenue),
      brandRows: Object.values(brandMap).sort((a, b) => b.revenue - a.revenue),
      productRows: Object.values(productMap).sort((a, b) => b.revenue - a.revenue),
      addonRows: Object.values(addonMap).sort((a, b) => b.revenue - a.revenue),
      daySeries,
    };
  }, [filtered, vendorLookup, startMs, endMs]);

  const sortedDetails = useMemo(() => {
    const rows = [...filtered];
    rows.sort((a, b) => {
      let diff = 0;
      if (sortCol === "date") diff = (getInvoiceTimestamp(a) || 0) - (getInvoiceTimestamp(b) || 0);
      else if (sortCol === "amount") diff = toNumber(a.grand_total) - toNumber(b.grand_total);
      else if (sortCol === "customer") diff = String(a.customer_name || "").localeCompare(String(b.customer_name || ""));
      else if (sortCol === "invoice") diff = String(a.invoice_number || "").localeCompare(String(b.invoice_number || ""));
      return sortDir === "asc" ? diff : -diff;
    });
    return rows;
  }, [filtered, sortCol, sortDir]);

  const toggleSort = (col) => {
    if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir("desc");
    }
  };

  const handleExportExcel = async () => {
    if (filtered.length === 0) {
      toast.error("No records to export.");
      return;
    }
    setExporting(true);
    try {
      const wb = XLSX.utils.book_new();

      const overviewData = [
        ["Metric", "Value"],
        ["Report Period", sanitizeCsvCell(rangeLabel)],
        ["Total Invoices", aggregated.totalCount],
        ["Total Sales (₹)", round2(aggregated.totalSales)],
        ["Total Add-on Revenue (₹)", round2(aggregated.totalAddonsRev)],
        ["Total Add-ons Sold", aggregated.totalAddonsCount],
        ["Overall RPC (₹)", round2(aggregated.overallRpc)],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(overviewData), "Overview");

      const vendorSheet = [
        ["Vendor Code", "Vendor Name", "Invoices", "Sales (₹)", "Share (%)", "Add-ons Rev (₹)", "RPC (₹)"],
        ...aggregated.vendorRows.map((v) => [
          sanitizeCsvCell(v.code),
          sanitizeCsvCell(v.name),
          v.count,
          round2(v.revenue),
          safePercent(v.revenue, aggregated.totalSales),
          round2(v.addonsRev),
          v.count > 0 ? round2(v.addonsRev / v.count) : 0,
        ]),
        [
          "TOTAL",
          "",
          aggregated.totalCount,
          round2(aggregated.totalSales),
          aggregated.totalSales > 0 ? 100 : 0,
          round2(aggregated.totalAddonsRev),
          aggregated.overallRpc,
        ],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(vendorSheet), "By Vendor");

      const detailSheet = [
        [
          "Invoice No.", "Date", "DO / App ID", "Mode", "Scheme", "Tenure",
          "Vendor Code", "Vendor Name", "Customer", "Mobile", "Brand", "Model",
          "IMEI / Serial", "Taxable (₹)", "CGST (₹)", "SGST (₹)", "Grand Total (₹)",
          "Add-ons", "Add-on Rev (₹)",
        ],
        ...sortedDetails.map((inv) => {
          const v = resolveInvoiceVendor(inv, vendorLookup);
          const addons = parseAddons(inv.addons, { fallbackProductPrice: toNumber(inv.product_price, 0) });
          const addRev = round2(addons.reduce((s, a) => s + toNumber(a.amount, 0), 0));
          return [
            sanitizeCsvCell(inv.invoice_number),
            sanitizeCsvCell(formatDateIN(inv.invoice_date || inv.created_at, "yyyy-MM-dd", "")),
            sanitizeCsvCell(inv.delivery_order_number || ""),
            sanitizeCsvCell(inv.mode || ""),
            // FIXED: exports scheme_name (not inv.mode!)
            sanitizeCsvCell(inv.scheme_name || ""),
            inv.tenure ?? "",
            sanitizeCsvCell(v.code || ""),
            sanitizeCsvCell(v.name),
            sanitizeCsvCell(inv.customer_name || ""),
            sanitizeCsvCell(inv.customer_mobile || ""),
            sanitizeCsvCell(inv.product_description || inv.brand_name || ""),
            sanitizeCsvCell(inv.product_model || ""),
            sanitizeCsvCell(inv.imei_serial || ""),
            round2(inv.rate),
            round2(inv.cgst),
            round2(inv.sgst),
            round2(inv.grand_total),
            sanitizeCsvCell(addons.map((a) => a.name).join(", ")),
            addRev,
          ];
        }),
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detailSheet), "Details");

      const wbOut = XLSX.write(wb, { bookType: "xlsx", type: "array" });
      const blob = new Blob([wbOut], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      await exportFile({
        blob,
        fileName: `CM_Invoice_Report_${todayISO()}.xlsx`,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        title: `CM Invoice Report (${rangeLabel})`,
      });
      toast.success("Excel report exported.");
    } catch (err) {
      toast.error(err?.message || "Excel export failed.");
    } finally {
      setExporting(false);
    }
  };

  if (loadingInv) return <LoadingScreen label="Compiling report data..." />;
  if (isError) {
    return (
      <ErrorState
        title="Unable to load reports"
        message={error?.message}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        eyebrow="Analytics & Exports"
        title="Reports & Exports"
        description={`Showing ${rangeLabel} (${aggregated.totalCount} invoices).`}
        actions={
          <>
            <Button variant="outline" size="icon" aria-label="Refresh reports" onClick={handleDeltaRefresh} disabled={fetchingInv || fetchingVendors || syncingDelta}>
              <RefreshCw className={`h-4 w-4 ${fetchingInv || fetchingVendors || syncingDelta ? "animate-spin" : ""}`} />
            </Button>
            <Button size="md" onClick={handleExportExcel} disabled={exporting || filtered.length === 0}>
              <FileSpreadsheet className="h-4 w-4" />
              {exporting ? "Exporting…" : "Export Excel"}
            </Button>
          </>
        }
      />

      {/* Unified Filter Bar */}
      <div className="rounded-2xl surface-glass p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "this_month", label: "This Month" },
            { id: "last_month", label: "Last Month" },
            { id: "all", label: "All Time" },
            { id: "custom", label: "Custom" },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                preset === p.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-muted/70 text-muted-foreground hover:text-foreground"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === "custom" && (
          <FlowCalendarPicker
            startDate={customStart}
            endDate={customEnd}
            maxDays={92}
            onChange={(s, e) => {
              setCustomStart(s);
              setCustomEnd(e);
            }}
            onClear={() => {
              setCustomStart("");
              setCustomEnd("");
            }}
            placeholder="Pick range (max 3 mo)"
          />
        )}

        <div className="lg:ml-auto w-full lg:w-56">
          <select
            aria-label="Filter by vendor"
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            className="flex h-10 w-full rounded-lg border border-input bg-card px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">All Vendors</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>{getVendorName(v)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Total Sales" value={formatINR(Math.round(aggregated.totalSales))} icon={IndianRupee} tone="primary" />
        <StatCard label="Invoices" value={aggregated.totalCount.toLocaleString("en-IN")} icon={Receipt} tone="info" />
        <StatCard label="Add-on Revenue" value={formatINR(Math.round(aggregated.totalAddonsRev))} sub={`${aggregated.totalAddonsCount} add-ons`} icon={PackagePlus} tone="success" />
        <StatCard label="Overall RPC" value={formatINR(aggregated.overallRpc, { decimals: 2 })} icon={TrendingUp} tone="warning" />
      </div>

      {/* Multi-Tab Analytics */}
      <Tabs defaultValue="overview" className="w-full">
        <div className="overflow-x-auto no-scrollbar pb-1">
          <TabsList>
            <TabsTrigger value="overview">Daily Trend</TabsTrigger>
            <TabsTrigger value="vendors">By Vendor</TabsTrigger>
            <TabsTrigger value="brands">By Brand</TabsTrigger>
            <TabsTrigger value="products">By Product</TabsTrigger>
            <TabsTrigger value="addons">Add-ons</TabsTrigger>
            <TabsTrigger value="details">Line Items</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview">
          <SectionCard title="Daily Sales & Volume Trend" description={rangeLabel}>
            <DayWiseChart days={aggregated.daySeries} />
          </SectionCard>
        </TabsContent>

        <TabsContent value="vendors">
          <SectionCard title="Vendor Breakdown" contentClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <th className="py-3 px-4">Code</th>
                    <th className="py-3 px-3">Vendor</th>
                    <th className="py-3 px-3 text-right">Bills</th>
                    <th className="py-3 px-3 text-right">Sales</th>
                    <th className="py-3 px-3 text-right">Share</th>
                    <th className="py-3 px-4 text-right">Add-ons Rev</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {aggregated.vendorRows.map((v) => (
                    <tr key={v.key} className="hover:bg-muted/35">
                      <td className="py-2.5 px-4 font-mono font-semibold text-muted-foreground">{v.code}</td>
                      <td className="py-2.5 px-3 font-semibold text-foreground">{v.name}</td>
                      <td className="py-2.5 px-3 text-right num">{v.count}</td>
                      <td className="py-2.5 px-3 text-right font-bold num">{formatINR(Math.round(v.revenue))}</td>
                      <td className="py-2.5 px-3 text-right num text-muted-foreground">{safePercent(v.revenue, aggregated.totalSales)}%</td>
                      <td className="py-2.5 px-4 text-right font-semibold text-success num">{formatINR(Math.round(v.addonsRev))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-border bg-muted/40 font-bold">
                  <tr>
                    <td className="py-2.5 px-4" colSpan={2}>Total</td>
                    <td className="py-2.5 px-3 text-right num">{aggregated.totalCount}</td>
                    <td className="py-2.5 px-3 text-right num">{formatINR(Math.round(aggregated.totalSales))}</td>
                    <td className="py-2.5 px-3 text-right num">{aggregated.totalSales > 0 ? "100%" : "0%"}</td>
                    <td className="py-2.5 px-4 text-right num text-success">{formatINR(Math.round(aggregated.totalAddonsRev))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </SectionCard>
        </TabsContent>

        <TabsContent value="brands">
          <SectionCard title="Brand Breakdown" contentClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <th className="py-3 px-4">Brand / Category</th>
                    <th className="py-3 px-3 text-right">Bills</th>
                    <th className="py-3 px-3 text-right">Sales</th>
                    <th className="py-3 px-3 text-right">Share</th>
                    <th className="py-3 px-4 text-right">Add-ons Rev</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {aggregated.brandRows.map((b) => (
                    <tr key={b.key} className="hover:bg-muted/35">
                      <td className="py-2.5 px-4 font-semibold text-foreground">{b.name}</td>
                      <td className="py-2.5 px-3 text-right num">{b.count}</td>
                      <td className="py-2.5 px-3 text-right font-bold num">{formatINR(Math.round(b.revenue))}</td>
                      <td className="py-2.5 px-3 text-right num text-muted-foreground">{safePercent(b.revenue, aggregated.totalSales)}%</td>
                      <td className="py-2.5 px-4 text-right font-semibold text-success num">{formatINR(Math.round(b.addonsRev))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </TabsContent>

        <TabsContent value="products">
          <SectionCard title="Product Breakdown" contentClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <th className="py-3 px-4">Model</th>
                    <th className="py-3 px-3 text-right">Units</th>
                    <th className="py-3 px-3 text-right">Sales</th>
                    <th className="py-3 px-4 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {aggregated.productRows.map((p) => (
                    <tr key={p.key} className="hover:bg-muted/35">
                      <td className="py-2.5 px-4 font-semibold text-foreground">{p.name}</td>
                      <td className="py-2.5 px-3 text-right num">{p.count}</td>
                      <td className="py-2.5 px-3 text-right font-bold num">{formatINR(Math.round(p.revenue))}</td>
                      <td className="py-2.5 px-4 text-right num text-muted-foreground">{safePercent(p.revenue, aggregated.totalSales)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </TabsContent>

        <TabsContent value="addons">
          <SectionCard title="Add-ons Summary" contentClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <th className="py-3 px-4">Add-on Plan</th>
                    <th className="py-3 px-3 text-right">Units Sold</th>
                    <th className="py-3 px-3 text-right">Revenue</th>
                    <th className="py-3 px-4 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {aggregated.addonRows.length === 0 ? (
                    <tr><td colSpan={4} className="py-8 text-center text-muted-foreground">No add-ons sold in this period.</td></tr>
                  ) : (
                    aggregated.addonRows.map((a) => (
                      <tr key={a.key} className="hover:bg-muted/35">
                        <td className="py-2.5 px-4 font-semibold text-foreground">{a.name}</td>
                        <td className="py-2.5 px-3 text-right num">{a.count}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-success num">{formatINR(Math.round(a.revenue))}</td>
                        <td className="py-2.5 px-4 text-right num text-muted-foreground">{safePercent(a.revenue, aggregated.totalAddonsRev)}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="border-t-2 border-border bg-muted/40 font-bold">
                  <tr>
                    <td className="py-2.5 px-4">Total</td>
                    <td className="py-2.5 px-3 text-right num">{aggregated.totalAddonsCount}</td>
                    <td className="py-2.5 px-3 text-right num text-success">{formatINR(Math.round(aggregated.totalAddonsRev))}</td>
                    <td className="py-2.5 px-4 text-right num">{aggregated.totalAddonsRev > 0 ? "100%" : "0%"}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </SectionCard>
        </TabsContent>

        <TabsContent value="details">
          <SectionCard title="Invoice Line Items" contentClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    {[
                      { id: "invoice", label: "Invoice" },
                      { id: "date", label: "Date" },
                      { id: "customer", label: "Customer" },
                    ].map((h) => (
                      <th key={h.id} className="py-3 px-3" aria-sort={sortCol === h.id ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
                        <button type="button" onClick={() => toggleSort(h.id)} className="inline-flex items-center gap-1 hover:text-foreground">
                          {h.label} <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                    ))}
                    <th className="py-3 px-3">Product</th>
                    <th className="py-3 px-3">Scheme</th>
                    <th className="py-3 px-4 text-right" aria-sort={sortCol === "amount" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
                      <button type="button" onClick={() => toggleSort("amount")} className="inline-flex items-center gap-1 hover:text-foreground">
                        Amount <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {sortedDetails.map((inv) => (
                    <tr key={inv.id} className="hover:bg-muted/35">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <Link to={`/invoice/${inv.id}`} className="font-mono font-bold text-primary hover:underline">
                          {inv.invoice_number}
                        </Link>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap num text-muted-foreground">{formatDateIN(inv.invoice_date || inv.created_at)}</td>
                      <td className="py-2.5 px-3 font-semibold text-foreground">{inv.customer_name}</td>
                      <td className="py-2.5 px-3 text-muted-foreground truncate max-w-[180px]">{inv.product_model || inv.product_description || "—"}</td>
                      <td className="py-2.5 px-3 font-mono text-muted-foreground">{inv.scheme_name || "—"}</td>
                      <td className="py-2.5 px-4 text-right font-bold num">{formatINR(toNumber(inv.grand_total), { maxDecimals: 2 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  );
}
