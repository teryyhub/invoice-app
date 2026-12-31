// supabase/functions/admin-impersonate/index.ts
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getAllowedOrigins(): string[] {
  return (Deno.env.get("ALLOWED_ORIGINS") ?? "https://sivacholainvoices.vercel.app")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = getAllowedOrigins();
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };
  if (origin && allowed.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = corsHeaders(origin);

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers });
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers });
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: callerData, error: callerError } = await supabaseAdmin.auth.getUser(token);
    if (callerError || !callerData?.user) {
      return new Response(JSON.stringify({ error: "Invalid or expired session" }), { status: 401, headers });
    }

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("is_admin")
      .eq("id", callerData.user.id)
      .single();
    if (!profile?.is_admin) {
      return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers });
    }

    const body = await req.json().catch(() => ({}));
    const target_user_id = String(body?.target_user_id ?? "").trim();
    if (!UUID_RE.test(target_user_id)) {
      return new Response(JSON.stringify({ error: "Invalid target_user_id" }), { status: 400, headers });
    }
    if (target_user_id === callerData.user.id) {
      return new Response(JSON.stringify({ error: "Cannot impersonate yourself" }), { status: 400, headers });
    }

    const { data: targetProfile } = await supabaseAdmin
      .from("profiles")
      .select("is_admin")
      .eq("id", target_user_id)
      .single();
    if (targetProfile?.is_admin) {
      return new Response(JSON.stringify({ error: "Cannot impersonate another admin" }), { status: 403, headers });
    }

    const { data: targetUser, error: userErr } = await supabaseAdmin.auth.admin.getUserById(target_user_id);
    if (userErr || !targetUser?.user?.email) {
      return new Response(JSON.stringify({ error: "User not found" }), { status: 404, headers });
    }

    const redirectOrigin = origin && getAllowedOrigins().includes(origin)
      ? origin
      : getAllowedOrigins()[0];

    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email: targetUser.user.email,
      options: { redirectTo: `${redirectOrigin}/admin-callback` },
    });

    if (linkError || !linkData?.properties?.action_link) {
      return new Response(JSON.stringify({ error: "Failed to generate link" }), { status: 500, headers });
    }

    return new Response(JSON.stringify({ link: linkData.properties.action_link }), { status: 200, headers });
  } catch (err) {
    console.error("[admin-impersonate] error:", err);
    return new Response(JSON.stringify({ error: "Request failed" }), { status: 500, headers });
  }
});
