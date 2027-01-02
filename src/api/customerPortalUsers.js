// src/api/customerPortalUsers.js
// Admin-managed customer portal accounts.
// Uses the shared authenticated Supabase client (no duplicate anon client, no plaintext password comparisons).

import { supabase } from "./supabaseClient";

export const CustomerPortalUser = {
  async list() {
    const { data, error } = await supabase
      .from("customer_portal_users")
      .select("id, login_id, label, is_active, created_at")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async create({ login_id, password, label }) {
    // Prefer server-side salted hashing RPC when deployed
    const { data: rpcData, error: rpcError } = await supabase.rpc("admin_create_portal_user", {
      p_login_id: String(login_id || "").trim(),
      p_password: String(password || ""),
      p_label: String(label || "").trim(),
    });
    if (!rpcError && rpcData) return rpcData;
    throw new Error(
      rpcError?.message?.includes("admin_create_portal_user")
        ? "Server RPC admin_create_portal_user is not deployed yet. Apply the security migration before creating portal accounts."
        : rpcError?.message || "Failed to create portal account."
    );
  },

  async setActive(id, is_active) {
    const { error } = await supabase
      .from("customer_portal_users")
      .update({ is_active: Boolean(is_active) })
      .eq("id", id);
    if (error) throw error;
  },

  async delete(id) {
    const { error } = await supabase
      .from("customer_portal_users")
      .delete()
      .eq("id", id);
    if (error) throw error;
  },

  /**
   * Server-verified customer portal login (no direct anon table query or plaintext password comparison).
   */
  async login(login_id, password) {
    const { data, error } = await supabase.rpc("verify_portal_login", {
      p_login_id: String(login_id || "").trim(),
      p_password: String(password || ""),
    });
    if (error) {
      throw new Error(error.message || "Unable to verify portal credentials.");
    }
    if (!data) return null;
    const row = Array.isArray(data) ? data[0] : data;
    const portalId = row?.portal_user_id ?? row?.id;
    if (!row || row.ok === false || !portalId) return null;
    return {
      id: portalId,
      login_id: row.login_id || String(login_id || "").trim(),
      label: row.label || row.vendor_name || "Portal User",
      vendor_id: row.vendor_id || null,
      token: row.token || null,
    };
  },
};
