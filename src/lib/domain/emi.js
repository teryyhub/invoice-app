// src/lib/domain/emi.js
// Unified EMI schedule engine (fixes overpayment, early loop break, 24-mo silent cap, and month-end overflow).

import { addMonthsClamped, formatDateISO, parseDateLocal } from "./dates";
import { round2, toNumber } from "./gst";
import { ACKO_ID, AVAILABLE_ADDONS, calculateAckoPlan, normalizeAddonId } from "../addons";

export const EMI_SETTINGS_KEY = "cminvoice_emi_settings_v1";
export const MAX_EMI_TENURE = 60;
export const EMI_ROUNDING_MODES = ["auto", "floor", "ceil"];

function normalizeRoundingMode(mode) {
  return EMI_ROUNDING_MODES.includes(mode) ? mode : "auto";
}

export function loadEmiSettings() {
  try {
    const raw = localStorage.getItem(EMI_SETTINGS_KEY);
    if (!raw) return { defaultDay: 5, roundingMode: "auto" };
    const parsed = JSON.parse(raw);
    const d = Math.min(31, Math.max(1, Math.round(toNumber(parsed?.defaultDay, 5))));
    return { defaultDay: d, roundingMode: normalizeRoundingMode(parsed?.roundingMode) };
  } catch {
    return { defaultDay: 5, roundingMode: "auto" };
  }
}

export function saveEmiSettings(settings) {
  const defaultDay = Math.min(31, Math.max(1, Math.round(toNumber(settings?.defaultDay, 5))));
  const roundingMode = normalizeRoundingMode(settings?.roundingMode);
  const clean = { defaultDay, roundingMode };
  try {
    localStorage.setItem(EMI_SETTINGS_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
  return clean;
}

/**
 * Calculates default first EMI date from DO date and desired billing day (1–31),
 * with proper month-end clamping (e.g. Jan 10 + day 31 -> Feb 28/29, never Mar 3).
 */
export function getDefaultFirstEmiDate(doDateStr, targetDay = 5) {
  const base = parseDateLocal(doDateStr) || new Date();
  const safeDay = Math.min(31, Math.max(1, Math.round(toNumber(targetDay, 5))));
  // If DO is on/after the 15th, first EMI falls two months out; otherwise next month.
  const monthOffset = base.getDate() >= 15 ? 2 : 1;
  return formatDateISO(addMonthsClamped(base.getFullYear(), base.getMonth(), safeDay, monthOffset));
}

export function deriveAddonsFromPassedState(state) {
  if (!state) return { ids: [], explicitAckoFlag: false, passedAckoAmount: null };
  const rawList =
    (Array.isArray(state.addons) && state.addons) ||
    (Array.isArray(state.selectedAddons) && state.selectedAddons) ||
    (Array.isArray(state.selected_addons) && state.selected_addons) ||
    (Array.isArray(state.addOns) && state.addOns) ||
    [];

  const ids = Array.from(new Set(rawList.map((e) => normalizeAddonId(e)).filter(Boolean)));
  const ackoEntry = rawList.find((e) => normalizeAddonId(e) === ACKO_ID);
  const passedAckoAmount =
    ackoEntry && typeof ackoEntry === "object"
      ? toNumber(ackoEntry.amount ?? ackoEntry.price, 0) || null
      : toNumber(state.ackoAmount, 0) || null;

  const explicitAckoFlag = Boolean(state.hasAcko || state.acko || ids.includes(ACKO_ID));
  if (explicitAckoFlag && !ids.includes(ACKO_ID)) ids.push(ACKO_ID);

  return { ids, explicitAckoFlag, passedAckoAmount };
}

/**
 * Generates an exact EMI schedule with zero overpayment and exact month-end clamping.
 * Supports 1..MAX_EMI_TENURE (60) months.
 */
export function calculateEmiSchedule({
  baseLoanAmount,
  addonsTotal = 0,
  tenureMonths,
  firstEmiDate,
  billingDay = null,
  roundingMode = "auto",
}) {
  const loan = round2(Math.max(0, toNumber(baseLoanAmount, 0)));
  const addons = round2(Math.max(0, toNumber(addonsTotal, 0)));
  const totalPrincipal = round2(loan + addons);
  const n = Math.min(MAX_EMI_TENURE, Math.max(0, Math.round(toNumber(tenureMonths, 0))));
  const mode = normalizeRoundingMode(roundingMode);

  if (totalPrincipal <= 0 || n <= 0) {
    return {
      totalPrincipal,
      loan,
      addons,
      tenure: n,
      actualCount: 0,
      roundingMode: mode,
      appliedMode: mode === "auto" ? "floor" : mode,
      regularEmi: 0,
      lastEmi: 0,
      totalPayment: 0,
      schedule: [],
      endDateISO: "",
    };
  }

  const start = parseDateLocal(firstEmiDate) || new Date();
  const desiredDay = billingDay
    ? Math.min(31, Math.max(1, Math.round(toNumber(billingDay, start.getDate()))))
    : start.getDate();

  const exactEmi = totalPrincipal / n;
  const floorAmt = Math.floor(exactEmi + 1e-9);
  const ceilAmt = Math.ceil(exactEmi - 1e-9);

  let appliedMode = mode;
  let regularEmi = floorAmt;
  if (mode === "ceil") {
    regularEmi = ceilAmt;
  } else if (mode === "auto") {
    const ceilFits = ceilAmt * (n - 1) <= totalPrincipal;
    if (!ceilFits || floorAmt === ceilAmt) {
      appliedMode = "floor";
      regularEmi = floorAmt;
    } else {
      const floorLast = round2(totalPrincipal - floorAmt * (n - 1));
      const ceilLast = round2(totalPrincipal - ceilAmt * (n - 1));
      const floorGap = Math.abs(floorLast - floorAmt);
      const ceilGap = Math.abs(ceilLast - ceilAmt);
      if (ceilGap < floorGap) {
        appliedMode = "ceil";
        regularEmi = ceilAmt;
      } else {
        appliedMode = "floor";
        regularEmi = floorAmt;
      }
    }
  }
  let remaining = totalPrincipal;
  let accumulated = 0;
  const schedule = [];

  for (let month = 1; month <= n; month++) {
    if (remaining <= 0) break;
    const isLast = month === n;
    const amount = isLast
      ? round2(Math.max(0, totalPrincipal - accumulated))
      : round2(Math.min(regularEmi, remaining));

    const opening = round2(remaining);
    remaining = round2(Math.max(0, remaining - amount));
    accumulated = round2(accumulated + amount);

    const dueDate = addMonthsClamped(start.getFullYear(), start.getMonth(), desiredDay, month - 1);
    schedule.push({
      installment: month,
      dueDate,
      dueDateISO: formatDateISO(dueDate),
      opening,
      emiAmount: amount,
      closing: remaining,
    });
  }

  const lastRow = schedule[schedule.length - 1];
  return {
    totalPrincipal,
    loan,
    addons,
    tenure: n,
    actualCount: schedule.length,
    roundingMode: mode,
    appliedMode,
    regularEmi: schedule[0]?.emiAmount ?? regularEmi,
    lastEmi: lastRow?.emiAmount ?? 0,
    totalPayment: accumulated,
    schedule,
    endDateISO: lastRow?.dueDateISO || "",
  };
}

export function resolveEmiAddons(selectedIds, productCost, passedAckoAmount = null) {
  const cost = toNumber(productCost, 0);
  const ackoFromCost = cost > 0 ? calculateAckoPlan(cost) : null;
  const activeAcko =
    ackoFromCost ||
    (passedAckoAmount && passedAckoAmount > 0 && cost <= 0
      ? { id: ACKO_ID, name: "ACKO ADLD MOBILE INSURANCE", amount: passedAckoAmount }
      : null);

  const items = [];
  for (const id of selectedIds || []) {
    if (id === ACKO_ID) {
      if (activeAcko) items.push(activeAcko);
    } else {
      const found = AVAILABLE_ADDONS.find((a) => a.id === id);
      if (found) items.push(found);
    }
  }
  const totalAddons = items.reduce((s, a) => s + toNumber(a.amount, 0), 0);
  return { items, activeAcko, totalAddons };
}
