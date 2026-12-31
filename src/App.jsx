// src/App.jsx
import { lazy, Suspense, useEffect, useRef } from "react";
import { toast } from "sonner";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClientInstance } from "@/lib/query-client";
import {
  BrowserRouter as Router,
  Route,
  Routes,
  Navigate,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { AuthProvider, useAuth } from "@/lib/AuthContext";
import { ThemeProvider } from "@/lib/ThemeProvider";
import { App as CapacitorApp } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { supabase } from "@/api/supabaseClient";
import SyncBridge from "@/lib/SyncBridge";
import { Toaster } from "@/components/ui/sonner";
import { LoadingScreen } from "@/components/shared/PagePrimitives";
import TfaVerifyModal from "@/components/TfaVerifyModal";

import AppLayout from "./components/layout/AppLayout";
import PublicShell from "./components/layout/PublicShell";

// Route-level code splitting (cuts initial bundle from ~2 MB to ~250 kB)
const HomePage            = lazy(() => import("./pages/HomePage"));
const Dashboard           = lazy(() => import("./pages/Dashboard"));
const GenerateInvoice     = lazy(() => import("./pages/GenerateInvoice"));
const InvoiceList         = lazy(() => import("./pages/InvoiceList"));
const InvoiceView         = lazy(() => import("./pages/InvoiceView"));
const VendorSettings      = lazy(() => import("./pages/VendorSettings"));
const Reports             = lazy(() => import("./pages/Reports"));
const Statistics          = lazy(() => import("./pages/Statistics"));
const Customers           = lazy(() => import("./pages/Customers"));
const CustomerDetail      = lazy(() => import("./pages/CustomerDetail"));
const ProfileSettings     = lazy(() => import("./pages/ProfileSettings"));
const EmiCalculator       = lazy(() => import("./pages/EmiCalculator"));
const IncentiveCalculator = lazy(() => import("./pages/IncentiveCalculator"));
const Login               = lazy(() => import("./pages/Login"));
const VerifyOtp           = lazy(() => import("./pages/VerifyOtp"));
const ResetPassword       = lazy(() => import("./pages/ResetPassword"));
const AdminPanel          = lazy(() => import("./pages/AdminPanel"));
const AuthAdminCallback   = lazy(() => import("./pages/AuthAdminCallback"));
const CustomerPortalLogin = lazy(() => import("./pages/CustomerPortalLogin"));
const CustomerPortal      = lazy(() => import("./pages/CustomerPortal"));
const PrivacyPolicy       = lazy(() => import("./pages/PrivacyNotice"));
const TermsOfService      = lazy(() => import("./pages/TermsOfService"));
const Help                = lazy(() => import("./pages/Help"));

const handledUrls = new Set();
const exchangedCodes = new Map();

const SELF_HANDLED_AUTH_PATHS = ["/admin-callback", "/reset-password", "/verify"];

function NativeAppHandler() {
  const navigate = useNavigate();
  const location = useLocation();
  const navigateRef = useRef(navigate);
  const pathRef = useRef(location.pathname);

  useEffect(() => {
    navigateRef.current = navigate;
    pathRef.current = location.pathname;
  });

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const handleDeepLink = async (url) => {
      if (!url || handledUrls.has(url)) return;
      const isAuthLink =
        url.includes("auth-callback") ||
        url.includes("reset-password") ||
        url.includes("admin-callback");
      if (!isAuthLink) return;
      handledUrls.add(url);

      try {
        await Browser.close();
      } catch {
        // ignore
      }

      try {
        const u = new URL(url);
        const hashParams = new URLSearchParams((u.hash || "").replace(/^#/, ""));
        const authError =
          u.searchParams.get("error_description") ||
          hashParams.get("error_description") ||
          u.searchParams.get("error") ||
          hashParams.get("error");

        if (authError) {
          toast.error("Auth error: " + authError, { duration: 6000 });
          return;
        }

        const isResetFlow =
          url.includes("reset-password") ||
          u.searchParams.get("flow") === "reset-password" ||
          hashParams.get("type") === "recovery";

        const code = u.searchParams.get("code");
        const access_token = hashParams.get("access_token");
        const refresh_token = hashParams.get("refresh_token");

        let authResult = null;
        if (code) {
          authResult = await supabase.auth.exchangeCodeForSession(code);
        } else if (access_token && refresh_token) {
          authResult = await supabase.auth.setSession({ access_token, refresh_token });
        } else {
          toast.error("Callback missing code or tokens", { duration: 6000 });
          return;
        }

        if (authResult?.error) {
          toast.error("Session failed: " + authResult.error.message, { duration: 6000 });
          return;
        }

        navigateRef.current(isResetFlow ? "/reset-password" : "/dashboard", { replace: true });
      } catch (err) {
        toast.error("Deep link error: " + (err?.message || String(err)), { duration: 6000 });
      }
    };

    const urlSub = CapacitorApp.addListener("appUrlOpen", ({ url }) => handleDeepLink(url));
    CapacitorApp.getLaunchUrl().then((res) => {
      if (res?.url) handleDeepLink(res.url);
    });

    const backSub = CapacitorApp.addListener("backButton", ({ canGoBack }) => {
      const p = pathRef.current;
      if (p === "/" || p === "/dashboard" || p === "/login") {
        CapacitorApp.minimizeApp();
      } else if (canGoBack) {
        navigateRef.current(-1);
      } else {
        navigateRef.current("/dashboard");
      }
    });

    return () => {
      urlSub.then((l) => l.remove());
      backSub.then((l) => l.remove());
    };
  }, []);

  return null;
}

function WebAuthCallbackHandler() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    if (SELF_HANDLED_AUTH_PATHS.includes(location.pathname)) return;

    const params = new URLSearchParams(location.search);
    const code = params.get("code");
    if (!code) return;

    // Single-flight promise survives React StrictMode double-mount cleanly
    if (!exchangedCodes.has(code)) {
      exchangedCodes.set(code, supabase.auth.exchangeCodeForSession(code));
    }

    let active = true;
    exchangedCodes
      .get(code)
      .then(({ error }) => {
        if (!active) return;
        window.history.replaceState({}, document.title, location.pathname);
        if (error) {
          toast.error("Sign-in error: " + error.message, { duration: 5000 });
          navigate("/", { replace: true });
          return;
        }
        navigate("/dashboard", { replace: true });
      })
      .catch((err) => {
        if (!active) return;
        toast.error("Sign-in error: " + (err?.message || String(err)), { duration: 5000 });
        navigate("/", { replace: true });
      });

    return () => {
      active = false;
    };
  }, [location.pathname, location.search, navigate]);

  return null;
}

const FullPageLoader = () => (
  <div className="fixed inset-0 flex items-center justify-center bg-background">
    <LoadingScreen label="Loading workspace..." />
  </div>
);

// Smart wrapper: uses MerchantShell when signed in, PublicShell when logged out
function SmartToolShell({ children }) {
  const { isLoadingAuth, user } = useAuth();
  if (isLoadingAuth) return <FullPageLoader />;
  return user ? <AppLayout>{children}</AppLayout> : <PublicShell>{children}</PublicShell>;
}

const RootRoute = () => {
  const { isLoadingAuth, user } = useAuth();
  if (isLoadingAuth) return <FullPageLoader />;
  return user ? <Navigate to="/dashboard" replace /> : <HomePage />;
};

// Strictly gates protected routes including /invoice/:id and /admin behind auth + 2FA
function ProtectedGate({ children }) {
  const { isLoadingAuth, user, tfaRequired } = useAuth();
  if (isLoadingAuth) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  if (tfaRequired) return <TfaVerifyModal />;
  return children;
}

const AuthenticatedApp = () => {
  const { isLoadingAuth, user } = useAuth();
  if (isLoadingAuth) return <FullPageLoader />;
  if (!user) return <Navigate to="/" replace />;

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="dashboard"        element={<Dashboard />} />
        <Route path="generate"         element={<GenerateInvoice />} />
        <Route path="invoices"         element={<InvoiceList />} />
        <Route path="settings"         element={<VendorSettings />} />
        <Route path="reports"          element={<Reports />} />
        <Route path="customers"        element={<Customers />} />
        <Route path="customer/:mobile" element={<CustomerDetail />} />
        <Route path="profile"          element={<ProfileSettings />} />
        <Route path="statistics"       element={<Statistics />} />
        <Route path="admin"            element={<AdminPanel />} />
      </Route>
      <Route
        path="invoice/:id"
        element={
          <ProtectedGate>
            <InvoiceView />
          </ProtectedGate>
        }
      />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
};

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={queryClientInstance}>
          <Router>
            <NativeAppHandler />
            <WebAuthCallbackHandler />
            <Suspense fallback={<FullPageLoader />}>
              <Routes>
                {/* Public Landing & Auth */}
                <Route path="/"               element={<RootRoute />} />
                <Route path="/login"          element={<Login />} />
                <Route path="/verify"         element={<VerifyOtp />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/admin-callback" element={<AuthAdminCallback />} />

                {/* Public Legal & Help */}
                <Route path="/privacypolicy"    element={<PublicShell><PrivacyPolicy /></PublicShell>} />
                <Route path="/privacy-policy"   element={<PublicShell><PrivacyPolicy /></PublicShell>} />
                <Route path="/termsofservice"   element={<PublicShell><TermsOfService /></PublicShell>} />
                <Route path="/terms-of-service" element={<PublicShell><TermsOfService /></PublicShell>} />
                <Route path="/help"             element={<SmartToolShell><Help /></SmartToolShell>} />

                {/* Dual-mode Calculators (MerchantShell when signed in, PublicShell when logged out) */}
                <Route path="/emi-calculator"       element={<SmartToolShell><EmiCalculator /></SmartToolShell>} />
                <Route path="/incentive-calculator" element={<SmartToolShell><IncentiveCalculator /></SmartToolShell>} />

                {/* Customer Portal */}
                <Route path="/portal"           element={<CustomerPortalLogin />} />
                <Route path="/portal/dashboard" element={<CustomerPortal />} />

                {/* Authenticated App */}
                <Route path="/*" element={<AuthenticatedApp />} />
              </Routes>
            </Suspense>
          </Router>

          <SyncBridge />
          <Toaster />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
