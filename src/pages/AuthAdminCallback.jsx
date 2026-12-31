// src/pages/AuthAdminCallback.jsx
// Fixed impersonation callback: clears prior user's cache/Dexie DB, strips tokens from URL,
// never treats an existing stale session as success, and handles React StrictMode safely.
import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Loader2, AlertCircle } from "lucide-react";
import { supabase } from "@/api/supabaseClient";
import { useAuth } from "@/lib/AuthContext";
import { Button } from "@/components/ui/button";

let activePromise = null;

export default function AuthAdminCallback() {
  const navigate = useNavigate();
  const { user, clearLocalSessionState, checkTfaRequirement } = useAuth();
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    const search = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));

    const runExchange = async () => {
      const authErr =
        search.get("error_description") ||
        hash.get("error_description") ||
        search.get("error") ||
        hash.get("error");
      if (authErr) throw new Error(authErr);

      const code = search.get("code");
      const tokenHash = search.get("token_hash");
      const otpType = search.get("type");
      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");

      if (!code && !tokenHash && !(accessToken && refreshToken)) {
        throw new Error("Callback link is missing required authentication tokens.");
      }

      // Wipe previous user's cache/sync state BEFORE establishing the target session
      clearLocalSessionState?.(user?.id);

      let result;
      if (code) {
        result = await supabase.auth.exchangeCodeForSession(code);
      } else if (tokenHash && ["magiclink", "recovery", "email"].includes(otpType || "")) {
        result = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: otpType });
      } else if (accessToken && refreshToken) {
        result = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      } else {
        throw new Error("Unsupported callback link format.");
      }

      if (result?.error || !result?.data?.session?.user) {
        throw new Error(result?.error?.message || "Failed to establish session.");
      }

      // Remove sensitive tokens from browser URL bar & history
      window.history.replaceState({}, document.title, window.location.pathname);
      await checkTfaRequirement?.(result.data.session.user.id);
      return true;
    };

    if (!activePromise) activePromise = runExchange();

    activePromise
      .then(() => {
        if (mounted) navigate("/dashboard", { replace: true });
      })
      .catch((err) => {
        window.history.replaceState({}, document.title, window.location.pathname);
        if (mounted) setError(err?.message || "Verification failed.");
      })
      .finally(() => {
        activePromise = null;
      });

    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="min-h-dvh flex items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 text-center shadow-card space-y-4">
        {error ? (
          <>
            <AlertCircle className="h-10 w-10 text-destructive mx-auto" />
            <h1 className="text-lg font-bold">Sign-In Link Failed</h1>
            <p className="text-xs text-muted-foreground">{error}</p>
            <Button asChild className="w-full">
              <Link to="/login">Return to Login</Link>
            </Button>
          </>
        ) : (
          <>
            <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
            <h1 className="text-base font-bold">Establishing Session…</h1>
            <p className="text-xs text-muted-foreground">Clearing previous cache and verifying link.</p>
          </>
        )}
      </div>
    </div>
  );
}
