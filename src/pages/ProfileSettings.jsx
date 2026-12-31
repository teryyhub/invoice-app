// src/pages/ProfileSettings.jsx
// Redesigned Profile & Security settings.
// CRITICAL FIX: AdminPortalUsers removed from this page (moved strictly into AdminPanel!).
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  User,
  ShieldCheck,
  ShieldOff,
  KeyRound,
  Moon,
  Sun,
  RefreshCw,
  Loader2,
  Database,
  LogOut,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/AuthContext";
import { useTheme } from "@/lib/ThemeProvider";
import { Invoice } from "@/api/invoices";
import { VendorProfile } from "@/api/vendorProfiles";
import { getStatus, subscribeStatus, retryFailed, syncNow } from "@/lib/sync";
import { PageHeader, SectionCard } from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

export default function ProfileSettings() {
  const {
    user,
    isAdmin,
    tfaProfile,
    loadTfaProfile,
    setupTfaPin,
    disableTfa,
    requestPasswordReset,
    signOut,
  } = useAuth();
  const { theme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const syncStatus = useSyncExternalStore(subscribeStatus, getStatus);

  const [setupOpen, setSetupOpen] = useState(false);
  const [disableOpen, setDisableOpen] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [fullSyncBusy, setFullSyncBusy] = useState(false);

  const cachedInvoicesCount = (queryClient.getQueryData(["invoices", user?.id]) || []).length;
  const cachedVendorsCount = (queryClient.getQueryData(["vendor-profiles", user?.id]) || []).length;

  const handleFullResync = async () => {
    setFullSyncBusy(true);
    try {
      const [invRows, venRows] = await Promise.all([
        Invoice.list(10000, { forceFull: true }),
        VendorProfile.list(500, { forceFull: true }),
      ]);
      queryClient.setQueryData(["invoices", user?.id], invRows);
      queryClient.setQueryData(["vendor-profiles", user?.id], venRows);
      toast.success(`Full re-sync complete (${invRows.length} bills, ${venRows.length} vendors).`);
    } catch (err) {
      toast.error(err?.message || "Full re-sync failed.");
    } finally {
      setFullSyncBusy(false);
    }
  };

  useEffect(() => {
    if (user?.id) loadTfaProfile(user.id);
  }, [user?.id, loadTfaProfile]);

  const handleEnableTfa = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(newPin)) {
      toast.error("PIN must be exactly 6 digits.");
      return;
    }
    if (newPin !== confirmPin) {
      toast.error("PINs do not match.");
      return;
    }
    setBusy(true);
    try {
      await setupTfaPin(newPin);
      setSetupOpen(false);
      setNewPin("");
      setConfirmPin("");
      toast.success("6-digit security PIN enabled.");
    } catch (err) {
      toast.error(err?.message || "Could not enable 2FA PIN.");
    } finally {
      setBusy(false);
    }
  };

  const handleDisableTfa = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(currentPin)) {
      toast.error("Enter your current 6-digit PIN.");
      return;
    }
    setBusy(true);
    try {
      await disableTfa(currentPin);
      setDisableOpen(false);
      setCurrentPin("");
      toast.success("2FA PIN disabled.");
    } catch (err) {
      toast.error(err?.message || "Incorrect PIN.");
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!user?.email) {
      toast.error("No email address associated with this account.");
      return;
    }
    setResetBusy(true);
    try {
      await requestPasswordReset(user.email);
      toast.success(`Password reset link sent to ${user.email}.`);
    } catch (err) {
      toast.error(err?.message || "Failed to send reset email.");
    } finally {
      setResetBusy(false);
    }
  };

  const userInitial = (user?.user_metadata?.full_name?.[0] || user?.email?.[0] || "M").toUpperCase();

  return (
    <div className="space-y-3.5 animate-fade-up max-w-4xl">
      <PageHeader
        eyebrow="Account & Device"
        title="Profile & Security"
        description="Manage your account, appearance, 2FA security PIN, and local device sync."
      />

      {/* Account Overview */}
      <SectionCard title="Account">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="brand-mark flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-lg font-extrabold">
              {userInitial}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-base font-bold text-foreground truncate">
                  {user?.user_metadata?.full_name || "Merchant Account"}
                </span>
                {isAdmin && <Badge variant="default">Admin</Badge>}
              </div>
              <div className="text-xs text-muted-foreground font-mono truncate">{user?.email || "—"}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={handlePasswordReset} disabled={resetBusy}>
              {resetBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
              Reset Password
            </Button>
            <Button size="sm" variant="ghost" onClick={() => signOut()} className="text-destructive hover:text-destructive hover:bg-destructive/10">
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </Button>
          </div>
        </div>
      </SectionCard>

      {/* Appearance */}
      <SectionCard title="Appearance" description="Choose light or dark mode across web and Android.">
        <div className="grid grid-cols-2 gap-3 max-w-sm">
          {[
            { id: "light", label: "Light Mode", icon: Sun },
            { id: "dark", label: "Dark Mode", icon: Moon },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTheme(opt.id)}
                className={`flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-xs font-bold transition-colors ${
                  active
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/50"
                }`}
              >
                <Icon className="h-4 w-4" />
                {opt.label}
              </button>
            );
          })}
        </div>
      </SectionCard>

      {/* 2FA Security PIN */}
      <SectionCard
        title="2FA Security PIN"
        description="Require a 6-digit PIN every 7 days (enforced across all protected routes including Admin & Invoice views)."
        actions={
          tfaProfile?.tfa_enabled ? (
            <Badge variant="success">Enabled</Badge>
          ) : (
            <Badge variant="secondary">Off</Badge>
          )
        }
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 text-xs text-muted-foreground">
            <User className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <span>
              {tfaProfile?.tfa_enabled
                ? "Your workspace is protected by a 6-digit PIN. Enter your current PIN to disable."
                : "Enable a 6-digit PIN to add an extra lock layer on shared phones or browsers."}
            </span>
          </div>
          {tfaProfile?.tfa_enabled ? (
            <Button
              size="sm"
              variant="destructive"
              aria-label="Disable 2FA PIN"
              onClick={() => setDisableOpen(true)}
            >
              <ShieldOff className="h-3.5 w-3.5" /> Disable PIN
            </Button>
          ) : (
            <Button size="sm" onClick={() => setSetupOpen(true)}>
              <ShieldCheck className="h-3.5 w-3.5" /> Enable PIN
            </Button>
          )}
        </div>
      </SectionCard>

      {/* Low-Egress Device Storage & Sync */}
      <SectionCard
        title="Device Cache & Low-Egress Sync"
        description="Invoices and vendors stay cached on-device. Automatic background checks pull only changed rows every 15 minutes."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Status</div>
              <div className="mt-0.5 font-bold flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-primary" />
                {syncStatus.online ? "Online" : "Offline"}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Cached Bills</div>
              <div className="mt-0.5 font-bold font-mono">{cachedInvoicesCount}</div>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Cached Vendors</div>
              <div className="mt-0.5 font-bold font-mono">{cachedVendorsCount}</div>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="text-[10px] font-bold uppercase text-muted-foreground">Queue / Failed</div>
              <div className="mt-0.5 font-bold font-mono">
                {syncStatus.pending} / <span className={syncStatus.failed > 0 ? "text-destructive" : ""}>{syncStatus.failed}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-muted-foreground">
              {syncStatus.lastSyncAt
                ? `Last checked: ${new Date(syncStatus.lastSyncAt).toLocaleTimeString()} · ${syncStatus.lastDeltaCount || 0} row(s) updated`
                : "Not delta-synced in this session yet"}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {syncStatus.failed > 0 && (
                <Button size="xs" variant="destructive" onClick={retryFailed}>Retry Failed</Button>
              )}
              <Button size="xs" variant="outline" onClick={() => syncNow({ force: true })} disabled={syncStatus.syncing || fullSyncBusy}>
                <RefreshCw className={`h-3.5 w-3.5 ${syncStatus.syncing ? "animate-spin" : ""}`} /> Check Updates (Delta)
              </Button>
              <Button size="xs" variant="secondary" onClick={handleFullResync} disabled={fullSyncBusy || syncStatus.syncing}>
                {fullSyncBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Full Re-sync
              </Button>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Setup 2FA Dialog */}
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Enable 6-Digit Security PIN</DialogTitle>
            <DialogDescription>Choose a PIN you will remember. It is verified before unlocking your account.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEnableTfa} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="setup-pin">New 6-digit PIN</Label>
              <Input
                id="setup-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••••"
                className="font-mono tracking-[0.4em] text-center text-lg"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm-pin">Confirm PIN</Label>
              <Input
                id="confirm-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••••"
                className="font-mono tracking-[0.4em] text-center text-lg"
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSetupOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={busy || newPin.length !== 6}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Enable PIN
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Disable 2FA Dialog */}
      <Dialog open={disableOpen} onOpenChange={setDisableOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disable Security PIN</DialogTitle>
            <DialogDescription>Confirm your current 6-digit PIN to turn off 2FA lock.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleDisableTfa} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="current-pin">Current 6-digit PIN</Label>
              <Input
                id="current-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••••"
                className="font-mono tracking-[0.4em] text-center text-lg"
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDisableOpen(false)}>Cancel</Button>
              <Button type="submit" variant="destructive" disabled={busy || currentPin.length !== 6}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Disable PIN
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
