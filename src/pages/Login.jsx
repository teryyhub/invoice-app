// src/pages/Login.jsx
// Executive Fintech split-screen Auth page with deep sapphire showcase panel,
// frosted glass form card, segmented mode switcher, and Google OAuth.
import { useState, useEffect, useRef } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { Loader2, Mail, Lock, ArrowLeft, ShieldCheck, CheckCircle2, Sparkles } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { BrandLogo } from "@/components/shared/PagePrimitives";
import ThemeToggle from "@/components/layout/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

export default function Login() {
  const { user, signIn, signUp, signInWithGoogle, requestPasswordReset } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState("signin"); // 'signin' | 'signup' | 'forgot'
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    if (user) navigate("/dashboard", { replace: true });
  }, [user, navigate]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      toast.error("Please enter your email address.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "forgot") {
        await requestPasswordReset(cleanEmail);
        toast.success(`Password reset link sent to ${cleanEmail}.`);
        setMode("signin");
        return;
      }

      if (password.length < 8 && mode === "signup") {
        toast.error("Password must be at least 8 characters long.");
        return;
      }

      if (mode === "signin") {
        const { error } = await signIn(cleanEmail, password);
        if (error) throw error;
        toast.success("Signed in successfully.");
        navigate("/dashboard", { replace: true });
      } else {
        const { data, error } = await signUp(cleanEmail, password);
        if (error) throw error;
        if (data?.session) {
          toast.success("Account created!");
          navigate("/dashboard", { replace: true });
        } else {
          toast.success("Account created! Check your email for the verification code.");
          navigate("/verify", { state: { email: cleanEmail } });
        }
      }
    } catch (err) {
      toast.error(err?.message || "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setGoogleBusy(true);
    try {
      await signInWithGoogle();
      if (Capacitor.isNativePlatform()) {
        navigate("/dashboard", { replace: true });
      }
    } catch (err) {
      toast.error(err?.message || "Google sign-in failed.");
      setGoogleBusy(false);
    }
  };

  return (
    <div className="min-h-dvh grid grid-cols-1 lg:grid-cols-12 bg-transparent text-foreground pt-safe pb-safe">
      {/* Desktop Deep Sapphire Showcase Panel */}
      <aside className="hidden lg:flex lg:col-span-5 p-4">
        <div className="hero-sapphire flex w-full flex-col justify-between rounded-3xl p-9">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 dot-grid opacity-20" />
          <div className="relative flex items-center justify-between">
            <Link to="/" className="focus-visible:outline-none">
              <BrandLogo showSub inverse size="lg" />
            </Link>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 border border-white/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-sky-200">
              <Sparkles className="h-3 w-3" /> v2 Suite
            </span>
          </div>

          <div className="relative space-y-6 my-8">
            <h2 className="text-3xl font-extrabold leading-[1.12] tracking-[-0.03em] text-white">
              Executive retail billing &amp; finance in one calm workspace.
            </h2>
            <ul className="space-y-3 text-sm text-white/90">
              <li className="flex items-center gap-3">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-400/20 text-emerald-300 shrink-0">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
                Exact paisa-balanced 18% GST splits
              </li>
              <li className="flex items-center gap-3">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-sky-400/20 text-sky-300 shrink-0">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
                Smart Auto / Floor / Ceil EMI schedules
              </li>
              <li className="flex items-center gap-3">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-cyan-400/20 text-cyan-300 shrink-0">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
                Gap-free slab incentive simulation
              </li>
              <li className="flex items-center gap-3">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/15 text-white shrink-0">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                Protected by 6-digit 2FA PIN &amp; RLS
              </li>
            </ul>

            {/* Floating mini summary card */}
            <div className="rounded-2xl border border-white/15 bg-white/10 backdrop-blur-md p-4 space-y-2.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-sky-200">
                <span>Sample Smart Split</span>
                <span>Exact</span>
              </div>
              <div className="flex items-baseline justify-between font-mono text-white">
                <span className="text-xl font-extrabold">₹27,049</span>
                <span className="text-xs text-white/80">7 × ₹3,381 + ₹3,382</span>
              </div>
            </div>
          </div>

          <p className="relative text-xs text-white/70">
            &copy; {new Date().getFullYear()} CM Invoice · Business &amp; GST Suite
          </p>
        </div>
      </aside>

      {/* Right Frosted Auth Form Panel */}
      <div className="lg:col-span-7 flex flex-col">
        <div className="flex items-center justify-between px-4 sm:px-8 py-4">
          <Button asChild variant="ghost" size="sm">
            <Link to="/">
              <ArrowLeft className="h-3.5 w-3.5" /> Home
            </Link>
          </Button>
          <ThemeToggle />
        </div>

        <div className="flex-1 flex items-center justify-center px-4 sm:px-8 py-6">
          <div className="w-full max-w-[420px] rounded-3xl surface-glass p-6 sm:p-8 shadow-elevated space-y-6 animate-fade-up">
            <div className="lg:hidden flex justify-center">
              <BrandLogo showSub size="lg" />
            </div>

            {mode !== "forgot" && (
              <div className="grid grid-cols-2 rounded-xl border border-border/70 bg-muted/55 p-1">
                <button
                  type="button"
                  onClick={() => setMode("signin")}
                  className={`rounded-lg py-2 text-xs font-bold transition-all ${
                    mode === "signin"
                      ? "bg-card text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setMode("signup")}
                  className={`rounded-lg py-2 text-xs font-bold transition-all ${
                    mode === "signup"
                      ? "bg-card text-foreground shadow-soft"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            <div className="space-y-1">
              <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-foreground">
                {mode === "signin"
                  ? "Welcome back"
                  : mode === "signup"
                  ? "Create your account"
                  : "Reset password"}
              </h1>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {mode === "signin"
                  ? "Enter your email and password to open your merchant workspace."
                  : mode === "signup"
                  ? "Start issuing exact GST invoices and tracking incentives in minutes."
                  : "We will send a password recovery link to your registered email."}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="login-email">Email Address</Label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@store.com"
                    className="pl-10 h-11"
                    required
                  />
                </div>
              </div>

              {mode !== "forgot" && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="login-password">Password</Label>
                    {mode === "signin" && (
                      <button
                        type="button"
                        onClick={() => setMode("forgot")}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="login-password"
                      type="password"
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      minLength={mode === "signup" ? 8 : undefined}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="pl-10 h-11"
                      required
                    />
                  </div>
                </div>
              )}

              <Button type="submit" disabled={busy || googleBusy} className="w-full h-11 shadow-glow">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {mode === "signin" ? "Sign In" : mode === "signup" ? "Create Account" : "Send Reset Link"}
              </Button>
            </form>

            {mode !== "forgot" && (
              <>
                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <span className="w-full border-t border-border/80" />
                  </div>
                  <div className="relative flex justify-center text-[10px] uppercase font-bold tracking-[0.14em]">
                    <span className="bg-card px-2.5 text-muted-foreground rounded-full">
                      Or continue with
                    </span>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  onClick={handleGoogle}
                  disabled={busy || googleBusy}
                  className="w-full h-11"
                >
                  {googleBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                      <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6.01-2.19-7-5.14H1.01v3.14C3.05 21.2 7.21 24 12 24z" />
                      <path fill="#FBBC05" d="M5 14.03c-.25-.74-.39-1.53-.39-2.34s.14-1.6.39-2.34V6.21H1.01C.37 7.49 0 8.95 0 11.69s.37 4.2 1.01 5.48L5 14.03z" />
                      <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.08 1.19 15.3 0 12 0 7.21 0 3.05 2.8 1.01 6.86L5 10c.99-2.95 3.75-5.25 7-5.25z" />
                    </svg>
                  )}
                  Continue with Google
                </Button>
              </>
            )}

            {mode === "forgot" && (
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setMode("signin")}
                  className="text-xs font-bold text-primary hover:underline"
                >
                  Back to Sign In
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
