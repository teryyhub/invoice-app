// src/lib/domain/dates.js
// Timezone-safe local date helpers (prevents UTC midnight off-by-one bugs on YYYY-MM-DD strings)

import { format, isValid, parse } from "date-fns";

const ISO_DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T)/;

/**
 * Parses YYYY-MM-DD strings strictly in local time (no UTC shift).
 * Also accepts Date objects, timestamps, and full ISO timestamps.
 */
export function parseDateLocal(value) {
  if (!value && value !== 0) return null;
  if (value instanceof Date) return isValid(value) ? value : null;
  if (typeof value === "number") {
    const d = new Date(value);
    return isValid(d) ? d : null;
  }
  const s = String(value).trim();
  if (!s) return null;

  const isoOnly = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (isoOnly) {
    const y = Number(isoOnly[1]);
    const m = Number(isoOnly[2]);
    const day = Number(isoOnly[3]);
    const d = new Date(y, m - 1, day);
    if (d.getFullYear() === y && d.getMonth() === m - 1 && d.getDate() === day) return d;
    return null;
  }

  // If ISO timestamp has midnight UTC (e.g. "2026-03-01T00:00:00Z"), keep intended calendar date
  const dt = new Date(s);
  if (isValid(dt)) return dt;

  const fallback = ISO_DATE_RE.exec(s);
  if (fallback) {
    const y = Number(fallback[1]);
    const m = Number(fallback[2]);
    const day = Number(fallback[3]);
    const d = new Date(y, m - 1, day);
    if (d.getFullYear() === y && d.getMonth() === m - 1 && d.getDate() === day) return d;
  }
  return null;
}

export function isValidDateValue(value) {
  return parseDateLocal(value) !== null;
}

/** Local calendar day as YYYY-MM-DD (never uses UTC toISOString()). */
export function formatDateISO(date = new Date()) {
  const d = parseDateLocal(date);
  if (!d) return "";
  return format(d, "yyyy-MM-dd");
}

export function todayISO() {
  return formatDateISO(new Date());
}

/** Display helper (default: "05 May 2026"). */
export function formatDateIN(value, pattern = "dd MMM yyyy", fallback = "—") {
  const d = parseDateLocal(value);
  if (!d) return fallback;
  return format(d, pattern);
}

export function daysInMonth(year, monthIndex0) {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

/**
 * Adds months while clamping to month-end (e.g. Jan 31 + 1 month -> Feb 28/29).
 */
export function addMonthsClamped(year, monthIndex0, desiredDay, monthOffset) {
  const totalMonths = year * 12 + monthIndex0 + monthOffset;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const maxDay = daysInMonth(targetYear, targetMonth);
  const safeDay = Math.min(Math.max(1, desiredDay), maxDay);
  return new Date(targetYear, targetMonth, safeDay);
}

/** Best available invoice date (invoice_date -> created_at). */
export function getInvoiceDateValue(inv) {
  return inv?.invoice_date || inv?.created_at || null;
}

export function getInvoiceDateObj(inv) {
  return parseDateLocal(getInvoiceDateValue(inv));
}

export function getInvoiceTimestamp(inv) {
  const d = getInvoiceDateObj(inv);
  return d ? d.getTime() : NaN;
}

export function startOfLocalDayMs(value) {
  const d = parseDateLocal(value);
  if (!d) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
}

export function endOfLocalDayMs(value) {
  const d = parseDateLocal(value);
  if (!d) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
}

/** Parse delivery order dates across Indian formats (including dot separators). */
export function parseDeliveryDate(raw) {
  if (!raw) return todayISO();
  const s = String(raw).trim();
  const formats = [
    "dd-MM-yyyy", "dd/MM/yyyy", "dd.MM.yyyy",
    "dd-MM-yy",   "dd/MM/yy",   "dd.MM.yy",
    "yyyy-MM-dd", "yyyy/MM/dd",
    "d-M-yyyy",   "d/M/yyyy",   "d.M.yyyy",
    "dd-MMM-yyyy", "dd MMM yyyy", "dd-MMM-yy",
  ];
  for (const fmt of formats) {
    try {
      const parsed = parse(s, fmt, new Date());
      if (isValid(parsed) && parsed.getFullYear() > 2000 && parsed.getFullYear() < 2100) {
        return format(parsed, "yyyy-MM-dd");
      }
    } catch {
      // continue
    }
  }
  const direct = parseDateLocal(s);
  if (direct && direct.getFullYear() > 2000 && direct.getFullYear() < 2100) {
    return format(direct, "yyyy-MM-dd");
  }
  return todayISO();
}
