// src/pages/InvoiceList.jsx
// Redesigned Invoice List with safe bulk selection, shared FlowCalendarPicker,
// unified add-on pricing (no bogus ₹999!), explicit insurance_eligible save, and pagination clamping.
import { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  Trash2,
  FilePlus2,
  ShieldPlus,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
} from "lucide-react";
import { Invoice, patchInvoiceInCache, removeInvoicesFromCache } from "@/api/invoices";
import { VendorProfile } from "@/api/vendorProfiles";
import { useAuth } from "@/lib/AuthContext";
import {
  ACKO_ID,
  AVAILABLE_ADDONS,
  calculateAckoPlan,
  compileAddonsFromIds,
  parseAddons,
  resolveInvoiceAddons,
} from "@/lib/addons";
import { formatINR, toNumber } from "@/lib/domain/gst";
import {
  endOfLocalDayMs,
  formatDateIN,
  getInvoiceTimestamp,
  startOfLocalDayMs,
} from "@/lib/domain/dates";
import { buildVendorLookup, getVendorCode, getVendorName, resolveInvoiceVendor } from "@/lib/domain/vendor";
import { FlowCalendarPicker } from "@/components/shared/FlowCalendarPicker";
import {
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingScreen,
} from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

const PAGE_SIZE = 20;

export default function InvoiceList() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [vendorFilter, setVendorFilter] = useState("all");
  const [addonFilter, setAddonFilter] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sortBy, setSortBy] = useState("date_desc");
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState(new Set());
  const [confirmDeleteIds, setConfirmDeleteIds] = useState(null);
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [editAddonIds, setEditAddonIds] = useState([]);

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

  const vendorLookup = useMemo(() => buildVendorLookup(vendors), [vendors]);

  const handleDeltaRefresh = async () => {
    try {
      const updated = await Invoice.list(10000, { delta: true });
      queryClient.setQueryData(["invoices", user?.id], updated);
      toast.success("Synced latest changes.");
    } catch (err) {
      toast.error(err?.message || "Sync failed.");
    }
  };

  // Clear selection whenever filters change so hidden bills are NEVER deleted!
  useEffect(() => {
    setSelected(new Set());
    setPage(1);
  }, [search, vendorFilter, addonFilter, startDate, endDate, sortBy]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromMs = startDate ? startOfLocalDayMs(startDate) : null;
    const toMs = endDate ? endOfLocalDayMs(endDate) : null;

    const list = invoices.filter((inv) => {
      const v = resolveInvoiceVendor(inv, vendorLookup);

      if (vendorFilter !== "all") {
        const matchesId = inv.vendor_id === vendorFilter;
        const selectedVendorObj = vendorLookup.byId[vendorFilter];
        const matchesCode = selectedVendorObj && v.code && v.code === getVendorCode(selectedVendorObj);
        if (!matchesId && !matchesCode) return false;
      }

      const addons = parseAddons(inv.addons, { fallbackProductPrice: toNumber(inv.product_price, 0) });
      if (addonFilter === "with" && addons.length === 0) return false;
      if (addonFilter === "without" && addons.length > 0) return false;

      if (fromMs !== null || toMs !== null) {
        const ts = getInvoiceTimestamp(inv);
        // Invalid dates fail range filters cleanly instead of passing through via NaN
        if (!Number.isFinite(ts)) return false;
        if (fromMs !== null && ts < fromMs) return false;
        if (toMs !== null && ts > toMs) return false;
      }

      if (q) {
        const haystack = [
          inv.invoice_number,
          inv.customer_name,
          inv.customer_mobile,
          inv.imei_serial,
          inv.delivery_order_number,
          inv.product_model,
          inv.product_description,
          v.name,
          v.code,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === "amount_desc") return toNumber(b.grand_total) - toNumber(a.grand_total);
      if (sortBy === "amount_asc") return toNumber(a.grand_total) - toNumber(b.grand_total);
      const ta = getInvoiceTimestamp(a);
      const tb = getInvoiceTimestamp(b);
      const safeA = Number.isFinite(ta) ? ta : 0;
      const safeB = Number.isFinite(tb) ? tb : 0;
      return sortBy === "date_asc" ? safeA - safeB : safeB - safeA;
    });

    return list;
  }, [invoices, vendorLookup, search, vendorFilter, addonFilter, startDate, endDate, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const filteredIdSet = useMemo(() => new Set(filtered.map((r) => r.id)), [filtered]);

  const deleteMutation = useMutation({
    mutationFn: async (ids) => {
      const results = await Promise.allSettled(ids.map((id) => Invoice.delete(id)));
      const deletedIds = ids.filter((_, idx) => results[idx].status === "fulfilled");
      const failed = results.length - deletedIds.length;
      if (deletedIds.length === 0) {
        throw new Error(results[0]?.reason?.message || "Failed to delete invoices.");
      }
      return { total: ids.length, deletedIds, failed };
    },
    onSuccess: ({ total, deletedIds, failed }) => {
      // Remove locally: 0 extra Postgres egress!
      removeInvoicesFromCache(queryClient, deletedIds);
      setSelected(new Set());
      setConfirmDeleteIds(null);
      if (failed > 0) {
        toast.warning(`Deleted ${total - failed} of ${total} invoices. ${failed} failed.`);
      } else {
        toast.success(`Deleted ${total} invoice${total > 1 ? "s" : ""}.`);
      }
    },
    onError: (err) => {
      toast.error(err?.message || "Failed to delete invoices.");
    },
  });

  const updateAddonsMutation = useMutation({
    mutationFn: ({ id, addons, insurance_eligible }) =>
      Invoice.update(id, { addons, insurance_eligible }),
    onSuccess: (updatedRow) => {
      // Patch locally: 0 extra Postgres egress!
      patchInvoiceInCache(queryClient, updatedRow);
      setEditingInvoice(null);
      toast.success("Add-ons updated.");
    },
    onError: (err) => {
      toast.error(err?.message || "Failed to update add-ons.");
    },
  });

  const openEditAddons = (inv) => {
    const resolved = resolveInvoiceAddons(inv);
    setEditingInvoice(inv);
    setEditAddonIds(resolved.ids);
  };

  const toggleRow = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allPageSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));
  const toggleAllPage = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageRows.forEach((r) => next.delete(r.id));
      else pageRows.forEach((r) => next.add(r.id));
      return next;
    });
  };

  const visibleSelectedIds = Array.from(selected).filter((id) => filteredIdSet.has(id));
  const editingPrice = toNumber(editingInvoice?.product_price || editingInvoice?.grand_total, 0);
  const editingAcko = calculateAckoPlan(editingPrice);
  const compiledEditAddons = compileAddonsFromIds(editAddonIds, editingPrice);
  const editAddonsTotal = compiledEditAddons.reduce((s, a) => s + toNumber(a.amount, 0), 0);

  if (isLoading) return <LoadingScreen label="Loading invoices..." />;
  if (isError) {
    return (
      <ErrorState
        title="Unable to load invoices"
        message={error?.message || "Check your connection and retry."}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        eyebrow="Billing Ledger"
        title="Invoices"
        description={`${filtered.length.toLocaleString("en-IN")} invoice${filtered.length === 1 ? "" : "s"} matching your current filters.`}
        actions={
          <>
            <Button variant="outline" size="icon" aria-label="Refresh invoices" onClick={handleDeltaRefresh} disabled={isFetching}>
              <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            </Button>
            <Button asChild size="md">
              <Link to="/generate">
                <FilePlus2 className="h-4 w-4" /> New Invoice
              </Link>
            </Button>
          </>
        }
      />

      {/* Compact Filter Toolbar */}
      <div className="rounded-xl surface-glass p-2.5 grid grid-cols-2 md:grid-cols-12 gap-2 items-center">
        <div className="relative col-span-2 md:col-span-4">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bill, customer, mobile, IMEI…"
            className="pl-8"
          />
        </div>

        <div className="col-span-1 md:col-span-2">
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
            placeholder="Date range"
            className="w-full"
          />
        </div>

        <div className="col-span-1 md:col-span-2">
          <select
            aria-label="Filter by vendor"
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            className="flex h-8 w-full rounded-lg border border-input/90 bg-card/85 px-2 text-[11px] font-medium text-foreground shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <option value="all">All Vendors</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>{getVendorName(v)}</option>
            ))}
          </select>
        </div>

        <div className="col-span-1 md:col-span-2">
          <select
            aria-label="Filter by add-ons"
            value={addonFilter}
            onChange={(e) => setAddonFilter(e.target.value)}
            className="flex h-8 w-full rounded-lg border border-input/90 bg-card/85 px-2 text-[11px] font-medium text-foreground shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <option value="all">All Add-ons</option>
            <option value="with">With Add-ons</option>
            <option value="without">No Add-ons</option>
          </select>
        </div>

        <div className="col-span-1 md:col-span-2">
          <select
            aria-label="Sort invoices"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="flex h-8 w-full rounded-lg border border-input/90 bg-card/85 px-2 text-[11px] font-medium text-foreground shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <option value="date_desc">Newest First</option>
            <option value="date_asc">Oldest First</option>
            <option value="amount_desc">Highest Amount</option>
            <option value="amount_asc">Lowest Amount</option>
          </select>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {visibleSelectedIds.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5">
          <span className="text-xs font-bold text-foreground">
            {visibleSelectedIds.length} invoice{visibleSelectedIds.length > 1 ? "s" : ""} selected
          </span>
          <div className="flex items-center gap-2">
            <Button size="xs" variant="outline" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
            <Button size="xs" variant="destructive" onClick={() => setConfirmDeleteIds(visibleSelectedIds)}>
              <Trash2 className="h-3.5 w-3.5" /> Delete Selected
            </Button>
          </div>
        </div>
      )}

      {/* Results */}
      {pageRows.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No invoices found"
          description="Try adjusting your search or date filters, or create a new invoice."
          action={
            <Button asChild size="sm">
              <Link to="/generate">
                <FilePlus2 className="h-3.5 w-3.5" /> Create Invoice
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          {/* Desktop Compact Table */}
          <div className="hidden md:block rounded-xl surface-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/70 bg-muted/45 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <th className="py-2 px-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all on page"
                        checked={allPageSelected}
                        onChange={toggleAllPage}
                        className="h-3.5 w-3.5 rounded accent-primary"
                      />
                    </th>
                    <th className="py-2 px-2.5">Invoice</th>
                    <th className="py-2 px-2.5">Date</th>
                    <th className="py-2 px-2.5">Customer / Mobile</th>
                    <th className="py-2 px-2.5">Model / IMEI</th>
                    <th className="py-2 px-2.5">Vendor</th>
                    <th className="py-2 px-2.5">Add-ons</th>
                    <th className="py-2 px-2.5 text-right">Amount</th>
                    <th className="py-2 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/55 text-[11px]">
                  {pageRows.map((inv) => {
                    const v = resolveInvoiceVendor(inv, vendorLookup);
                    const addons = parseAddons(inv.addons, { fallbackProductPrice: toNumber(inv.product_price, 0) });
                    const addonsAmt = addons.reduce((s, a) => s + toNumber(a.amount, 0), 0);
                    return (
                      <tr key={inv.id} className="hover:bg-primary/[0.035] transition-colors">
                        <td className="py-1.5 px-3">
                          <input
                            type="checkbox"
                            aria-label={`Select invoice ${inv.invoice_number}`}
                            checked={selected.has(inv.id)}
                            onChange={() => toggleRow(inv.id)}
                            className="h-3.5 w-3.5 rounded accent-primary"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <Link
                            to={`/invoice/${inv.id}`}
                            className="font-mono font-bold text-primary hover:underline"
                          >
                            {inv.invoice_number}
                          </Link>
                        </td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap text-muted-foreground num text-[10.5px]">
                          {formatDateIN(inv.invoice_date || inv.created_at)}
                        </td>
                        <td className="py-1.5 px-2.5 max-w-[175px]">
                          <div className="font-semibold text-foreground truncate">{inv.customer_name}</div>
                          <div className="font-mono text-[10px] text-muted-foreground">{inv.customer_mobile || "—"}</div>
                        </td>
                        <td className="py-1.5 px-2.5 max-w-[205px]">
                          <div className="font-medium text-foreground truncate">
                            {inv.product_model || inv.product_description || "—"}
                          </div>
                          {inv.imei_serial && (
                            <div className="font-mono text-[9.5px] text-muted-foreground truncate">{inv.imei_serial}</div>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 max-w-[135px] text-muted-foreground truncate text-[10.5px]">{v.name}</td>
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          {addons.length > 0 ? (
                            <Badge variant="success" className="num text-[10px] px-1.5 py-0">
                              +{addons.length} · {formatINR(Math.round(addonsAmt))}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground text-[10px]">—</span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-bold text-foreground whitespace-nowrap num">
                          {formatINR(toNumber(inv.grand_total, 0), { maxDecimals: 2 })}
                        </td>
                        <td className="py-1.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-0.5">
                            <Button size="icon-xs" variant="ghost" title="Edit add-ons" onClick={() => openEditAddons(inv)}>
                              <ShieldPlus className="h-3.5 w-3.5 text-primary" />
                            </Button>
                            <Button asChild size="icon-xs" variant="ghost" title="Open invoice">
                              <Link to={`/invoice/${inv.id}`}>
                                <ExternalLink className="h-3.5 w-3.5" />
                              </Link>
                            </Button>
                            <Button size="icon-xs" variant="ghost" title="Delete" onClick={() => setConfirmDeleteIds([inv.id])}>
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Ultra-Compact Cards (tap card to open, NO View button!) */}
          <div className="md:hidden space-y-1.5">
            {pageRows.map((inv) => {
              const v = resolveInvoiceVendor(inv, vendorLookup);
              const addons = parseAddons(inv.addons, { fallbackProductPrice: toNumber(inv.product_price, 0) });
              const addonsAmt = addons.reduce((s, a) => s + toNumber(a.amount, 0), 0);
              const hasAddons = addons.length > 0;
              return (
                <div
                  key={inv.id}
                  className={`rounded-lg surface-card border-l-[3px] px-2.5 py-2 space-y-1.5 ${
                    hasAddons ? "border-l-emerald-500" : "border-l-primary/60"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      aria-label={`Select invoice ${inv.invoice_number}`}
                      checked={selected.has(inv.id)}
                      onChange={() => toggleRow(inv.id)}
                      className="mt-1 h-3.5 w-3.5 rounded accent-primary shrink-0"
                    />
                    <Link to={`/invoice/${inv.id}`} className="min-w-0 flex-1 block space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-[11px] font-extrabold text-primary truncate">
                            {inv.invoice_number}
                          </span>
                          <span className="text-[10px] text-muted-foreground num shrink-0">
                            {formatDateIN(inv.invoice_date || inv.created_at)}
                          </span>
                        </div>
                        <span className="text-xs font-extrabold text-foreground num shrink-0">
                          {formatINR(toNumber(inv.grand_total, 0), { maxDecimals: 2 })}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-bold text-foreground truncate">
                          {inv.customer_name}
                        </span>
                        <span className="font-mono text-[10px] font-semibold text-muted-foreground shrink-0">
                          {inv.customer_mobile || "No mobile"}
                        </span>
                      </div>

                      <div className="text-[10.5px] text-foreground/85 truncate leading-tight">
                        {inv.product_model || inv.product_description || "—"}
                      </div>
                      {inv.imei_serial && (
                        <div className="font-mono text-[9.5px] text-muted-foreground truncate leading-tight">
                          IMEI: {inv.imei_serial}
                        </div>
                      )}
                    </Link>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[9.5px] text-muted-foreground truncate">{v.name}</span>
                      {hasAddons && (
                        <Badge variant="success" className="text-[9.5px] px-1.5 py-0 num shrink-0">
                          +{addons.length} · {formatINR(Math.round(addonsAmt))}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button size="xs" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => openEditAddons(inv)}>
                        <ShieldPlus className="h-3 w-3" /> Add-ons
                      </Button>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Delete ${inv.invoice_number}`}
                        onClick={() => setConfirmDeleteIds([inv.id])}
                      >
                        <Trash2 className="h-3 w-3 text-destructive" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1 text-xs text-muted-foreground">
            <span className="num">
              Showing {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
            </span>
            <div className="flex items-center gap-2">
              <Button size="xs" variant="outline" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </Button>
              <span className="font-semibold text-foreground num px-2">
                {safePage} / {totalPages}
              </span>
              <Button size="xs" variant="outline" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                Next <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Confirm Delete Dialog */}
      <Dialog open={Boolean(confirmDeleteIds)} onOpenChange={(o) => !o && setConfirmDeleteIds(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {confirmDeleteIds?.length === 1 ? "Invoice" : `${confirmDeleteIds?.length} Invoices`}?</DialogTitle>
            <DialogDescription>
              This action permanently deletes the selected record{confirmDeleteIds?.length === 1 ? "" : "s"} from your account.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDeleteIds(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(confirmDeleteIds)}
            >
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Delete Permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Add-ons Dialog */}
      <Dialog open={Boolean(editingInvoice)} onOpenChange={(o) => !o && setEditingInvoice(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Add-ons — {editingInvoice?.invoice_number}</DialogTitle>
            <DialogDescription>
              {editingInvoice?.customer_name} · Product price {formatINR(editingPrice)}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2.5 py-2">
            {/* ACKO */}
            <label
              className={`flex items-center justify-between gap-3 rounded-xl border p-3 cursor-pointer ${
                editAddonIds.includes(ACKO_ID) ? "border-primary bg-primary/5" : "border-border"
              } ${!editingAcko ? "opacity-60 cursor-not-allowed" : ""}`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <input
                  type="checkbox"
                  disabled={!editingAcko}
                  checked={Boolean(editingAcko && editAddonIds.includes(ACKO_ID))}
                  onChange={() =>
                    setEditAddonIds((prev) =>
                      prev.includes(ACKO_ID) ? prev.filter((x) => x !== ACKO_ID) : [...prev, ACKO_ID]
                    )
                  }
                  className="h-4 w-4 rounded accent-primary"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-foreground">ACKO ADLD Mobile Insurance</div>
                  <div className="text-[11px] text-muted-foreground">
                    {editingAcko ? "Eligible for this product price" : "Out of ₹10K–₹2L eligible range"}
                  </div>
                </div>
              </div>
              <span className="font-mono text-xs font-bold text-primary shrink-0">
                {editingAcko ? formatINR(editingAcko.amount) : "N/A"}
              </span>
            </label>

            {AVAILABLE_ADDONS.map((addon) => {
              const checked = editAddonIds.includes(addon.id);
              return (
                <label
                  key={addon.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3 cursor-pointer ${
                    checked ? "border-primary bg-primary/5" : "border-border"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setEditAddonIds((prev) =>
                          prev.includes(addon.id) ? prev.filter((x) => x !== addon.id) : [...prev, addon.id]
                        )
                      }
                      className="h-4 w-4 rounded accent-primary"
                    />
                    <span className="text-xs font-bold text-foreground">{addon.name}</span>
                  </div>
                  <span className="font-mono text-xs font-bold text-primary shrink-0">
                    {formatINR(addon.amount)}
                  </span>
                </label>
              );
            })}

            <div className="flex items-center justify-between rounded-xl bg-muted/60 px-3.5 py-2.5 text-xs font-bold">
              <span>Selected Add-ons Total</span>
              <span className="font-mono text-success">{formatINR(editAddonsTotal)}</span>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingInvoice(null)}>Cancel</Button>
            <Button
              disabled={updateAddonsMutation.isPending}
              onClick={() =>
                updateAddonsMutation.mutate({
                  id: editingInvoice.id,
                  addons: compiledEditAddons,
                  insurance_eligible: compiledEditAddons.some((a) => a.id === ACKO_ID),
                })
              }
            >
              {updateAddonsMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
