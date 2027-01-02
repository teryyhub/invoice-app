// src/pages/CustomerPortal.jsx
// Hardened read-only Customer Portal (Card layout with App ID & Copy button)
import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Search, LogOut, Copy, Receipt, ShieldCheck, Loader2, Check } from "lucide-react";
import { supabase } from "@/api/supabaseClient";
import { useAuth } from "@/lib/AuthContext";
import { formatDateIN } from "@/lib/domain/dates";
import { formatINR, toNumber } from "@/lib/domain/gst";
import { BrandLogo, EmptyState } from "@/components/shared/PagePrimitives";
import ThemeToggle from "@/components/layout/ThemeToggle";
import TfaVerifyModal from "@/components/TfaVerifyModal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export default function CustomerPortal() {
  const navigate = useNavigate();
  const { user: authUser, tfaRequired } = useAuth();

  const [portalUser, setPortalUser] = useState(null);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("portal_user");
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed?.id) {
        setPortalUser(parsed);
      } else if (!authUser) {
        navigate("/portal", { replace: true });
      }
    } catch {
      if (!authUser) navigate("/portal", { replace: true });
    }
  }, [authUser, navigate]);

  const handleLogout = () => {
    sessionStorage.removeItem("portal_user");
    setPortalUser(null);
    navigate("/portal", { replace: true });
  };

  const handleSearch = async (e) => {
    e?.preventDefault();
    const term = query.trim();
    if (term.length < 3) {
      toast.error("Enter at least 3 characters (invoice #, App ID, mobile, or IMEI).");
      return;
    }
    setLoading(true);
    setError("");
    setSearched(true);
    try {
      if (authUser) {
        const { data, error: qErr } = await supabase
          .from("invoices")
          .select("id, invoice_number, invoice_date, app_id, customer_name, customer_mobile, product_model, imei_serial, grand_total")
          .or(`invoice_number.ilike.%${term}%,app_id.ilike.%${term}%,customer_mobile.ilike.%${term}%,imei_serial.ilike.%${term}%`)
          .order("invoice_date", { ascending: false })
          .limit(25);
        if (qErr) throw qErr;
        setRows(data || []);
      } else {
        const { data, error: rpcErr } = await supabase.rpc("portal_search_invoices", {
          p_token: portalUser?.token || "",
          p_query: term,
        });
        if (rpcErr) {
          throw new Error(
            rpcErr.message?.includes("portal_search_invoices")
              ? "Portal search RPC is not deployed yet. Ask your administrator to enable scoped portal lookup."
              : rpcErr.message
          );
        }
        setRows(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      setError(err?.message || "Search failed.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  const copyText = async (text, label, key) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(String(text));
      setCopiedKey(key);
      toast.success(`${label} copied.`);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 1500);
    } catch {
      toast.error("Unable to copy to clipboard.");
    }
  };

  if (authUser && tfaRequired) return <TfaVerifyModal />;

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground pt-safe pb-safe">
      <header className="sticky top-0 z-30 border-b border-border bg-card/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link to={authUser ? "/dashboard" : "/"}><BrandLogo size="sm" /></Link>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">
              <ShieldCheck className="h-3 w-3" /> Read-Only Portal
            </span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button size="sm" variant="outline" onClick={handleLogout}>
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-5xl px-4 py-6 space-y-6">
        <div className="space-y-1">
          <h1 className="text-xl font-extrabold tracking-tight">
            Invoice Lookup {portalUser?.label ? `— ${portalUser.label}` : ""}
          </h1>
          <p className="text-xs text-muted-foreground">
            Search strictly by invoice number, App ID, registered mobile number, or IMEI/serial.
          </p>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter invoice #, App ID, 10-digit mobile, or IMEI…"
              className="pl-9"
            />
          </div>
          <Button type="submit" disabled={loading} className="sm:w-32">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Search"}
          </Button>
        </form>

        {error && (
          <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
            {error}
          </div>
        )}

        {!searched ? (
          <EmptyState
            icon={Receipt}
            title="Ready to look up an invoice"
            description="No invoices are downloaded until you submit an authorized search query."
          />
        ) : rows.length === 0 && !loading && !error ? (
          <EmptyState
            icon={Receipt}
            title="No matching invoices"
            description="Double-check the invoice number, App ID, mobile, or IMEI and try again."
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {rows.map((inv) => {
              const invKey = `inv-${inv.id}`;
              const appKey = `app-${inv.id}`;
              return (
                <article
                  key={inv.id}
                  className="rounded-2xl surface-card border border-border bg-card p-4 shadow-sm flex flex-col gap-3"
                >
                  {/* Top row: Invoice No. + Date & Amount */}
                  <div className="flex items-start justify-between gap-3 border-b border-border/60 pb-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Invoice No.
                      </p>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-sm font-bold text-primary truncate">
                          {inv.invoice_number || "—"}
                        </span>
                        {inv.invoice_number && (
                          <button
                            type="button"
                            onClick={() => copyText(inv.invoice_number, "Invoice number", invKey)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border bg-muted/40 text-muted-foreground hover:text-primary hover:bg-muted transition-colors shrink-0"
                            aria-label="Copy invoice number"
                          >
                            {copiedKey === invKey ? (
                              <Check className="h-3 w-3 text-emerald-500" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-sm font-extrabold num text-foreground">
                        {formatINR(toNumber(inv.grand_total, 0), { maxDecimals: 2 })}
                      </p>
                      <p className="text-[11px] num text-muted-foreground">
                        {formatDateIN(inv.invoice_date)}
                      </p>
                    </div>
                  </div>

                  {/* App ID Row with Copy Button */}
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/40 border border-border/60 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        App ID
                      </p>
                      <p className="font-mono text-xs font-semibold text-foreground truncate">
                        {inv.app_id || "—"}
                      </p>
                    </div>
                    {inv.app_id && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-[11px] shrink-0"
                        onClick={() => copyText(inv.app_id, "App ID", appKey)}
                      >
                        {copiedKey === appKey ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-500" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copy
                          </>
                        )}
                      </Button>
                    )}
                  </div>

                  {/* Details grid: Customer + Product/IMEI */}
                  <div className="grid grid-cols-1 gap-2.5 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[11px] font-medium text-muted-foreground shrink-0">Customer</span>
                      <div className="text-right min-w-0">
                        <div className="font-semibold text-foreground truncate">{inv.customer_name || "—"}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{inv.customer_mobile || "—"}</div>
                      </div>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[11px] font-medium text-muted-foreground shrink-0">Product / IMEI</span>
                      <div className="text-right min-w-0">
                        <div className="font-medium text-foreground truncate">{inv.product_model || "—"}</div>
                        <div className="font-mono text-[10px] text-muted-foreground truncate">{inv.imei_serial || "—"}</div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
