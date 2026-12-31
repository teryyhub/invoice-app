// src/components/TfaVerifyModal.jsx
// Blocking 2FA PIN gate with dark-mode support, live lockout countdown, and safe sign-out.
import { useState, useEffect } from "react";
import { Lock, AlertCircle, ShieldAlert, Loader2, LogOut } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function TfaVerifyModal() {
  const { verifyTfaPin, signOut, tfaProfile } = useAuth();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [now, setNow] = useState(Date.now());

  const lockedUntilMs = tfaProfile?.pin_locked_until
    ? new Date(tfaProfile.pin_locked_until).getTime()
    : 0;
  const isLocked = lockedUntilMs > now;
  const remainingMins = isLocked ? Math.max(1, Math.ceil((lockedUntilMs - now) / 60000)) : 0;

  useEffect(() => {
    if (!isLocked) return;
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, [isLocked]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (pin.length !== 6) {
      setError("Please enter all 6 digits.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      await verifyTfaPin(pin);
    } catch (err) {
      setError(err?.message || "Verification failed.");
      setPin("");
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tfa-modal-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-background/95 backdrop-blur-md p-4"
    >
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Lock className="h-6 w-6" />
          </div>
          <h2 id="tfa-modal-title" className="text-lg font-extrabold text-foreground">
            Security Verification
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Enter your 6-digit security PIN to unlock your workspace.
          </p>
        </div>

        {isLocked ? (
          <div className="mt-5 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-center space-y-2">
            <ShieldAlert className="h-7 w-7 text-destructive mx-auto" />
            <p className="text-sm font-bold text-destructive">Account Temporarily Locked</p>
            <p className="text-xs text-muted-foreground">
              Too many failed attempts. Please wait <strong className="text-foreground">{remainingMins} minute{remainingMins > 1 ? "s" : ""}</strong> and try again.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="tfa-pin-input" className="sr-only">
                6-digit security PIN
              </label>
              <Input
                id="tfa-pin-input"
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="• • • • • •"
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.replace(/\D/g, "").slice(0, 6));
                  setError("");
                }}
                autoFocus
                className="h-12 text-center font-mono text-2xl tracking-[0.5em]"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" disabled={loading || pin.length !== 6} className="w-full h-11">
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Verify &amp; Unlock
            </Button>
          </form>
        )}

        <div className="mt-4 pt-4 border-t border-border text-center">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            disabled={signingOut}
            className="text-muted-foreground hover:text-destructive"
          >
            {signingOut ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
            Sign out instead
          </Button>
        </div>
      </div>
    </div>
  );
}
