// src/lib/domain/incentives.js
// Unified, gap-free incentive slab engine used by IncentiveBanner, IncentiveCalculator, and AdminPanel.

import { parseAddons } from "../addons";
import { toNumber } from "./gst";

export const SLABS_STORAGE_KEY = "sfe_incentive_custom_slabs_v2";
export const SLABS_UPDATED_EVENT = "cminvoice:slabs-updated";

/**
 * Contiguous slab definitions using half-open numeric checks (no decimal holes, no overlaps).
 * Each row stores:
 *  - label: human label
 *  - min / max: numeric bounds (null = unbounded). First matching row wins with:
 *      min === null ? val <= max : max === null ? val > min : val > min && val <= max
 */
export const DEFAULT_SLAB_CONFIG = {
  disbSlabs: [
    { label: "0 to 40",    min: null, max: 40,   mobileAmt: 0,   cdAmt: 0 },
    { label: "41 to 55",   min: 40,   max: 55,   mobileAmt: 10,  cdAmt: 20 },
    { label: "56 to 65",   min: 55,   max: 65,   mobileAmt: 20,  cdAmt: 30 },
    { label: "66 to 85",   min: 65,   max: 85,   mobileAmt: 30,  cdAmt: 40 },
    { label: "86 to 100",  min: 85,   max: 100,  mobileAmt: 40,  cdAmt: 50 },
    { label: "101 to 130", min: 100,  max: 130,  mobileAmt: 60,  cdAmt: 70 },
    { label: "131 to 150", min: 130,  max: 150,  mobileAmt: 75,  cdAmt: 85 },
    { label: "Above 150",  min: 150,  max: null, mobileAmt: 100, cdAmt: 100 },
  ],
  mobileRpcSlabs: [
    { label: "Up to ₹900",      min: null, max: 900,  pct: 0,   pctAbove85: 0 },
    { label: "₹901 – ₹1,100",   min: 900,  max: 1100, pct: 1.5, pctAbove85: 2.0 },
    { label: "₹1,101 – ₹1,300", min: 1100, max: 1300, pct: 2.5, pctAbove85: 3.0 },
    { label: "₹1,301 – ₹1,450", min: 1300, max: 1450, pct: 3.0, pctAbove85: 4.0 },
    { label: "₹1,451 – ₹1,600", min: 1450, max: 1600, pct: 3.5, pctAbove85: 5.0 },
    { label: "₹1,601 – ₹1,700", min: 1600, max: 1700, pct: 4.5, pctAbove85: 6.0 },
    { label: "Above ₹1,700",    min: 1700, max: null, pct: 6.0, pctAbove85: 8.0 },
  ],
  cdRpcSlabs: [
    { label: "Up to ₹900",      min: null, max: 900,  pct: 0 },
    { label: "₹901 – ₹1,100",   min: 900,  max: 1100, pct: 2.0 },
    { label: "₹1,101 – ₹1,300", min: 1100, max: 1300, pct: 3.0 },
    { label: "₹1,301 – ₹1,450", min: 1300, max: 1450, pct: 4.0 },
    { label: "₹1,451 – ₹1,600", min: 1450, max: 1600, pct: 5.0 },
    { label: "₹1,601 – ₹1,700", min: 1600, max: 1700, pct: 6.0 },
    { label: "Above ₹1,700",    min: 1700, max: null, pct: 8.0 },
  ],
  addlCsSlabs: [
    { label: "Up to 120%",  min: null, max: 120,  boosterPct: 0 },
    { label: "120% – 135%", min: 120,  max: 135,  boosterPct: 5 },
    { label: "135% – 150%", min: 135,  max: 150,  boosterPct: 10 },
    { label: "150% – 160%", min: 150,  max: 160,  boosterPct: 20 },
    { label: "Above 160%",  min: 160,  max: null, boosterPct: 30 },
  ],
};

function pickFirstNumber(obj, keys) {
  if (!obj || typeof obj !== "object") return undefined;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== "") {
      const n = Number(obj[key]);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

// Backwards-compatible migration helper for legacy saved slabs using `cond`/`op`/`val1`/`val2`
function normalizeSlabRow(row, idx, arr, defaultRow = null) {
  if (!row || typeof row !== "object") return defaultRow ? { ...defaultRow } : row;

  let base = { ...row };

  if (!("min" in base) && !("max" in base)) {
    const cond = String(base.cond || base.op || "").toLowerCase();
    const v1 = toNumber(base.val1, 0);
    const v2 = toNumber(base.val2, 0);
    const prevMax =
      idx > 0
        ? toNumber(normalizeSlabRow(arr[idx - 1], idx - 1, arr, null)?.max, 0)
        : null;

    if (cond === "below" || cond === "<=" || cond === "<") {
      base = { ...base, min: null, max: v1 };
    } else if (cond === "range" || cond === "between") {
      base = {
        ...base,
        min: prevMax !== null ? prevMax : Math.max(0, v1 - 1),
        max: v2,
      };
    } else if (cond === "above" || cond === ">=" || cond === ">") {
      base = {
        ...base,
        min: prevMax !== null ? prevMax : Math.max(0, v1 - 1),
        max: null,
      };
    }
  }

  const mobileAmt = pickFirstNumber(base, [
    "mobileAmt",
    "mobile_amt",
    "mobileRate",
    "mobile_rate",
    "mobAmt",
    "mob",
    "amount",
  ]);
  const cdAmt = pickFirstNumber(base, [
    "cdAmt",
    "cd_amt",
    "cdRate",
    "cd_rate",
    "cd",
    "amount",
  ]);
  const pct = pickFirstNumber(base, ["pct", "ratePct", "rate_pct", "rate", "percent"]);
  const pctAbove85 = pickFirstNumber(base, [
    "pctAbove85",
    "pct_above_85",
    "above85Pct",
    "pct",
    "rate",
  ]);
  const boosterPct = pickFirstNumber(base, [
    "boosterPct",
    "booster_pct",
    "booster",
    "pct",
    "rate",
  ]);

  return {
    ...base,
    mobileAmt: mobileAmt ?? defaultRow?.mobileAmt ?? 0,
    cdAmt: cdAmt ?? defaultRow?.cdAmt ?? 0,
    pct: pct ?? defaultRow?.pct ?? 0,
    pctAbove85: pctAbove85 ?? pct ?? defaultRow?.pctAbove85 ?? 0,
    boosterPct: boosterPct ?? defaultRow?.boosterPct ?? 0,
  };
}

function hasAnyRateValue(rows, keys) {
  return rows.some((r) => keys.some((k) => toNumber(r?.[k], 0) > 0));
}

export function normalizeSlabConfig(raw) {
  const safe = raw && typeof raw === "object" ? raw : {};
  const result = {};

  const rateChecks = {
    disbSlabs: ["mobileAmt", "cdAmt"],
    mobileRpcSlabs: ["pct", "pctAbove85"],
    cdRpcSlabs: ["pct"],
    addlCsSlabs: ["boosterPct", "pct"],
  };

  for (const key of Object.keys(DEFAULT_SLAB_CONFIG)) {
    const defaults = DEFAULT_SLAB_CONFIG[key];
    const list = Array.isArray(safe[key]) && safe[key].length > 0 ? safe[key] : defaults;
    const normalized = list.map((r, i, arr) =>
      normalizeSlabRow(r, i, arr, defaults[Math.min(i, defaults.length - 1)])
    );

    const isLegacyCondFormat = list.some((r) => r && "cond" in r && !("min" in r));
    if (isLegacyCondFormat && !hasAnyRateValue(normalized, rateChecks[key])) {
      result[key] = defaults.map((r) => ({ ...r }));
    } else {
      result[key] = normalized;
    }
  }

  return result;
}

export function validateSlabList(slabs, name = "Slab list") {
  if (!Array.isArray(slabs) || slabs.length === 0) return `${name} cannot be empty.`;
  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i];
    if (s.min !== null && s.min !== undefined && s.min < 0) return `${name} row ${i + 1}: minimum cannot be negative.`;
    if (s.max !== null && s.max !== undefined && s.max < 0) return `${name} row ${i + 1}: maximum cannot be negative.`;
    if (s.min !== null && s.max !== null && s.max <= s.min) {
      return `${name} row ${i + 1}: maximum must be greater than minimum.`;
    }
    if (i > 0) {
      const prev = slabs[i - 1];
      if (prev.max === null) return `${name} row ${i}: unbounded slab must be last.`;
      if (s.min === null || s.min !== prev.max) {
        return `${name} row ${i + 1}: min (${s.min ?? "—"}) must equal previous max (${prev.max}) to prevent gaps or overlaps.`;
      }
    }
  }
  return null;
}

export function validateSlabConfig(config) {
  for (const [key, label] of [
    ["disbSlabs", "Disbursal Slabs"],
    ["mobileRpcSlabs", "Mobile RPC Slabs"],
    ["cdRpcSlabs", "CD RPC Slabs"],
    ["addlCsSlabs", "Cross-Sell Booster Slabs"],
  ]) {
    const err = validateSlabList(config?.[key], label);
    if (err) return err;
  }
  return null;
}

/**
 * Matches a numeric value against contiguous half-open slab rows (`min < val <= max`).
 * Never drops a positive value between boundaries to 0%.
 */
export function matchSlab(value, slabs) {
  if (!Array.isArray(slabs) || slabs.length === 0) return { index: 0 };
  const val = Math.max(0, toNumber(value, 0));
  for (let i = 0; i < slabs.length; i++) {
    const s = slabs[i];
    const aboveMin = s.min === null || s.min === undefined ? true : i === 0 ? val >= s.min : val > s.min;
    const withinMax = s.max === null || s.max === undefined ? true : val <= s.max;
    if (aboveMin && withinMax) return { index: i, ...s };
  }
  return { index: slabs.length - 1, ...slabs[slabs.length - 1] };
}

export function loadSlabConfig() {
  try {
    const saved = localStorage.getItem(SLABS_STORAGE_KEY);
    if (!saved) return normalizeSlabConfig(DEFAULT_SLAB_CONFIG);
    return normalizeSlabConfig(JSON.parse(saved));
  } catch {
    return normalizeSlabConfig(DEFAULT_SLAB_CONFIG);
  }
}

export function saveSlabConfigLocal(config) {
  const normalized = normalizeSlabConfig(config);
  try {
    localStorage.setItem(SLABS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore quota/storage errors
  }
  try {
    window.dispatchEvent(new CustomEvent(SLABS_UPDATED_EVENT, { detail: normalized }));
  } catch {
    // ignore SSR
  }
  return normalized;
}

const CD_CATEGORY_RE =
  /\b(TV|LED|OLED|QLED|SMART\s*TV|TELEVISION|REFRIGERATOR|FRIDGE|REF|WASHING\s*MACHINE|WASHER|DRYER|AIR\s*CONDITIONER|AC|A\/C|COOLER|MICROWAVE|OVEN|GEYSER|WATER\s*HEATER|DISHWASHER|HOME\s*THEATRE|SOUND\s*BAR|LAPTOP|TABLET|CONSUMER\s*DURABLE|APPLIANCE|DEEP\s*FREEZER|CHIMNEY|PURIFIER)\b/i;

export function isCdProduct(inv) {
  if (!inv) return false;
  const fields = [
    inv.category,
    inv.product_category,
    inv.product_description,
    inv.product_model,
  ]
    .filter(Boolean)
    .join(" ");
  if (!fields) return false;
  if (
    /\b(MOBILE|SMARTPHONE|PHONE|HANDSET|5G)\b/i.test(fields) &&
    !/\b(TV|FRIDGE|REFRIGERATOR|WASHING\s*MACHINE|AIR\s*CONDITIONER|MICROWAVE)\b/i.test(fields)
  ) {
    return false;
  }
  return CD_CATEGORY_RE.test(fields);
}

/**
 * Computes incentive payout metrics from raw counts & add-on revenues.
 * Guarantees breakdown items sum strictly to `totalIncentive`.
 */
export function computeIncentiveMetrics(
  { mobileCases = 0, cdCases = 0, mobileAddonSum = 0, cdAddonSum = 0, crossSellCount = 0, crossSellPctOverride = null },
  slabConfig = DEFAULT_SLAB_CONFIG
) {
  const mCases = Math.max(0, Math.round(toNumber(mobileCases, 0)));
  const cCases = Math.max(0, Math.round(toNumber(cdCases, 0)));
  const mRev = Math.max(0, toNumber(mobileAddonSum, 0));
  const cRev = Math.max(0, toNumber(cdAddonSum, 0));
  const totalDisbursed = mCases + cCases;
  const totalAddonRev = mRev + cRev;

  const disbMatch = matchSlab(totalDisbursed, slabConfig.disbSlabs);
  const mobileDisbIncentive = mCases * toNumber(disbMatch.mobileAmt, 0);
  const cdDisbIncentive = cCases * toNumber(disbMatch.cdAmt, 0);
  const totalDisbIncentive = mobileDisbIncentive + cdDisbIncentive;

  const mobileRpc = mCases > 0 ? mRev / mCases : 0;
  const cdRpc = cCases > 0 ? cRev / cCases : 0;
  const overallRpc = totalDisbursed > 0 ? totalAddonRev / totalDisbursed : 0;

  const mobRpcMatch = matchSlab(mobileRpc, slabConfig.mobileRpcSlabs);
  const isAbove85 = totalDisbursed > 85;
  const activeMobPct = isAbove85 ? toNumber(mobRpcMatch.pctAbove85, 0) : toNumber(mobRpcMatch.pct, 0);
  const mobileCsBaseIncentive = mRev * (activeMobPct / 100);

  const cdRpcMatch = matchSlab(cdRpc, slabConfig.cdRpcSlabs);
  const activeCdPct = toNumber(cdRpcMatch.pct, 0);
  const cdCsBaseIncentive = cRev * (activeCdPct / 100);

  const csCount = Math.max(0, Math.round(toNumber(crossSellCount, 0)));
  const totalCrossSellPct =
    crossSellPctOverride !== null && crossSellPctOverride !== undefined
      ? Math.max(0, toNumber(crossSellPctOverride, 0))
      : totalDisbursed > 0
      ? (csCount / totalDisbursed) * 100
      : 0;

  const addlCsMatch = matchSlab(totalCrossSellPct, slabConfig.addlCsSlabs);
  const boosterPct = toNumber(addlCsMatch.boosterPct, 0);
  const baseCsIncentive = mobileCsBaseIncentive + cdCsBaseIncentive;
  const addlCsBoosterIncentive = baseCsIncentive * (boosterPct / 100);
  const totalCrossSellIncentive = baseCsIncentive + addlCsBoosterIncentive;
  const totalIncentive = totalDisbIncentive + totalCrossSellIncentive;

  const nextDisbSlab =
    disbMatch.index < slabConfig.disbSlabs.length - 1 ? slabConfig.disbSlabs[disbMatch.index + 1] : null;
  const nextDisbTarget = nextDisbSlab ? toNumber(disbMatch.max, 0) + 1 : null;
  const disbRemaining = nextDisbTarget ? Math.max(0, nextDisbTarget - totalDisbursed) : 0;
  const disbProgress =
    nextDisbSlab && toNumber(disbMatch.max, 0) > 0
      ? Math.min(100, (totalDisbursed / (toNumber(disbMatch.max, 0) + 1)) * 100)
      : 100;

  return {
    mobileCases: mCases,
    cdCases: cCases,
    totalDisbursed,
    mobileAddonSum: mRev,
    cdAddonSum: cRev,
    totalAddonRev,
    mobileRpc,
    cdRpc,
    overallRpc,
    crossSellCount: csCount,
    totalCrossSellPct,
    isAbove85,
    disbMatch,
    mobRpcMatch,
    cdRpcMatch,
    addlCsMatch,
    activeMobPct,
    activeCdPct,
    boosterPct,
    mobileDisbIncentive,
    cdDisbIncentive,
    totalDisbIncentive,
    mobileCsBaseIncentive,
    cdCsBaseIncentive,
    baseCsIncentive,
    addlCsBoosterIncentive,
    totalCrossSellIncentive,
    totalIncentive,
    nextDisbSlab,
    nextDisbTarget,
    disbRemaining,
    disbProgress,
  };
}

export function computeIncentivesFromInvoices(invoices, slabConfig = DEFAULT_SLAB_CONFIG) {
  let mobileCases = 0;
  let cdCases = 0;
  let mobileAddonSum = 0;
  let cdAddonSum = 0;
  let crossSellCount = 0;

  for (const inv of invoices || []) {
    const addons = parseAddons(inv?.addons, { fallbackProductPrice: toNumber(inv?.product_price, 0) });
    const invAddonSum = addons.reduce((s, a) => s + toNumber(a.amount, 0), 0);
    crossSellCount += addons.length;
    if (isCdProduct(inv)) {
      cdCases += 1;
      cdAddonSum += invAddonSum;
    } else {
      mobileCases += 1;
      mobileAddonSum += invAddonSum;
    }
  }

  return computeIncentiveMetrics(
    { mobileCases, cdCases, mobileAddonSum, cdAddonSum, crossSellCount },
    slabConfig
  );
}