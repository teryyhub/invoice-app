// src/pages/ResetPassword.jsx
// Fixed PKCE password reset supporting ?code=..., ?token_hash=..., and #access_token=...
// Enforces full password rules (8+ chars, uppercase, number) matching checklist.
import { useEffect, useState, useRef } from "react";
import { useNavigate, Link } from "react-router-dom";
import { KeyRound, CheckCircle2, XCircle, Loader2, AlertCircle } from "lucide-react";
import { supabase } from "@/api/supabaseClient";
import { useAuth } from "@/lib/AuthContext";
import { BrandLogo } from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function ResetPassword() {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const [checking, setChecking] = useState(true);
  const [validSession, setValidSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const startedRef = useRef(false);
  const redirectTimerRef = useRef(null);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    let active = true;

    async function verifyLink() {
      try {
        const search = new URLSearchParams(window.location.search);
        const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));

        const code = search.get("code");
        const tokenHash = search.get("token_hash");
        const type = search.get("type") || hash.get("type") || "recovery";
        const accessToken = hash.get("access_token");
        const refreshToken = hash.get("refresh_token");

        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
          window.history.replaceState({}, document.title, window.location.pathname);
          if (active) setValidSession(true);
        } else if (tokenHash && type === "recovery") {
          const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
          if (error) throw error;
          window.history.replaceState({}, document.title, window.location.pathname);
          if (active) setValidSession(true);
        } else if (accessToken && refreshToken) {
          const { error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
          window.history.replaceState({}, document.title, window.location.pathname);
          if (active) setValidSession(true);
        } else {
          // Check if NativeAppHandler already established the recovery session
          const { data } = await supabase.auth.getSession();
          if (active && data?.session) setValidSession(true);
          else if (active) setErrorMsg("Invalid or expired password reset link.");
        }
      } catch (err) {
        if (active) setErrorMsg(err?.message || "Invalid or expired password reset link.");
      } finally {
        if (active) setChecking(false);
      }
    }

    verifyLink();
    return () => {
      active = false;
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, []);

  const hasLen = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasNum = /\d/.test(password);
  const matches = password.length > 0 && password === confirm;
  const canSubmit = hasLen && hasUpper && hasNum && matches;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSubmit) {
      toast.error("Meet all password requirements before saving.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast.success("Password updated! Please sign in with your new password.");
      await signOut();
      redirectTimerRef.current = setTimeout(() => navigate("/login", { replace: true }), 800);
    } catch (err) {
      toast.error(err?.message || "Failed to update password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center bg-background p-4 pt-safe pb-safe">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-card space-y-5">
        <div className="flex justify-center"><BrandLogo size="md" /></div>

        {checking ? (
          <div className="py-8 text-center space-y-3">
            <Loader2 className="h-7 w-7 animate-spin text-primary mx-auto" />
            <p className="text-xs text-muted-foreground">Verifying reset link…</p>
          </div>
        ) : !validSession ? (
          <div className="text-center space-y-4">
            <AlertCircle className="h-10 w-10 text-destructive mx-auto" />
            <h1 className="text-lg font-bold">Link Expired or Invalid</h1>
            <p className="text-xs text-muted-foreground">{errorMsg || "Request a new password reset link from the login page."}</p>
            <Button asChild className="w-full">
              <Link to="/login">Back to Sign In</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="text-center space-y-1">
              <KeyRound className="h-7 w-7 text-primary mx-auto" />
              <h1 className="text-xl font-extrabold">Set New Password</h1>
              <p className="text-xs text-muted-foreground">Choose a strong password for your account.</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="np-pass">New Password</Label>
              <Input id="np-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="np-confirm">Confirm Password</Label>
              <Input id="np-confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="••••••••" required />
            </div>

            <ul className="space-y-1 text-xs rounded-xl bg-muted/50 p-3">
              {[
                { ok: hasLen, text: "At least 8 characters" },
                { ok: hasUpper, text: "One uppercase letter (A–Z)" },
                { ok: hasNum, text: "One number (0–9)" },
                { ok: matches, text: "Passwords match" },
              ].map((r) => (
                <li key={r.text} className={`flex items-center gap-2 ${r.ok ? "text-success" : "text-muted-foreground"}`}>
                  {r.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                  {r.text}
                </li>
              ))}
            </ul>

            <Button type="submit" disabled={busy || !canSubmit} className="w-full h-11">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Update Password
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
