// src/pages/Customers.jsx
// Redesigned Customers Directory with normalized phone grouping, working "__unknown__" bucket link,
// accurate period-scoped totals, UTF-8 BOM safe CSV export, and keyboard-accessible navigation.
import { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  Download,
  RefreshCw,
  Users,
  Repeat,
  IndianRupee,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  ChevronRight as ArrowIcon,
} from "lucide-react";
import { Invoice } from "@/api/invoices";
import { VendorProfile } from "@/api/vendorProfiles";
import { useAuth } from "@/lib/AuthContext";
import { parseAddons } from "@/lib/addons";
import { formatINR, round2, toNumber } from "@/lib/domain/gst";
import {
  endOfLocalDayMs,
  formatDateIN,
  getInvoiceTimestamp,
  startOfLocalDayMs,
  todayISO,
} from "@/lib/domain/dates";
import { getVendorName, normalizeMobile } from "@/lib/domain/vendor";
import { exportCsv } from "@/lib/domain/exports";
import { FlowCalendarPicker } from "@/components/shared/FlowCalendarPicker";
import {
  PageHeader,
  StatCard,
  EmptyState,
  ErrorState,
  LoadingScreen,
} from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export const UNKNOWN_MOBILE_SLUG = "__unknown__";
const PAGE_SIZE = 20;

export default function Customers() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [syncingDelta, setSyncingDelta] = useState(false);
  const [vendorFilter, setVendorFilter] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortBy, setSortBy] = useState("spent_desc");
  const [page, setPage] = useState(1);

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

  useEffect(() => {
    setPage(1);
  }, [search, vendorFilter, startDate, endDate, sortBy]);

  // Filter invoices FIRST so displayed customer totals strictly match selected vendor & date range
  const periodInvoices = useMemo(() => {
    const fromMs = startDate ? startOfLocalDayMs(startDate) : null;
    const toMs = endDate ? endOfLocalDayMs(endDate) : null;

    return invoices.filter((inv) => {
      if (vendorFilter !== "all" && inv.vendor_id !== vendorFilter) return false;
      if (fromMs !== null || toMs !== null) {
        const ts = getInvoiceTimestamp(inv);
        if (!Number.isFinite(ts)) return false;
        if (fromMs !== null && ts < fromMs) return false;
        if (toMs !== null && ts > toMs) return false;
      }
      return true;
    });
  }, [invoices, vendorFilter, startDate, endDate]);

  const customers = useMemo(() => {
    const map = {};
    for (const inv of periodInvoices) {
      const normalized = normalizeMobile(inv.customer_mobile);
      const key = normalized || UNKNOWN_MOBILE_SLUG;
      const ts = getInvoiceTimestamp(inv);
      const safeTs = Number.isFinite(ts) ? ts : 0;
      const amt = toNumber(inv.grand_total, 0);
      const addRev = parseAddons(inv.addons, { fallbackProductPrice: toNumber(inv.product_price, 0) })
        .reduce((s, a) => s + toNumber(a.amount, 0), 0);

      if (!map[key]) {
        map[key] = {
          key,
          mobile: normalized || "",
          name: String(inv.customer_name || "Unknown").trim(),
          address: String(inv.customer_address || "").trim(),
          totalInvoices: 0,
          totalSpent: 0,
          addonsRev: 0,
          lastTs: safeTs,
          lastDateRaw: inv.invoice_date || inv.created_at || null,
        };
      }
      const c = map[key];
      c.totalInvoices += 1;
      c.totalSpent += amt;
      c.addonsRev += addRev;

      if (safeTs >= c.lastTs) {
        c.lastTs = safeTs;
        c.lastDateRaw = inv.invoice_date || inv.created_at || c.lastDateRaw;
        if (inv.customer_name?.trim()) c.name = inv.customer_name.trim();
        if (inv.customer_address?.trim()) c.address = inv.customer_address.trim();
      } else {
        if (!c.name && inv.customer_name?.trim()) c.name = inv.customer_name.trim();
        if (!c.address && inv.customer_address?.trim()) c.address = inv.customer_address.trim();
      }
    }
    return Object.values(map);
  }, [periodInvoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? customers.filter((c) =>
          [c.name, c.mobile, c.address].filter(Boolean).join(" ").toLowerCase().includes(q)
        )
      : [...customers];

    list.sort((a, b) => {
      if (sortBy === "spent_desc") return b.totalSpent - a.totalSpent;
      if (sortBy === "bills_desc") return b.totalInvoices - a.totalInvoices;
      if (sortBy === "recent") return (b.lastTs || 0) - (a.lastTs || 0);
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [customers, search, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const summary = useMemo(() => {
    const totalRev = filtered.reduce((s, c) => s + c.totalSpent, 0);
    const repeatCount = filtered.filter((c) => c.totalInvoices > 1).length;
    const totalBills = filtered.reduce((s, c) => s + c.totalInvoices, 0);
    return { totalRev, repeatCount, avgTicket: totalBills > 0 ? totalRev / totalBills : 0 };
  }, [filtered]);

  const handleRefresh = async () => {
    setSyncingDelta(true);
    try {
      const [invRows, venRows] = await Promise.all([
        Invoice.list(10000, { delta: true }),
        VendorProfile.list(500, { delta: true }),
      ]);
      queryClient.setQueryData(["invoices", user?.id], invRows);
      queryClient.setQueryData(["vendor-profiles", user?.id], venRows);
      toast.success("Customer directory synced (delta).");
    } catch {
      toast.error("Sync failed. Please check your connection.");
    } finally {
      setSyncingDelta(false);
    }
  };

  const handleExportCsv = async () => {
    if (filtered.length === 0) {
      toast.error("No customers to export.");
      return;
    }
    try {
      await exportCsv({
        headers: ["Customer Name", "Mobile", "Bills", "Total Spent (INR)", "Add-ons (INR)", "Last Purchase", "Address"],
        rows: filtered.map((c) => [
          c.name,
          c.mobile || "No Mobile",
          c.totalInvoices,
          round2(c.totalSpent),
          round2(c.addonsRev),
          formatDateIN(c.lastDateRaw, "yyyy-MM-dd", ""),
          c.address,
        ]),
        fileName: `CM_Customers_${todayISO()}.csv`,
        title: "CM Invoice Customers",
      });
      toast.success("Customer CSV exported.");
    } catch (err) {
      toast.error(err?.message || "CSV export failed.");
    }
  };

  if (isLoading) return <LoadingScreen label="Loading customers..." />;
  if (isError) {
    return (
      <ErrorState title="Unable to load customers" message={error?.message} onRetry={() => refetch()} />
    );
  }

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        eyebrow="Customer Directory"
        title="Customers"
        actions={
          <>
            <Button variant="outline" size="icon" aria-label="Refresh customers" onClick={handleRefresh} disabled={isFetching || syncingDelta}>
              <RefreshCw className={`h-4 w-4 ${isFetching || syncingDelta ? "animate-spin" : ""}`} />
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={filtered.length === 0}>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
          </>
        }
      />

      {/* Filters */}
      <div className="rounded-2xl surface-glass p-3.5 sm:p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="relative md:col-span-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, mobile, address…"
            className="pl-9"
          />
        </div>
        <div className="md:col-span-3">
          <FlowCalendarPicker
            startDate={startDate}
            endDate={endDate}
            onChange={(s, e) => {
              setStartDate(s);
              setEndDate(e);
            }}
            onClear={() => {
              setStartDate("");
              setEndDate("");
            }}
            placeholder="Purchase date"
            className="w-full"
          />
        </div>
        <div className="md:col-span-3">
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

      {pageRows.length === 0 ? (
        <EmptyState icon={Users} title="No customers found" description="Adjust your filters or generate invoices first." />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pageRows.map((c) => {
              const target = `/customer/${encodeURIComponent(c.key)}`;
              return (
                <Link
                  key={c.key}
                  to={target}
                  className="group flex items-center justify-between gap-3 rounded-2xl surface-card surface-card-interactive p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary font-extrabold text-sm">
                      {(c.name[0] || "C").toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-foreground truncate">{c.name}</span>
                        {c.totalInvoices > 1 && <Badge variant="success">Repeat</Badge>}
                      </div>
                      <div className="text-xs font-mono text-muted-foreground">
                        {c.mobile || "No mobile recorded"}
                      </div>
                      <div className="text-[11px] text-muted-foreground num">
                        {c.totalInvoices} bill{c.totalInvoices === 1 ? "" : "s"} · Last {formatDateIN(c.lastDateRaw)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-right">
                    <div>
                      <div className="text-sm font-extrabold text-foreground num">{formatINR(Math.round(c.totalSpent))}</div>
                      {c.addonsRev > 0 && (
                        <div className="text-[11px] text-success font-semibold num">+{formatINR(Math.round(c.addonsRev))} add-ons</div>
                      )}
                    </div>
                    <ArrowIcon className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                </Link>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
            <span className="num">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
            </span>
            <div className="flex items-center gap-2">
              <Button size="xs" variant="outline" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </Button>
              <span className="font-semibold text-foreground num px-2">{safePage} / {totalPages}</span>
              <Button size="xs" variant="outline" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                Next <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
