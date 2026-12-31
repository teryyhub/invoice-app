// src/pages/CustomerDetail.jsx
// Redesigned Customer Profile page supporting "__unknown__" bucket, normalized mobiles,
// Call/WhatsApp links, Add-ons Spend KPI, invoice_date sorting, and keyboard-accessible rows.
import { useMemo } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Phone,
  MessageCircle,
  MapPin,
  Receipt,
  IndianRupee,
  PackagePlus,
  CalendarClock,
  ExternalLink,
} from "lucide-react";
import { Invoice } from "@/api/invoices";
import { VendorProfile } from "@/api/vendorProfiles";
import { useAuth } from "@/lib/AuthContext";
import { parseAddons } from "@/lib/addons";
import { formatINR, toNumber } from "@/lib/domain/gst";
import { formatDateIN, getInvoiceTimestamp } from "@/lib/domain/dates";
import { buildVendorLookup, normalizeMobile, resolveInvoiceVendor } from "@/lib/domain/vendor";
import { UNKNOWN_MOBILE_SLUG } from "./Customers";
import {
  StatCard,
  SectionCard,
  EmptyState,
  ErrorState,
  LoadingScreen,
} from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export default function CustomerDetail() {
  const { mobile } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const decodedKey = decodeURIComponent(mobile || "");
  const isUnknownBucket = decodedKey === UNKNOWN_MOBILE_SLUG || decodedKey.toLowerCase() === "unknown";
  const normalizedTarget = isUnknownBucket ? "" : normalizeMobile(decodedKey);

  const {
    data: invoices = [],
    isLoading,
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

  const customerInvoices = useMemo(() => {
    return invoices
      .filter((inv) => {
        const invMob = normalizeMobile(inv.customer_mobile);
        if (isUnknownBucket) return !invMob;
        return invMob === normalizedTarget;
      })
      .sort((a, b) => {
        const ta = getInvoiceTimestamp(a);
        const tb = getInvoiceTimestamp(b);
        return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
      });
  }, [invoices, isUnknownBucket, normalizedTarget]);

  const summary = useMemo(() => {
    let totalSpent = 0;
    let totalAddons = 0;
    let name = "";
    let address = "";
    for (const inv of customerInvoices) {
      totalSpent += toNumber(inv.grand_total, 0);
      totalAddons += parseAddons(inv.addons, { fallbackProductPrice: toNumber(inv.product_price, 0) })
        .reduce((s, a) => s + toNumber(a.amount, 0), 0);
      if (!name && inv.customer_name?.trim()) name = inv.customer_name.trim();
      if (!address && inv.customer_address?.trim()) address = inv.customer_address.trim();
    }
    return {
      name: name || (isUnknownBucket ? "Customers without mobile" : "Customer"),
      address,
      totalSpent,
      totalAddons,
      count: customerInvoices.length,
      lastDate: customerInvoices[0] ? customerInvoices[0].invoice_date || customerInvoices[0].created_at : null,
    };
  }, [customerInvoices, isUnknownBucket]);

  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate("/customers");
  };

  if (isLoading) return <LoadingScreen label="Loading customer history..." />;
  if (isError) {
    return <ErrorState title="Unable to load customer" message={error?.message} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={handleBack}>
          <ArrowLeft className="h-4 w-4" /> Back to Customers
        </Button>

        {!isUnknownBucket && normalizedTarget && (
          <div className="flex items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <a href={`tel:${normalizedTarget}`}>
                <Phone className="h-3.5 w-3.5" /> Call
              </a>
            </Button>
            <Button asChild size="sm" variant="success">
              <a
                href={`https://wa.me/91${normalizedTarget}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
              </a>
            </Button>
          </div>
        )}
      </div>

      {/* Profile Hero */}
      <div className="hero-sapphire rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/15 border border-white/25 text-white text-2xl font-extrabold backdrop-blur-md">
          {(summary.name[0] || "C").toUpperCase()}
        </div>
        <div className="relative min-w-0 space-y-1">
          <p className="eyebrow text-sky-200">Customer Profile</p>
          <h1 className="text-2xl font-extrabold text-white tracking-tight break-words">{summary.name}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/80">
            <span className="font-mono font-semibold text-white">{isUnknownBucket ? "No mobile recorded" : normalizedTarget}</span>
            {summary.address && (
              <span className="inline-flex items-start gap-1 break-words max-w-xl">
                <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-200" /> {summary.address}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Total Spent" value={formatINR(Math.round(summary.totalSpent))} icon={IndianRupee} tone="primary" />
        <StatCard label="Invoices" value={summary.count.toLocaleString("en-IN")} icon={Receipt} tone="info" />
        <StatCard label="Add-ons Spend" value={formatINR(Math.round(summary.totalAddons))} icon={PackagePlus} tone="success" />
        <StatCard label="Last Purchase" value={formatDateIN(summary.lastDate)} icon={CalendarClock} tone="warning" />
      </div>

      {/* Purchase History */}
      <SectionCard title="Purchase History" description="Sorted newest invoice date first.">
        {customerInvoices.length === 0 ? (
          <EmptyState icon={Receipt} title="No invoices found" description="No bills matched this customer mobile." />
        ) : (
          <div className="space-y-2.5">
            {customerInvoices.map((inv) => {
              const v = resolveInvoiceVendor(inv, vendorLookup);
              const addons = parseAddons(inv.addons, { fallbackProductPrice: toNumber(inv.product_price, 0) });
              return (
                <Link
                  key={inv.id}
                  to={`/invoice/${inv.id}`}
                  className="group flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl surface-card surface-card-interactive p-3.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-primary">{inv.invoice_number}</span>
                      <span className="text-[11px] text-muted-foreground num">{formatDateIN(inv.invoice_date || inv.created_at)}</span>
                      {addons.length > 0 && <Badge variant="success">+{addons.length} add-on</Badge>}
                    </div>
                    <div className="text-sm font-semibold text-foreground truncate">
                      {inv.product_model || inv.product_description || "Electronic Item"}
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {v.name}{inv.imei_serial ? ` · IMEI ${inv.imei_serial}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-extrabold text-foreground num">
                      {formatINR(toNumber(inv.grand_total), { maxDecimals: 2 })}
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
