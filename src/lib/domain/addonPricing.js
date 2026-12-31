// src/lib/domain/addonPricing.js
// Manages editable optional service (add-on) prices with local cache
// and best-effort Supabase app_settings sync.

import { supabase } from "@/api/supabaseClient";
import { AVAILABLE_ADDONS } from "@/lib/addons";
import { toNumber } from "@/lib/domain/gst";

const STORAGE_KEY = "invoice_app_addon_pricing_v1";
export const ADDON_SETTINGS_KEY = "addon_pricing";

export function getDefaultAddonPricing() {
  return (AVAILABLE_ADDONS || []).map((addon) => ({
    id: addon.id,
    name: addon.name,
    amount: Math.max(0, toNumber(addon.amount, 0)),
    enabled: true,
  }));
}

export function normalizeAddonPricing(rows) {
  const defaults = getDefaultAddonPricing();
  if (!Array.isArray(rows) || rows.length === 0) return defaults;

  const byId = new Map();
  for (const row of rows) {
    if (!row || !row.id) continue;
    const id = String(row.id).trim();
    if (!id) continue;
    byId.set(id, {
      id,
      name: String(row.name || id).trim(),
      amount: Math.max(0, toNumber(row.amount, 0)),
      enabled: row.enabled !== false,
    });
  }

  // Ensure built-in default add-ons are present unless explicitly removed by user
  const merged = Array.from(byId.values());
  return merged.length > 0 ? merged : defaults;
}

export function loadAddonPricingLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultAddonPricing();
    return normalizeAddonPricing(JSON.parse(raw));
  } catch {
    return getDefaultAddonPricing();
  }
}

export function saveAddonPricingLocal(rows) {
  const clean = normalizeAddonPricing(rows);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  return clean;
}

export async function fetchAddonPricingRemote() {
  const { data, error } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", ADDON_SETTINGS_KEY)
    .maybeSingle();
  if (error) throw error;
  if (!data?.value) return null;
  return normalizeAddonPricing(data.value);
}

export async function saveAddonPricingGlobal(rows, userId) {
  const clean = saveAddonPricingLocal(rows);
  const { error } = await supabase.from("app_settings").upsert({
    key: ADDON_SETTINGS_KEY,
    value: clean,
    updated_by: userId || null,
    updated_at: new Date().toISOString(),
  });
  return { clean, error };
}