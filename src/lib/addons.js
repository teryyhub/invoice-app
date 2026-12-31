// src/lib/addons.js
// Single source of truth for add-on catalog, admin-editable pricing overrides,
// ACKO bracket pricing, and normalization.

import { supabase } from "@/api/supabaseClient";
import { toNumber } from "./domain/gst";

export const ACKO_ID = "acko_mobile";
export const ACKO_NAME = "ACKO ADLD MOBILE INSURANCE";
export const ADDON_PRICING_STORAGE_KEY = "invoice_app_addon_pricing_v1";
export const ADDON_SETTINGS_KEY = "addon_pricing";

export const AVAILABLE_ADDONS = [
  { id: "one_assist", name: "ONE ASSIST HOME ASSURE", amount: 1099 },
  { id: "anmol_xpress", name: "ANMOL XPRESS HEALTH", amount: 799 },
  { id: "hdfc_suraksha", name: "HDFC LIFE JEEVAN SURAKSHA", amount: 745 },
];

export const ACKO_BRACKETS = [
  [10000, 15000, 999],
  [15000, 20000, 1399],
  [20000, 25000, 1799],
  [25000, 30000, 2199],
  [30000, 35000, 2499],
  [35000, 50000, 3299],
  [50000, 70000, 4699],
  [70000, 100000, 6599],
  [100000, 120000, 8499],
  [120000, 140000, 9999],
  [140000, 160000, 11599],
  [160000, 180000, 13099],
  [180000, 200000, 14599],
];

const NEGATION_RE = /\b(no|not|none|declined|excluded|without|ineligible|opt[\s-]?out)\b/i;

export function getDefaultAckoBrackets() {
  return ACKO_BRACKETS.map(([min, max, amount]) => ({ min, max, amount }));
}

function normalizeAckoBrackets(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return getDefaultAckoBrackets();
  const clean = rows
    .map((r) => {
      if (Array.isArray(r) && r.length >= 3) {
        return {
          min: Math.max(0, toNumber(r[0], 0)),
          max: Math.max(0, toNumber(r[1], 0)),
          amount: Math.max(0, toNumber(r[2], 0)),
        };
      }
      if (r && typeof r === "object") {
        return {
          min: Math.max(0, toNumber(r.min, 0)),
          max: Math.max(0, toNumber(r.max, 0)),
          amount: Math.max(0, toNumber(r.amount, 0)),
        };
      }
      return null;
    })
    .filter((r) => r && r.max > r.min);

  return clean.length > 0 ? clean : getDefaultAckoBrackets();
}

function normalizeAddonRows(rows) {
  const defaults = AVAILABLE_ADDONS.map((a) => ({
    id: a.id,
    name: a.name,
    amount: Math.max(0, toNumber(a.amount, 0)),
    enabled: true,
  }));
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
  const merged = Array.from(byId.values());
  return merged.length > 0 ? merged : defaults;
}

/**
 * Supports both legacy array storage `[...addons]` and object storage `{ addons, ackoBrackets }`.
 */
export function normalizePricingBundle(raw) {
  if (Array.isArray(raw)) {
    return {
      addons: normalizeAddonRows(raw),
      ackoBrackets: getDefaultAckoBrackets(),
    };
  }
  if (raw && typeof raw === "object") {
    return {
      addons: normalizeAddonRows(raw.addons),
      ackoBrackets: normalizeAckoBrackets(raw.ackoBrackets),
    };
  }
  return {
    addons: normalizeAddonRows(null),
    ackoBrackets: getDefaultAckoBrackets(),
  };
}

export function loadPricingBundleLocal() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const raw = window.localStorage.getItem(ADDON_PRICING_STORAGE_KEY);
      if (raw) return normalizePricingBundle(JSON.parse(raw));
    }
  } catch {
    // ignore corrupted storage
  }
  return normalizePricingBundle(null);
}

export function savePricingBundleLocal(bundle) {
  const clean = normalizePricingBundle(bundle);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(ADDON_PRICING_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // ignore storage quota errors
  }
  return clean;
}

export function getConfiguredAddons({ includeDisabled = false } = {}) {
  const { addons } = loadPricingBundleLocal();
  return includeDisabled ? addons : addons.filter((a) => a.enabled !== false);
}

export function getConfiguredAckoBrackets() {
  return loadPricingBundleLocal().ackoBrackets;
}

export async function syncAddonPricingFromRemote() {
  try {
    const { data, error } = await supabase
      .from("app_settings")
      .select("value")
      .eq("key", ADDON_SETTINGS_KEY)
      .maybeSingle();
    if (error || !data?.value) return getConfiguredAddons();
    const clean = savePricingBundleLocal(data.value);
    return clean.addons.filter((a) => a.enabled !== false);
  } catch {
    return getConfiguredAddons();
  }
}

export async function saveAddonPricingGlobal(bundle, userId) {
  const clean = savePricingBundleLocal(bundle);
  const { error } = await supabase.from("app_settings").upsert({
    key: ADDON_SETTINGS_KEY,
    value: clean,
    updated_by: userId || null,
    updated_at: new Date().toISOString(),
  });
  return { clean, error };
}

/**
 * Returns ACKO plan for product prices matching configured brackets, otherwise null.
 */
export function calculateAckoPlan(price) {
  const p = toNumber(price, 0);
  const brackets = getConfiguredAckoBrackets();
  if (brackets.length === 0) return null;

  const hit = brackets.find((b, i) => (i === 0 ? p >= b.min : p > b.min) && p <= b.max);
  return hit ? { id: ACKO_ID, name: ACKO_NAME, amount: hit.amount } : null;
}

export function normalizeAddonId(entry, seen = new WeakSet()) {
  if (entry == null) return null;
  if (typeof entry === "object") {
    if (seen.has(entry)) return null;
    seen.add(entry);
    if (entry.checked === false || entry.enabled === false || entry.selected === false) {
      return null;
    }
    for (const c of [entry.id, entry.addonId, entry.code, entry.name, entry.label, entry.title, entry.description]) {
      const r = normalizeAddonId(c, seen);
      if (r) return r;
    }
    return null;
  }

  const s = String(entry).trim();
  if (!s) return null;
  const l = s.toLowerCase();
  if (l === ACKO_ID) return ACKO_ID;
  if ((l.includes("acko") || l.includes("adld")) && !NEGATION_RE.test(l)) {
    return ACKO_ID;
  }

  const catalog = getConfiguredAddons({ includeDisabled: true });
  const hit = catalog.find(
    (a) => a.id.toLowerCase() === l || a.name.toLowerCase() === l
  );
  return hit ? hit.id : null;
}

export function parseAddons(rawAddons, { fallbackProductPrice = 0 } = {}) {
  let raw = rawAddons;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];

  const ackoPlan = fallbackProductPrice > 0 ? calculateAckoPlan(fallbackProductPrice) : null;
  const catalogList = getConfiguredAddons({ includeDisabled: true });
  const out = [];

  for (const entry of raw) {
    if (entry == null) continue;
    if (
      typeof entry === "object" &&
      (entry.checked === false || entry.enabled === false || entry.selected === false)
    ) {
      continue;
    }
    const id = normalizeAddonId(entry);
    if (id === ACKO_ID) {
      const savedAmt = typeof entry === "object" ? toNumber(entry.amount ?? entry.price, 0) : 0;
      const amount = savedAmt > 0 ? savedAmt : ackoPlan?.amount || 0;
      if (amount > 0 || (typeof entry === "object" && entry.amount === 0)) {
        out.push({ id: ACKO_ID, name: ACKO_NAME, amount });
      }
      continue;
    }
    const catalog = id ? catalogList.find((a) => a.id === id) : null;
    if (catalog) {
      const savedAmt = typeof entry === "object" ? toNumber(entry.amount ?? entry.price, 0) : 0;
      out.push({
        id: catalog.id,
        name: catalog.name,
        amount: savedAmt > 0 ? savedAmt : catalog.amount,
      });
      continue;
    }
    if (typeof entry === "object") {
      const amt = toNumber(entry.amount ?? entry.price, 0);
      const name = String(entry.name || entry.label || entry.title || "").trim();
      if (name || amt > 0) {
        out.push({
          id: entry.id || name.toLowerCase().replace(/\s+/g, "_") || `custom_${out.length}`,
          name: name || "Add-on",
          amount: amt,
        });
      }
    }
  }

  return out;
}

export const normalizeAddonList = (list) => {
  let raw = list;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.from(
    new Set((Array.isArray(raw) ? raw : []).map((x) => normalizeAddonId(x)).filter(Boolean))
  );
};

export function compileAddonsFromIds(ids, productPrice) {
  const acko = calculateAckoPlan(productPrice);
  const catalogList = getConfiguredAddons({ includeDisabled: true });
  const uniqueIds = Array.from(new Set(Array.isArray(ids) ? ids : []));
  return uniqueIds
    .map((id) => {
      if (id === ACKO_ID) return acko;
      return catalogList.find((a) => a.id === id) || null;
    })
    .filter(Boolean);
}

export function getAddonsTotal(rawAddons, opts) {
  return parseAddons(rawAddons, opts).reduce((s, a) => s + toNumber(a.amount, 0), 0);
}

export function resolveInvoiceAddons(invoice) {
  if (!invoice) return { ids: [], insuranceEligible: false };

  let raw = invoice.addons;
  let wasArray = Array.isArray(raw);
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
      wasArray = Array.isArray(raw);
    } catch {
      raw = null;
      wasArray = false;
    }
  }

  const hasSavedItems = wasArray && raw.length > 0;
  const explicitlyIneligible = invoice.insurance_eligible === false;
  const eligibleUnset = invoice.insurance_eligible === undefined || invoice.insurance_eligible === null;

  const isLegacy = !wasArray && eligibleUnset;
  const priceForAcko = toNumber(invoice.product_price || invoice.product_cost || invoice.mrp || 0, 0);

  let ids = [];
  if (hasSavedItems) {
    ids = normalizeAddonList(raw);
    if (explicitlyIneligible) ids = ids.filter((id) => id !== ACKO_ID);
  } else if (
    !explicitlyIneligible &&
    (invoice.acko || invoice.has_acko || invoice.insurance_marked)
  ) {
    ids = calculateAckoPlan(priceForAcko) ? [ACKO_ID] : [];
  } else if (isLegacy && calculateAckoPlan(priceForAcko)) {
    ids = [ACKO_ID];
  }

  const insuranceEligible = explicitlyIneligible
    ? false
    : invoice.insurance_eligible === true || ids.includes(ACKO_ID);

  return { ids, insuranceEligible };
}