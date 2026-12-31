// src/pages/VerifyOtp.jsx
// Complete email OTP verification page (handles refresh cleanly via editable email + resend).
import { useState } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { Loader2, MailCheck, ArrowLeft } from "lucide-react";
import { supabase } from "@/api/supabaseClient";
import { useAuth } from "@/lib/AuthContext";
import { BrandLogo } from "@/components/shared/PagePrimitives";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function VerifyOtp() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const { verifyOtp } = useAuth();

  const [email, setEmail] = useState(state?.email || "");
  const [otp, setOtp] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    const cleanOtp = otp.replace(/\D/g, "");
    if (!cleanEmail) return toast.error("Enter your email address.");
    if (cleanOtp.length !== 6) return toast.error("Enter the 6-digit verification code.");

    setBusy(true);
    try {
      await verifyOtp(cleanEmail, cleanOtp, "signup");
      toast.success("Email verified! Welcome.");
      navigate("/dashboard", { replace: true });
    } catch (err) {
      toast.error(err?.message || "Invalid verification code.");
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) return toast.error("Enter your email address first.");
    setResending(true);
    try {
      const { error } = await supabase.auth.resend({ type: "signup", email: cleanEmail });
      if (error) throw error;
      toast.success("Verification code resent.");
    } catch (err) {
      toast.error(err?.message || "Could not resend code.");
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-dvh flex items-center justify-center bg-background p-4 pt-safe pb-safe">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-card space-y-5">
        <div className="flex justify-center"><BrandLogo size="md" /></div>
        <div className="text-center space-y-1">
          <MailCheck className="h-8 w-8 text-primary mx-auto" />
          <h1 className="text-xl font-extrabold">Verify Email</h1>
          <p className="text-xs text-muted-foreground">Enter the 6-digit code sent to your inbox.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="otp-email">Email</Label>
            <Input id="otp-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@store.com" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="otp-code">6-Digit Code</Label>
            <Input
              id="otp-code"
              inputMode="numeric"
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="123456"
              className="font-mono text-center text-2xl tracking-[0.4em]"
              required
            />
          </div>
          <Button type="submit" disabled={busy || otp.length !== 6} className="w-full h-11">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Verify &amp; Continue
          </Button>
        </form>

        <div className="flex items-center justify-between text-xs pt-2 border-t border-border/60">
          <Link to="/login" className="inline-flex items-center gap-1 text-muted-foreground hover:text-primary">
            <ArrowLeft className="h-3.5 w-3.5" /> Login
          </Link>
          <button type="button" onClick={handleResend} disabled={resending} className="font-semibold text-primary hover:underline">
            {resending ? "Sending…" : "Resend code"}
          </button>
        </div>
      </div>
    </div>
  );
}
