// api/admin-impersonate.js
import { createClient } from "@supabase/supabase-js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getAllowedOrigins() {
  const configured = (process.env.ALLOWED_ORIGINS || "https://sivacholainvoices.vercel.app")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return configured;
}

function applyCors(req, res) {
  const origin = req.headers?.origin || "";
  const allowed = getAllowedOrigins();
  if (origin && allowed.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
}

export default async function handler(req, res) {
  applyCors(req, res);

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!SUPABASE_URL || !SERVICE_KEY) {
    return res.status(500).json({ error: "Server configuration unavailable" });
  }

  // Strictly read Bearer JWT from Authorization header
  const authHeader = req.headers?.authorization || req.headers?.Authorization || "";
  if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing authorization bearer token" });
  }
  const callerToken = authHeader.slice(7).trim();
  if (!callerToken) {
    return res.status(401).json({ error: "Empty bearer token" });
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const targetUserId = String(body.target_user_id || "").trim();
  if (!UUID_RE.test(targetUserId)) {
    return res.status(400).json({ error: "Invalid target user ID" });
  }

  try {
    const adminClient = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Cryptographically verify caller JWT with Supabase Auth server
    const { data: callerData, error: callerError } = await adminClient.auth.getUser(callerToken);
    if (callerError || !callerData?.user?.id) {
      return res.status(401).json({ error: "Invalid or expired session" });
    }
    const callerId = callerData.user.id;

    // 2. Prevent self-impersonation
    if (callerId === targetUserId) {
      return res.status(400).json({ error: "Cannot impersonate your own account" });
    }

    // 3. Verify caller holds server-side admin flag
    const { data: callerProfile, error: profileErr } = await adminClient
      .from("profiles")
      .select("is_admin")
      .eq("id", callerId)
      .single();
    if (profileErr || !callerProfile?.is_admin) {
      return res.status(403).json({ error: "Admin access required" });
    }

    // 4. Fetch target user & disallow impersonating another admin
    const { data: targetProfile } = await adminClient
      .from("profiles")
      .select("is_admin")
      .eq("id", targetUserId)
      .single();
    if (targetProfile?.is_admin) {
      return res.status(403).json({ error: "Impersonating another administrator is blocked" });
    }

    const { data: userData, error: userError } = await adminClient.auth.admin.getUserById(targetUserId);
    if (userError || !userData?.user?.email) {
      return res.status(404).json({ error: "Target user not found" });
    }

    const redirectOrigin = getAllowedOrigins().includes(req.headers?.origin)
      ? req.headers.origin
      : getAllowedOrigins()[0];

    const { data: linkData, error: linkError } = await adminClient.auth.admin.generateLink({
      type: "magiclink",
      email: userData.user.email,
      options: { redirectTo: `${redirectOrigin}/admin-callback` },
    });

    if (linkError || !linkData?.properties?.action_link) {
      console.error("[admin-impersonate] generateLink failed", { callerId, targetUserId, err: linkError?.message });
      return res.status(500).json({ error: "Failed to generate sign-in link" });
    }

    // Best-effort audit log (does not fail if audit table is not yet migrated)
    try {
      await adminClient.from("admin_audit_logs").insert({
        admin_id: callerId,
        action: "impersonate_link_created",
        target_user_id: targetUserId,
      });
    } catch {
      // ignore if table absent
    }

    return res.status(200).json({ link: linkData.properties.action_link });
  } catch (err) {
    console.error("[admin-impersonate] unexpected error", err);
    return res.status(500).json({ error: "Request failed" });
  }
}
