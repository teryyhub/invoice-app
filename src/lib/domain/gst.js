// src/lib/domain/gst.js
// Exact GST math, currency parsing/formatting, and filename sanitization

export function toNumber(value, fallback = 0) {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (value == null) return fallback;
  const cleaned = String(value).replace(/[₹,\s]/g, "").replace(/^INR/i, "");
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

export function round2(value) {
  return Math.round((toNumber(value, 0) + Number.EPSILON) * 100) / 100;
}

/**
 * Exact GST-inclusive split. Guarantees rate + cgst + sgst === grandTotal to the paisa.
 * Default gstRate = 0.18 (9% CGST + 9% SGST on taxable base).
 */
export function splitGstInclusive(price, gstRate = 0.18) {
  const grandTotal = round2(Math.max(0, toNumber(price, 0)));
  if (grandTotal <= 0) {
    return { rate: 0, cgst: 0, sgst: 0, totalTax: 0, grandTotal: 0, gstPct: gstRate * 100 };
  }
  const rate = round2(grandTotal / (1 + gstRate));
  const totalTax = round2(grandTotal - rate);
  const cgst = round2(totalTax / 2);
  const sgst = round2(totalTax - cgst);
  return { rate, cgst, sgst, totalTax, grandTotal, gstPct: gstRate * 100 };
}

export function formatINR(value, { decimals = 0, showSymbol = true, maxDecimals } = {}) {
  const num = toNumber(value, 0);
  const maxFrac = maxDecimals !== undefined ? maxDecimals : decimals;
  const formatted = num.toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: maxFrac,
  });
  return showSymbol ? `₹${formatted}` : formatted;
}

export function formatINR2(value, showSymbol = true) {
  return formatINR(value, { decimals: 2, showSymbol });
}

export function formatCompactINR(value) {
  const n = toNumber(value, 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2).replace(/\.00$/, "")}Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2).replace(/\.00$/, "")}L`;
  if (abs >= 1e3) {
    const k = abs / 1e3;
    return `${sign}₹${k >= 100 ? Math.round(k) : Number(k.toFixed(1))}K`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

export function safePercent(part, total, decimals = 1) {
  const t = toNumber(total, 0);
  if (t <= 0) return 0;
  return Number(((toNumber(part, 0) / t) * 100).toFixed(decimals));
}

export function sanitizeFileName(name, fallback = "document") {
  const cleaned = String(name || "")
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}
