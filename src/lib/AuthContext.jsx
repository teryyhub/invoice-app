// src/lib/AuthContext.jsx
import { createContext, useContext, useEffect, useState, useRef, useCallback } from "react";
import { supabase } from "@/api/supabaseClient";
import { queryClientInstance } from "@/lib/query-client";
import { setSyncUser, clearSyncUser } from "@/lib/localDb";
import { stopSync, wipeIfSynced } from "@/lib/sync";
import { Capacitor } from "@capacitor/core";
import { GoogleSignIn } from "@capawesome/capacitor-google-sign-in";

const AuthContext = createContext(null);

const GOOGLE_WEB_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ||
  "54020713640-1an1acs3hpnl79747u0uldu7m2f0aq4m.apps.googleusercontent.com";

const CACHED_USER_KEY = "cached_auth_user";
const tfaCacheKey = (id) => `tfa_profile_cache_${id}`;
const TFA_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min cache cuts redundant profiles SELECT egress

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function writeJson(key, value) {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}
const readCachedUser = () => readJson(CACHED_USER_KEY);

function rememberUser(u) {
  if (!u?.id) return;
  setSyncUser(u.id);
  writeJson(CACHED_USER_KEY, {
    id: u.id,
    email: u.email,
    user_metadata: u.user_metadata,
    app_metadata: u.app_metadata,
  });
}

async function hashPin(pin) {
  const encoder = new TextEncoder();
  const data = encoder.encode(pin);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function withTimeout(promise, ms, fallback) {
  let timer;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function isRecoveryFlow() {
  if (typeof window === "undefined") return false;
  return (
    window.location.hash.includes("type=recovery") ||
    window.location.pathname === "/reset-password"
  );
}

function isOfflineLikeError(error) {
  if (!error) return false;
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  return (
    error.message === "timeout" ||
    error.name === "AuthRetryableFetchError" ||
    /fetch|network|failed to/i.test(error.message || "")
  );
}

function isMissingRpcError(err) {
  const msg = String(err?.message || "");
  return err?.code === "PGRST202" || err?.code === "42883" || /function .* does not exist/i.test(msg);
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tfaProfile, setTfaProfile] = useState(null);
  const [tfaRequired, setTfaRequired] = useState(false);
  const tfaProfileRef = useRef(null);
  const tfaLoadedAtRef = useRef({ userId: null, ts: 0 });
  const prevUserIdRef = useRef(null);

  const loadTfaProfile = useCallback(async (userId, { force = false } = {}) => {
    if (!userId) {
      setTfaProfile(null);
      tfaProfileRef.current = null;
      return null;
    }
    // Reuse fresh in-memory profile for 10 min (avoids redundant Postgres hits on ProfileSettings)
    if (
      !force &&
      tfaLoadedAtRef.current.userId === userId &&
      tfaProfileRef.current &&
      Date.now() - tfaLoadedAtRef.current.ts < TFA_CACHE_TTL_MS
    ) {
      return tfaProfileRef.current;
    }
    const useCached = () => {
      const cached = readJson(tfaCacheKey(userId));
      setTfaProfile(cached);
      tfaProfileRef.current = cached;
      return cached;
    };
    try {
      const result = await withTimeout(
        supabase
          .from("profiles")
          .select("is_admin, tfa_enabled, last_tfa_verified, failed_tfa_attempts, pin_locked_until")
          .eq("id", userId)
          .single(),
        4500,
        { data: null, error: { message: "timeout" } }
      );
      const { data, error } = result || {};
      if (error) {
        console.warn("loadTfaProfile:", error.message);
        return useCached();
      }
      writeJson(tfaCacheKey(userId), data);
      setTfaProfile(data);
      tfaProfileRef.current = data;
      tfaLoadedAtRef.current = { userId, ts: Date.now() };
      return data;
    } catch (e) {
      console.warn("loadTfaProfile exception:", e);
      return useCached();
    }
  }, []);

  const checkTfaRequirement = useCallback(
    async (userId) => {
      try {
        const profile = await loadTfaProfile(userId);
        if (!profile) {
          // If offline cache previously indicated TFA enabled, fail closed
          const cached = readJson(tfaCacheKey(userId));
          const failClosed = Boolean(cached?.tfa_enabled);
          setTfaRequired(failClosed);
          return failClosed;
        }
        if (!profile.tfa_enabled) {
          setTfaRequired(false);
          return false;
        }
        if (!profile.last_tfa_verified) {
          setTfaRequired(true);
          return true;
        }
        const days = (Date.now() - new Date(profile.last_tfa_verified).getTime()) / 86400000;
        const needed = !Number.isFinite(days) || days > 7;
        setTfaRequired(needed);
        return needed;
      } catch (e) {
        console.warn("checkTfaRequirement:", e);
        const cached = readJson(tfaCacheKey(userId));
        const failClosed = Boolean(cached?.tfa_enabled);
        setTfaRequired(failClosed);
        return failClosed;
      }
    },
    [loadTfaProfile]
  );

  const clearLocalSessionState = useCallback((oldUserId) => {
    stopSync();
    clearSyncUser();
    if (oldUserId) writeJson(tfaCacheKey(oldUserId), null);
    writeJson(CACHED_USER_KEY, null);
    queryClientInstance.clear();
    setTfaProfile(null);
    tfaProfileRef.current = null;
    tfaLoadedAtRef.current = { userId: null, ts: 0 };
    setTfaRequired(false);
  }, []);

  useEffect(() => {
    let isMounted = true;

    if (Capacitor.isNativePlatform()) {
      GoogleSignIn.initialize({
        clientId: GOOGLE_WEB_CLIENT_ID,
        scopes: ["profile", "email"],
      }).catch((err) => {
        console.error("GoogleSignIn.initialize failed:", err);
      });
    }

    async function initAuth() {
      try {
        const result = await withTimeout(
          supabase.auth.getSession(),
          5000,
          { data: { session: null }, error: { message: "timeout" } }
        );

        if (!isMounted) return;

        if (result?.error) {
          const cached = readCachedUser();
          if (cached && isOfflineLikeError(result.error)) {
            prevUserIdRef.current = cached.id;
            rememberUser(cached);
            setUser(cached);
            if (!isRecoveryFlow()) await checkTfaRequirement(cached.id);
            return;
          }
          await supabase.auth.signOut().catch(() => {});
          clearLocalSessionState(cached?.id);
          setUser(null);
          return;
        }

        const session = result?.data?.session ?? null;
        const currentUser = session?.user ?? null;
        if (currentUser) {
          prevUserIdRef.current = currentUser.id;
          rememberUser(currentUser);
          setUser(currentUser);
          if (!isRecoveryFlow()) await checkTfaRequirement(currentUser.id);
        } else {
          setUser(null);
        }
      } catch (e) {
        console.warn("Auth initialization exception:", e);
        const cached = readCachedUser();
        if (cached && (typeof navigator === "undefined" || !navigator.onLine)) {
          prevUserIdRef.current = cached.id;
          rememberUser(cached);
          setUser(cached);
          if (!isRecoveryFlow()) await checkTfaRequirement(cached.id);
        } else {
          setUser(null);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED") return;
      if (!isMounted) return;

      if (!session && event !== "SIGNED_OUT") {
        // Keep cached user only when actually offline
        if (typeof navigator !== "undefined" && !navigator.onLine && readCachedUser()) return;
      }

      const currentUser = session?.user ?? null;

      if (event === "SIGNED_OUT") {
        const oldId = prevUserIdRef.current || readCachedUser()?.id;
        prevUserIdRef.current = null;
        clearLocalSessionState(oldId);
        setUser(null);
        setLoading(false);
        return;
      }

      if (currentUser && prevUserIdRef.current && prevUserIdRef.current !== currentUser.id) {
        clearLocalSessionState(prevUserIdRef.current);
      }

      if (currentUser) {
        prevUserIdRef.current = currentUser.id;
        rememberUser(currentUser);
        setUser(currentUser);
      } else {
        setUser(null);
      }

      if (event === "PASSWORD_RECOVERY") {
        setLoading(false);
        return;
      }

      // Defer Supabase queries outside the auth callback to prevent v2 deadlocks
      if (event === "SIGNED_IN" && currentUser && !isRecoveryFlow()) {
        setTimeout(() => {
          if (!isMounted) return;
          checkTfaRequirement(currentUser.id).finally(() => {
            if (isMounted) setLoading(false);
          });
        }, 0);
      } else {
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, [checkTfaRequirement, clearLocalSessionState]);

  const signIn = useCallback(
    async (email, password) => {
      const res = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (res?.data?.user && prevUserIdRef.current && prevUserIdRef.current !== res.data.user.id) {
        clearLocalSessionState(prevUserIdRef.current);
      }
      return res;
    },
    [clearLocalSessionState]
  );

  const signUp = useCallback((email, password) => {
    const redirectTo = Capacitor.isNativePlatform()
      ? "com.cminvoice.app://auth-callback"
      : `${window.location.origin}/dashboard`;
    return supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: redirectTo },
    });
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (Capacitor.isNativePlatform()) {
      const googleResult = await GoogleSignIn.signIn();
      const idToken = googleResult?.idToken;
      if (!idToken) throw new Error("Google sign-in did not return an ID token.");

      const { data, error } = await supabase.auth.signInWithIdToken({
        provider: "google",
        token: idToken,
      });
      if (error) throw error;
      if (data?.user) {
        if (prevUserIdRef.current && prevUserIdRef.current !== data.user.id) {
          clearLocalSessionState(prevUserIdRef.current);
        }
        prevUserIdRef.current = data.user.id;
        rememberUser(data.user);
        setUser(data.user);
        if (!isRecoveryFlow()) await checkTfaRequirement(data.user.id);
      }
      return data;
    }

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    if (error) throw error;
    return data;
  }, [clearLocalSessionState, checkTfaRequirement]);

  const signOut = useCallback(async ({ forceWipe = false } = {}) => {
    const oldId = prevUserIdRef.current || user?.id;
    try {
      if (Capacitor.isNativePlatform()) {
        await GoogleSignIn.signOut().catch(() => {});
      }
      stopSync();
      await wipeIfSynced({ force: forceWipe });
    } catch (e) {
      console.warn("Pre-signOut cleanup warning:", e);
    } finally {
      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.warn("supabase signOut warning:", e);
      }
      prevUserIdRef.current = null;
      clearLocalSessionState(oldId);
      setUser(null);
    }
  }, [user?.id, clearLocalSessionState]);

  const verifyOtp = useCallback(async (email, token, type = "signup") => {
    const { data, error } = await supabase.auth.verifyOtp({
      email: String(email || "").trim(),
      token: String(token || "").replace(/\D/g, ""),
      type,
    });
    if (error) throw error;
    return data;
  }, []);

  const requestPasswordReset = useCallback(async (email) => {
    const redirectTo = Capacitor.isNativePlatform()
      ? "com.cminvoice.app://auth-callback?flow=reset-password"
      : `${window.location.origin}/reset-password`;
    const { error } = await supabase.auth.resetPasswordForEmail(String(email || "").trim(), {
      redirectTo,
    });
    if (error) throw error;
    return true;
  }, []);

  const setupTfaPin = useCallback(
    async (pin) => {
      if (!user?.id) throw new Error("Not signed in.");
      if (!/^\d{6}$/.test(pin)) throw new Error("PIN must be exactly 6 digits.");

      // Prefer server-side bcrypt RPC when deployed
      const { error: rpcErr } = await supabase.rpc("setup_tfa_pin", { p_pin: pin });
      if (rpcErr && !isMissingRpcError(rpcErr)) {
        throw new Error(rpcErr.message);
      }
      if (rpcErr && isMissingRpcError(rpcErr)) {
        const hash = await hashPin(pin);
        const { error } = await supabase
          .from("profiles")
          .update({
            tfa_enabled: true,
            pin_hash: hash,
            last_tfa_verified: new Date().toISOString(),
            failed_tfa_attempts: 0,
            pin_locked_until: null,
          })
          .eq("id", user.id);
        if (error) throw new Error(error.message);
      }

      await loadTfaProfile(user.id, { force: true });
      setTfaRequired(false);
    },
    [user?.id, loadTfaProfile]
  );

  const verifyTfaPin = useCallback(
    async (pin) => {
      if (!user?.id) throw new Error("Not signed in.");
      if (!/^\d{6}$/.test(pin)) throw new Error("Enter your 6-digit PIN.");

      // Prefer server-side bcrypt RPC when deployed
      const { data: rpcRes, error: rpcErr } = await supabase.rpc("verify_tfa_pin", { p_pin: pin });
      if (!rpcErr && rpcRes) {
        if (!rpcRes.ok) {
          await loadTfaProfile(user.id);
          if (rpcRes.locked_until) {
            const mins = Math.max(1, Math.ceil((new Date(rpcRes.locked_until).getTime() - Date.now()) / 60000));
            throw new Error(`PIN locked. Try again in ${mins} minute${mins > 1 ? "s" : ""}.`);
          }
          throw new Error(rpcRes.error || "Incorrect PIN. Please try again.");
        }
        await loadTfaProfile(user.id, { force: true });
        setTfaRequired(false);
        return { success: true };
      }
      if (rpcErr && !isMissingRpcError(rpcErr)) {
        throw new Error(rpcErr.message);
      }

      // Compatibility path before SQL migration is applied
      const profile = tfaProfileRef.current;
      if (profile?.pin_locked_until) {
        const lockedUntil = new Date(profile.pin_locked_until);
        if (Date.now() < lockedUntil.getTime()) {
          const mins = Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 60000));
          throw new Error(`PIN locked. Try again in ${mins} minute${mins > 1 ? "s" : ""}.`);
        }
      }
      const { data, error } = await supabase
        .from("profiles")
        .select("pin_hash")
        .eq("id", user.id)
        .single();
      if (error || !data?.pin_hash) throw new Error("PIN not set up.");

      const inputHash = await hashPin(pin);
      if (inputHash !== data.pin_hash) {
        await supabase.rpc("increment_tfa_failures", { user_id: user.id }).catch(() => {});
        await loadTfaProfile(user.id);
        throw new Error("Incorrect PIN. Please try again.");
      }

      const { error: updateErr } = await supabase
        .from("profiles")
        .update({
          last_tfa_verified: new Date().toISOString(),
          failed_tfa_attempts: 0,
          pin_locked_until: null,
        })
        .eq("id", user.id);
      if (updateErr) throw new Error(updateErr.message);
      await loadTfaProfile(user.id, { force: true });
      setTfaRequired(false);
      return { success: true };
    },
    [user?.id, loadTfaProfile]
  );

  const disableTfa = useCallback(
    async (currentPin) => {
      if (!user?.id) throw new Error("Not signed in.");

      if (currentPin) {
        const { data: rpcRes, error: rpcErr } = await supabase.rpc("disable_tfa_pin", { p_pin: currentPin });
        if (!rpcErr && rpcRes) {
          if (!rpcRes.ok) {
            await loadTfaProfile(user.id);
            throw new Error(rpcRes.error || "Incorrect PIN.");
          }
          await loadTfaProfile(user.id, { force: true });
          setTfaRequired(false);
          return;
        }
        if (rpcErr && !isMissingRpcError(rpcErr)) throw new Error(rpcErr.message);
        await verifyTfaPin(currentPin);
      }

      const { error } = await supabase
        .from("profiles")
        .update({
          tfa_enabled: false,
          pin_hash: null,
          last_tfa_verified: null,
          failed_tfa_attempts: 0,
          pin_locked_until: null,
        })
        .eq("id", user.id);
      if (error) throw new Error(error.message);
      await loadTfaProfile(user.id);
      setTfaRequired(false);
    },
    [user?.id, loadTfaProfile, verifyTfaPin]
  );

  const isAdmin = Boolean(tfaProfile?.is_admin);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdmin,
        loading,
        isLoadingAuth: loading,
        tfaProfile,
        tfaRequired,
        setTfaRequired,
        signIn,
        signUp,
        signOut,
        signInWithGoogle,
        verifyOtp,
        requestPasswordReset,
        setupTfaPin,
        verifyTfaPin,
        disableTfa,
        checkTfaRequirement,
        loadTfaProfile,
        clearLocalSessionState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
