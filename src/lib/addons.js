// src/lib/addons.js
// Single source of truth for add-on catalog, ACKO pricing, and normalization.

import { toNumber } from "./domain/gst";

export const ACKO_ID = "acko_mobile";
export const ACKO_NAME = "ACKO ADLD MOBILE INSURANCE";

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

/**
 * Returns ACKO plan for product prices in [10,000, 200,000], otherwise null.
 * Safely strips currency symbols and commas (e.g. "₹15,000" -> 15000).
 */
export function calculateAckoPlan(price) {
  const p = toNumber(price, 0);
  if (p < 10000 || p > 200000) return null;
  const hit = ACKO_BRACKETS.find(([lo, hi], i) => (i === 0 ? p >= lo : p > lo) && p <= hi);
  return hit ? { id: ACKO_ID, name: ACKO_NAME, amount: hit[2] } : null;
}

/**
 * Maps any add-on shape (id string, label string, saved object) to canonical id, or null.
 * Guards against circular object references, negated labels, and case differences.
 */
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
  const hit = AVAILABLE_ADDONS.find(
    (a) => a.id.toLowerCase() === l || a.name.toLowerCase() === l
  );
  return hit ? hit.id : null;
}

/**
 * Parses `inv.addons` whether stored as Array or JSON string, preserving enabled entries.
 * Returns normalized objects `{ id, name, amount }` with canonical IDs/names when recognized.
 */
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
    const catalog = id ? AVAILABLE_ADDONS.find((a) => a.id === id) : null;
    if (catalog) {
      const savedAmt = typeof entry === "object" ? toNumber(entry.amount ?? entry.price, 0) : 0;
      out.push({ id: catalog.id, name: catalog.name, amount: savedAmt > 0 ? savedAmt : catalog.amount });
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
  return Array.from(new Set((Array.isArray(raw) ? raw : []).map((x) => normalizeAddonId(x)).filter(Boolean)));
};

export function compileAddonsFromIds(ids, productPrice) {
  const acko = calculateAckoPlan(productPrice);
  const uniqueIds = Array.from(new Set(Array.isArray(ids) ? ids : []));
  return uniqueIds
    .map((id) => {
      if (id === ACKO_ID) return acko;
      return AVAILABLE_ADDONS.find((a) => a.id === id) || null;
    })
    .filter(Boolean);
}

export function getAddonsTotal(rawAddons, opts) {
  return parseAddons(rawAddons, opts).reduce((s, a) => s + toNumber(a.amount, 0), 0);
}

/**
 * Resolves saved invoice add-ons for InvoiceView/Edit without falsely auto-attaching ACKO
 * on new invoices that explicitly saved `addons: []` or `insurance_eligible: false`.
 */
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

  // Truly legacy only when addons was never saved at all (null/undefined) AND flag is unset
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
