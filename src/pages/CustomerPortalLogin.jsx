// src/pages/CustomerPortalLogin.jsx
// Server-verified Customer Portal login (no plaintext password comparison, no fake sessionStorage bypass).
import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Loader2, LogIn, ArrowLeft, ShieldCheck } from "lucide-react";
import { CustomerPortalUser } from "@/api/customerPortalUsers";
import { BrandLogo } from "@/components/shared/PagePrimitives";
import ThemeToggle from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function CustomerPortalLogin() {
  const navigate = useNavigate();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!loginId.trim() || !password) {
      toast.error("Enter both your Login ID and password.");
      return;
    }
    setLoading(true);
    try {
      const account = await CustomerPortalUser.login(loginId.trim(), password);
      if (!account) {
        toast.error("Invalid portal credentials or account inactive.");
        return;
      }
      sessionStorage.setItem("portal_user", JSON.stringify(account));
      toast.success(`Welcome, ${account.label}!`);
      navigate("/portal/dashboard", { replace: true });
    } catch (err) {
      toast.error(err?.message || "Unable to sign in to Customer Portal.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-transparent text-foreground pt-safe pb-safe">
      <div className="px-3 sm:px-6 pt-3">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between rounded-2xl surface-glass px-4">
          <Link to="/"><BrandLogo size="sm" showSub /></Link>
          <ThemeToggle />
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-3xl surface-glass p-7 shadow-elevated space-y-5 animate-fade-up">
          <div className="text-center space-y-2">
            <div className="brand-mark mx-auto flex h-12 w-12 items-center justify-center rounded-2xl">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <p className="eyebrow text-primary">Read-Only Access</p>
            <h1 className="text-2xl font-extrabold tracking-[-0.03em]">Customer Portal</h1>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Sign in with your store-issued credentials to view invoice records.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="portal-id">Login ID</Label>
              <Input
                id="portal-id"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="Enter your Login ID"
                autoComplete="username"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="portal-pass">Password</Label>
              <Input
                id="portal-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
              />
            </div>
            <Button type="submit" disabled={loading} className="w-full h-11">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
              Sign In to Portal
            </Button>
          </form>

          <div className="pt-3 border-t border-border/60 text-center">
            <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
