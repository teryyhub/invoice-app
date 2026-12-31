// src/pages/CustomerPortal.jsx
// Hardened read-only Customer Portal:
//  - Removed unscoped supabase.from("invoices").select(...) cross-tenant leak!
//  - Removed unfiltered postgres_changes Realtime subscription!
//  - Removed plaintext vendor_profiles.portal_password fallback!
//  - Queries only server-scoped RPC (`portal_search_invoices`) or signed-in owner's invoices.
import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Search, LogOut, Copy, Receipt, ShieldCheck, Loader2 } from "lucide-react";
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
      toast.error("Enter at least 3 characters (invoice #, mobile, or IMEI).");
      return;
    }
    setLoading(true);
    setError("");
    setSearched(true);
    try {
      if (authUser) {
        // Signed-in app user searches strictly within their own RLS-scoped invoices
        const { data, error: qErr } = await supabase
          .from("invoices")
          .select("id, invoice_number, invoice_date, customer_name, customer_mobile, product_model, imei_serial, grand_total")
          .or(`invoice_number.ilike.%${term}%,customer_mobile.ilike.%${term}%,imei_serial.ilike.%${term}%`)
          .order("invoice_date", { ascending: false })
          .limit(25);
        if (qErr) throw qErr;
        setRows(data || []);
      } else {
        // Portal user calls strictly server-scoped RPC (no anon full-table download!)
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

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(String(text || ""));
      toast.success(`${label} copied.`);
    } catch {
      toast.error("Unable to copy to clipboard.");
    }
  };

  // Signed-in app users cannot bypass TFA by visiting /portal/dashboard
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
            Search strictly by invoice number, registered mobile number, or IMEI/serial.
          </p>
        </div>

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter invoice #, 10-digit mobile, or IMEI…"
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
            description="Double-check the invoice number, mobile, or IMEI and try again."
          />
        ) : (
          <div className="overflow-x-auto rounded-2xl surface-card">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  <th className="py-3 px-4">Invoice No.</th>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Customer</th>
                  <th className="py-3 px-3">Product / IMEI</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {rows.map((inv) => (
                  <tr key={inv.id} className="hover:bg-muted/35">
                    <td className="py-3 px-4 whitespace-nowrap font-mono font-bold text-primary">
                      <button
                        type="button"
                        onClick={() => copyText(inv.invoice_number, "Invoice number")}
                        className="inline-flex items-center gap-1.5 hover:underline"
                      >
                        {inv.invoice_number}
                        <Copy className="h-3 w-3 opacity-60" />
                      </button>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap num text-muted-foreground">
                      {formatDateIN(inv.invoice_date)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-foreground">{inv.customer_name || "—"}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">{inv.customer_mobile || "—"}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-foreground">{inv.product_model || "—"}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">{inv.imei_serial || "—"}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-bold num text-foreground">
                      {formatINR(toNumber(inv.grand_total, 0), { maxDecimals: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
