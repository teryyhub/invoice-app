// src/pages/AdminPanel.jsx
// Redesigned Admin Console strictly gated on server-verified `isAdmin`,
// sending Authorization: Bearer to /api/admin-impersonate, moving Portal Accounts here,
// and enforcing contiguous gap-free incentive slab validation.
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ShieldCheck,
  Users,
  Award,
  KeyRound,
  Search,
  ExternalLink,
  Copy,
  RotateCcw,
  Save,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { supabase } from "@/api/supabaseClient";
import { useAuth } from "@/lib/AuthContext";
import {
  DEFAULT_SLAB_CONFIG,
  loadSlabConfig,
  saveSlabConfigLocal,
  validateSlabConfig,
} from "@/lib/domain/incentives";
import { formatDateIN } from "@/lib/domain/dates";
import { formatINR, toNumber } from "@/lib/domain/gst";
import AdminPortalUsers from "@/components/admin/AdminPortalUsers";
import UserManagement from "@/components/admin/UserManagement";
import {
  PageHeader,
  StatCard,
  SectionCard,
  ErrorState,
  LoadingScreen,
} from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

export default function AdminPanel() {
  const { user, isAdmin, loading } = useAuth();
  const [search, setSearch] = useState("");
  const [impersonateTarget, setImpersonateTarget] = useState(null);
  const [impersonating, setImpersonating] = useState(false);
  const [generatedLink, setGeneratedLink] = useState("");
  const [slabs, setSlabs] = useState(loadSlabConfig);
  const [savingSlabs, setSavingSlabs] = useState(false);

  const {
    data: profiles = [],
    isLoading: loadingProfiles,
    isError: profilesError,
    error: profErr,
    refetch,
  } = useQuery({
    queryKey: ["admin-profiles"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_get_all_profiles");
      if (error) throw error;
      return data || [];
    },
    enabled: Boolean(user && isAdmin),
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter((p) =>
      [p.email, p.full_name, p.id].filter(Boolean).join(" ").toLowerCase().includes(q)
    );
  }, [profiles, search]);

  const handleImpersonate = async () => {
    if (!impersonateTarget) return;
    setImpersonating(true);
    setGeneratedLink("");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error("Missing active admin session.");

      const apiBase = import.meta.env.VITE_API_BASE_URL || "";
      const res = await fetch(`${apiBase}/api/admin-impersonate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ target_user_id: impersonateTarget.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Failed to create sign-in link.");
      setGeneratedLink(json.link);
      toast.success("One-time sign-in link generated.");
    } catch (err) {
      toast.error(err?.message || "Impersonation failed.");
    } finally {
      setImpersonating(false);
    }
  };

  const updateSlabField = (groupKey, index, field, rawValue) => {
    setSlabs((prev) => {
      const next = prev[groupKey].map((row, idx) => {
        if (idx !== index) return row;
        if (field === "label") return { ...row, label: rawValue };
        if (field === "min" || field === "max") {
          return { ...row, [field]: rawValue === "" ? null : toNumber(rawValue, 0) };
        }
        return { ...row, [field]: Math.max(0, toNumber(rawValue, 0)) };
      });
      return { ...prev, [groupKey]: next };
    });
  };

  const handleSaveSlabs = async () => {
    const errMsg = validateSlabConfig(slabs);
    if (errMsg) {
      toast.error(errMsg, { duration: 6000 });
      return;
    }
    setSavingSlabs(true);
    try {
      saveSlabConfigLocal(slabs);
      // Best-effort Supabase persistence when app_settings migration is deployed
      const { error } = await supabase.from("app_settings").upsert({
        key: "incentive_slabs",
        value: slabs,
        updated_by: user?.id,
        updated_at: new Date().toISOString(),
      });
      if (error) {
        toast.warning("Slabs saved locally (apply SQL migration to sync across all devices).");
      } else {
        toast.success("Incentive slabs saved & synced globally.");
      }
    } finally {
      setSavingSlabs(false);
    }
  };

  if (loading) return <LoadingScreen label="Verifying administrator access..." />;
  if (!isAdmin) {
    return (
      <ErrorState
        title="Administrator Access Required"
        message="This console is restricted to verified administrators."
      />
    );
  }

  return (
    <div className="space-y-3.5 animate-fade-up">
      <PageHeader
        eyebrow="Administration"
        title="Admin Console"
        description="Manage merchant accounts, customer portal credentials, and incentive slab rules."
        badge={<Badge variant="default"><ShieldCheck className="h-3 w-3" /> Verified Admin</Badge>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        <StatCard label="Registered Accounts" value={profiles.length.toLocaleString("en-IN")} icon={Users} tone="primary" />
        <StatCard label="2FA Enabled" value={profiles.filter((p) => p.tfa_enabled).length.toLocaleString("en-IN")} icon={KeyRound} tone="success" />
        <StatCard label="Disbursal Tiers" value={String(slabs.disbSlabs.length)} icon={Award} tone="info" />
      </div>

      <Tabs defaultValue="users">
        <div className="overflow-x-auto no-scrollbar pb-1">
          <TabsList>
            <TabsTrigger value="users">Merchants &amp; Invites</TabsTrigger>
            <TabsTrigger value="portal">Customer Portal Accounts</TabsTrigger>
            <TabsTrigger value="slabs">Incentive Slabs</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="users" className="space-y-4">
          <UserManagement />
          <SectionCard
            title="Merchant Directory"
            contentClassName="p-0"
            actions={
              <div className="relative w-56">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search email or name…" className="h-8 pl-8 text-xs" />
              </div>
            }
          >
            {loadingProfiles ? (
              <div className="p-6"><LoadingScreen label="Loading accounts..." /></div>
            ) : profilesError ? (
              <div className="p-6"><ErrorState title="Could not load profiles" message={profErr?.message} onRetry={() => refetch()} /></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-3">Role</th>
                      <th className="py-3 px-3">2FA</th>
                      <th className="py-3 px-3">Created</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredProfiles.map((p) => (
                      <tr key={p.id} className="hover:bg-muted/35">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-foreground">{p.full_name || "Merchant"}</div>
                          <div className="font-mono text-[11px] text-muted-foreground">{p.email || p.id}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge variant={p.is_admin ? "default" : "secondary"}>{p.is_admin ? "Admin" : "User"}</Badge>
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge variant={p.tfa_enabled ? "success" : "outline"}>{p.tfa_enabled ? "On" : "Off"}</Badge>
                        </td>
                        <td className="py-2.5 px-3 text-muted-foreground num">{formatDateIN(p.created_at)}</td>
                        <td className="py-2.5 px-4 text-right">
                          {!p.is_admin && p.id !== user?.id && (
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => {
                                setGeneratedLink("");
                                setImpersonateTarget(p);
                              }}
                            >
                              Support Sign-in
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </TabsContent>

        <TabsContent value="portal">
          <SectionCard title="Customer Portal Accounts" description="Restricted strictly to verified administrators.">
            <AdminPortalUsers />
          </SectionCard>
        </TabsContent>

        <TabsContent value="slabs" className="space-y-4">
          <SectionCard
            title="Contiguous Incentive Slab Rules"
            description="Every tier min must equal the previous tier max — prevents 0% gap bugs and boundary overlaps."
            actions={
              <div className="flex items-center gap-2">
                <Button size="xs" variant="outline" onClick={() => setSlabs(DEFAULT_SLAB_CONFIG)}>
                  <RotateCcw className="h-3.5 w-3.5" /> Reset Defaults
                </Button>
                <Button size="xs" onClick={handleSaveSlabs} disabled={savingSlabs}>
                  {savingSlabs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Save &amp; Publish
                </Button>
              </div>
            }
          >
            <div className="space-y-6">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">Disbursal Slabs (₹ per case)</h3>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/50 text-[10px] font-bold uppercase text-muted-foreground">
                        <th className="p-2 text-left">Label</th>
                        <th className="p-2 text-right">Min (excl.)</th>
                        <th className="p-2 text-right">Max (incl.)</th>
                        <th className="p-2 text-right">Mobile ₹</th>
                        <th className="p-2 text-right">CD ₹</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {slabs.disbSlabs.map((row, idx) => (
                        <tr key={`disb-${idx}`}>
                          <td className="p-2"><Input className="h-8 text-xs" value={row.label} onChange={(e) => updateSlabField("disbSlabs", idx, "label", e.target.value)} /></td>
                          <td className="p-2"><Input className="h-8 text-xs font-mono text-right" type="number" value={row.min ?? ""} placeholder="—" onChange={(e) => updateSlabField("disbSlabs", idx, "min", e.target.value)} /></td>
                          <td className="p-2"><Input className="h-8 text-xs font-mono text-right" type="number" value={row.max ?? ""} placeholder="∞" onChange={(e) => updateSlabField("disbSlabs", idx, "max", e.target.value)} /></td>
                          <td className="p-2"><Input className="h-8 text-xs font-mono text-right" type="number" value={row.mobileAmt} onChange={(e) => updateSlabField("disbSlabs", idx, "mobileAmt", e.target.value)} /></td>
                          <td className="p-2"><Input className="h-8 text-xs font-mono text-right" type="number" value={row.cdAmt} onChange={(e) => updateSlabField("disbSlabs", idx, "cdAmt", e.target.value)} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2">Mobile RPC Slabs (%)</h3>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/50 text-[10px] font-bold uppercase text-muted-foreground">
                        <th className="p-2 text-left">Label</th>
                        <th className="p-2 text-right">Min ₹</th>
                        <th className="p-2 text-right">Max ₹</th>
                        <th className="p-2 text-right">≤85 Cases %</th>
                        <th className="p-2 text-right">&gt;85 Cases %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {slabs.mobileRpcSlabs.map((row, idx) => (
                        <tr key={`mrpc-${idx}`}>
                          <td className="p-2"><Input className="h-8 text-xs" value={row.label} onChange={(e) => updateSlabField("mobileRpcSlabs", idx, "label", e.target.value)} /></td>
                          <td className="p-2"><Input className="h-8 text-xs font-mono text-right" type="number" value={row.min ?? ""} placeholder="—" onChange={(e) => updateSlabField("mobileRpcSlabs", idx, "min", e.target.value)} /></td>
                          <td className="p-2"><Input className="h-8 text-xs font-mono text-right" type="number" value={row.max ?? ""} placeholder="∞" onChange={(e) => updateSlabField("mobileRpcSlabs", idx, "max", e.target.value)} /></td>
                          <td className="p-2"><Input className="h-8 text-xs font-mono text-right" type="number" step="0.1" value={row.pct} onChange={(e) => updateSlabField("mobileRpcSlabs", idx, "pct", e.target.value)} /></td>
                          <td className="p-2"><Input className="h-8 text-xs font-mono text-right" type="number" step="0.1" value={row.pctAbove85} onChange={(e) => updateSlabField("mobileRpcSlabs", idx, "pctAbove85", e.target.value)} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0" />
                Validate preview: {formatINR(900)} falls into Tier 1; {formatINR(900.01)} falls cleanly into Tier 2 (zero gap).
              </p>
            </div>
          </SectionCard>
        </TabsContent>
      </Tabs>

      {/* Support Impersonation Confirmation Dialog */}
      <Dialog open={Boolean(impersonateTarget)} onOpenChange={(o) => !o && setImpersonateTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Generate Support Sign-In Link</DialogTitle>
            <DialogDescription>
              Creates a one-time magic link for <strong>{impersonateTarget?.email}</strong> via the verified Bearer-token API. Actions may be audit logged.
            </DialogDescription>
          </DialogHeader>

          {generatedLink && (
            <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs">
              <p className="font-bold text-foreground">One-time link ready (do not share publicly):</p>
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(generatedLink);
                      toast.success("Link copied.");
                    } catch {
                      toast.error("Clipboard blocked.");
                    }
                  }}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy Link
                </Button>
                <Button asChild size="xs" variant="default">
                  <a href={generatedLink} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-3.5 w-3.5" /> Open
                  </a>
                </Button>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setImpersonateTarget(null)}>Close</Button>
            {!generatedLink && (
              <Button onClick={handleImpersonate} disabled={impersonating}>
                {impersonating && <Loader2 className="h-4 w-4 animate-spin" />}
                Confirm &amp; Generate
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
