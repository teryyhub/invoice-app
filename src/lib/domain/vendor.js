// src/lib/domain/vendor.js
// Unified vendor field mapping (reconciles legacy `address` = CDAP code and `vendor_address` = shop address).

import { format } from "date-fns";
import { parseDateLocal } from "./dates";

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const CDAP_RE = /^[A-Z]{2,6}\d{4,10}$/i;

export function isCdapCode(value) {
  const s = String(value || "").trim();
  if (!s) return false;
  return CDAP_RE.test(s) || /^CDAP/i.test(s);
}

export function isValidGstin(value) {
  const s = String(value || "").trim().toUpperCase();
  if (!s) return false;
  return GSTIN_RE.test(s);
}

export function normalizeGstin(value) {
  return String(value || "").trim().toUpperCase().replace(/[^0-9A-Z]/g, "");
}

/** Dealer/CDAP code (checks explicit vendor_code/code first, then legacy `address`). */
export function getVendorCode(v) {
  if (!v) return "";
  const explicit = String(v.vendor_code || v.code || "").trim();
  if (explicit) return explicit.toUpperCase();
  const addr = String(v.address || "").trim();
  if (isCdapCode(addr)) return addr.toUpperCase();
  return "";
}

/** Physical store address (prefers `vendor_address`, falls back to `address` only if not a code). */
export function getVendorAddress(v) {
  if (!v) return "";
  const physical = String(v.vendor_address || "").trim();
  if (physical) return physical;
  const addr = String(v.address || "").trim();
  return isCdapCode(addr) ? "" : addr;
}

export function getVendorName(v, fallback = "Vendor") {
  if (!v) return fallback;
  return String(v.vendor_name || v.business_name || "").trim() || fallback;
}

export function getVendorGstin(v) {
  if (!v) return "";
  return String(v.gstin || v.gst_number || "").trim().toUpperCase();
}

/** Builds lookups by BOTH vendor `id` and normalized dealer code. */
export function buildVendorLookup(vendors = []) {
  const byId = {};
  const byCode = {};
  for (const v of vendors) {
    if (!v) continue;
    if (v.id) byId[v.id] = v;
    const code = getVendorCode(v);
    if (code) byCode[code] = v;
  }
  return { byId, byCode };
}

export function extractDoPrefix(doNumber) {
  const s = String(doNumber || "").trim().toUpperCase();
  if (!s) return "";
  // Prefer CDAP-like prefix before delimiter or numeric tail
  const m = /^([A-Z]{2,6}\d{4,10})(?:[-/_ ]|$)/.exec(s);
  if (m) return m[1];
  return s.split(/[-/_ ]/)[0] || "";
}

export function resolveInvoiceVendor(inv, lookup) {
  if (!inv) return { code: "", name: "Unknown Vendor", address: "", gstin: "", vendor: null };
  const byId = lookup?.byId || {};
  const byCode = lookup?.byCode || {};
  const doPrefix = extractDoPrefix(inv.delivery_order_number);

  const matched =
    (inv.vendor_id && byId[inv.vendor_id]) ||
    (doPrefix && byCode[doPrefix]) ||
    null;

  const code = matched ? getVendorCode(matched) : doPrefix || "";
  const name = matched ? getVendorName(matched) : String(inv.vendor_name || "").trim() || code || "Unknown Vendor";
  const address = matched ? getVendorAddress(matched) : String(inv.vendor_address || "").trim();
  const gstin = matched ? getVendorGstin(matched) : String(inv.vendor_gstin || "").trim().toUpperCase();

  return { code, name, address, gstin, vendor: matched };
}

/** Parses Chola-like scheme code (e.g. "12_4" -> 12 months, "10_2" -> 10 months) safely. */
export function parseSchemeCode(schemeStr) {
  const s = String(schemeStr || "").trim().toUpperCase();
  if (!s) return null;
  const m = /(?:^|[^0-9])(\d{1,2})\s*[/_-]\s*(\d{1,2})(?:$|[^0-9])/.exec(s);
  if (!m) return null;
  const gross = Number(m[1]);
  if (gross >= 3 && gross <= 60) return String(gross);
  return null;
}

/**
 * Generates next sequential invoice number scoped to BOTH month and year (e.g. "Dec26 001").
 * Avoids Dec-2025 colliding with Dec-2026 and avoids UTC midnight month shifts.
 */
export function getNextInvoiceNumber(existingInvoices = [], dateStr = "") {
  const d = parseDateLocal(dateStr) || new Date();
  const monthAbbr = format(d, "MMM");
  const yy = format(d, "yy");
  const prefix = `${monthAbbr}${yy}`; // e.g. "Dec26"
  const legacyPrefix = monthAbbr.toLowerCase();
  const targetYear = d.getFullYear();

  let maxSeq = 0;
  for (const inv of existingInvoices || []) {
    const num = String(inv?.invoice_number || "").trim();
    if (!num) continue;

    // Match new format: "Dec26 001"
    const mNew = new RegExp(`^${prefix}\\s+(\\d+)$`, "i").exec(num);
    if (mNew) {
      maxSeq = Math.max(maxSeq, Number(mNew[1]) || 0);
      continue;
    }
    // Match legacy format only if same year: "Dec 001"
    const invDate = parseDateLocal(inv?.invoice_date || inv?.created_at);
    if (invDate && invDate.getFullYear() === targetYear) {
      const mOld = new RegExp(`^${legacyPrefix}\\s+(\\d+)$`, "i").exec(num);
      if (mOld) maxSeq = Math.max(maxSeq, Number(mOld[1]) || 0);
    }
  }

  return `${prefix} ${String(maxSeq + 1).padStart(3, "0")}`;
}

export function normalizeMobile(mobile) {
  const raw = String(mobile || "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits || raw;
}
