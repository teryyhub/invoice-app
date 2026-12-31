// src/api/vendorProfiles.js
// Low-egress vendor profiles API with slim projections, Dexie cache, delta sync,
// and in-place React Query cache patchers.
import { supabase } from "./supabaseClient";
import { deleteStorageByUrl } from "./storage";
import {
  cacheDeleteRow,
  cacheGetAll,
  cachePutRow,
  cacheReplaceTable,
  getMeta,
  setMeta,
  tryGetDb,
} from "@/lib/localDb";

const PAGE_SIZE = 1000;
const DELTA_OVERLAP_MS = 10 * 1000;
const LOCKED_UPDATE_FIELDS = new Set(["id", "user_id", "created_at"]);
const ALLOWED_FILTER_COLS = new Set(["id", "user_id", "gstin", "vendor_name", "address"]);

export const VENDOR_COLS = "id,user_id,vendor_name,gstin,address,vendor_address,stamp_url,created_at,updated_at";

function stripLocked(data) {
  const out = {};
  Object.entries(data || {}).forEach(([k, v]) => {
    if (!LOCKED_UPDATE_FIELDS.has(k) && v !== undefined) out[k] = v;
  });
  return out;
}

function sortNewest(rows) {
  return [...(rows || [])].sort((a, b) =>
    String(b?.created_at || "").localeCompare(String(a?.created_at || ""))
  );
}

function maxTimestamp(rows, prev = null) {
  let max = prev || null;
  for (const r of rows || []) {
    const ts = r?.updated_at || r?.created_at;
    if (ts && (!max || ts > max)) max = ts;
  }
  return max;
}

export function patchVendorInCache(queryClient, row) {
  if (!row?.id || !queryClient) return;
  queryClient.setQueriesData({ queryKey: ["vendor-profiles"] }, (old) => {
    if (!Array.isArray(old)) return [row];
    const idx = old.findIndex((r) => r.id === row.id);
    if (idx >= 0) {
      const copy = [...old];
      copy[idx] = { ...copy[idx], ...row };
      return copy;
    }
    return sortNewest([row, ...old]);
  });
  queryClient.setQueryData(["vendor-profile", row.id], row);
}

export function removeVendorFromCache(queryClient, id) {
  if (!id || !queryClient) return;
  queryClient.setQueriesData({ queryKey: ["vendor-profiles"] }, (old) =>
    Array.isArray(old) ? old.filter((r) => r.id !== id) : old
  );
  queryClient.removeQueries({ queryKey: ["vendor-profile", id] });
}

async function fetchAllVendors({ since = null, cap = 500 } = {}) {
  const results = [];
  let from = 0;
  while (results.length < cap) {
    const batch = Math.min(PAGE_SIZE, cap - results.length);
    let q = supabase
      .from("vendor_profiles")
      .select(VENDOR_COLS)
      .order(since ? "updated_at" : "created_at", { ascending: Boolean(since) })
      .order("id", { ascending: true })
      .range(from, from + batch - 1);
    if (since) q = q.gt("updated_at", since);
    const { data, error } = await q;
    if (error) throw error;
    if (!data || data.length === 0) break;
    results.push(...data);
    if (data.length < batch) break;
    from += data.length;
  }
  return results;
}

const inflightVendors = { full: null, delta: null };

export const VendorProfile = {
  async list(limit = 500, { forceFull = false, delta = false } = {}) {
    if (!forceFull) {
      const cached = await cacheGetAll("vendor_profiles");
      if (cached !== null) {
        if (delta && (typeof navigator === "undefined" || navigator.onLine)) {
          if (!inflightVendors.delta) {
            inflightVendors.delta = this.pullDelta().finally(() => { inflightVendors.delta = null; });
          }
          await inflightVendors.delta;
          const updated = await cacheGetAll("vendor_profiles");
          return (updated || cached).slice(0, limit);
        }
        return cached.slice(0, limit);
      }
    }
    if (inflightVendors.full) {
      const rows = await inflightVendors.full;
      return rows.slice(0, limit);
    }
    inflightVendors.full = (async () => {
      const rows = await fetchAllVendors({ cap: limit });
      const sorted = sortNewest(rows);
      await cacheReplaceTable("vendor_profiles", sorted, maxTimestamp(sorted));
      return sorted;
    })().finally(() => {
      inflightVendors.full = null;
    });
    const sorted = await inflightVendors.full;
    return sorted.slice(0, limit);
  },

  async pullDelta() {
    const db = tryGetDb();
    if (!db) return { changed: false, count: 0 };
    if (typeof navigator !== "undefined" && !navigator.onLine) return { changed: false, count: 0 };

    const saved = await getMeta("cursor:vendor_profiles", db);
    if (!saved) {
      const rows = await fetchAllVendors();
      const sorted = sortNewest(rows);
      await cacheReplaceTable("vendor_profiles", sorted, maxTimestamp(sorted));
      return { changed: sorted.length > 0, count: sorted.length };
    }

    const since = new Date(new Date(saved).getTime() - DELTA_OVERLAP_MS).toISOString();
    const deltaRows = await fetchAllVendors({ since });
    if (deltaRows.length > 0) {
      await db.table("vendor_profiles").bulkPut(deltaRows);
      await setMeta("cursor:vendor_profiles", maxTimestamp(deltaRows, saved), db);
      return { changed: true, count: deltaRows.length };
    }
    return { changed: false, count: 0 };
  },

  async filter(filters = {}) {
    let query = supabase.from("vendor_profiles").select(VENDOR_COLS);
    Object.entries(filters).forEach(([k, v]) => {
      if (!ALLOWED_FILTER_COLS.has(k)) return;
      if (v === null) query = query.is(k, null);
      else if (v !== undefined) query = query.eq(k, v);
    });
    const { data, error } = await query;
    if (error) throw error;
    return data || [];
  },

  async create(data) {
    const payload = stripLocked(data);
    payload.updated_at = new Date().toISOString();
    const { data: sessionData } = await supabase.auth.getSession();
    const uid = sessionData?.session?.user?.id;
    if (uid && !payload.user_id) payload.user_id = uid;

    const { data: row, error } = await supabase
      .from("vendor_profiles")
      .insert(payload)
      .select(VENDOR_COLS)
      .single();
    if (error) throw error;
    await cachePutRow("vendor_profiles", row);
    return row;
  },

  async update(id, data) {
    if (!id) throw new Error("Vendor ID is required.");
    const patch = stripLocked(data);
    patch.updated_at = new Date().toISOString();
    const { data: row, error } = await supabase
      .from("vendor_profiles")
      .update(patch)
      .eq("id", id)
      .select(VENDOR_COLS)
      .single();
    if (error) throw error;
    await cachePutRow("vendor_profiles", row);
    return row;
  },

  async delete(id) {
    if (!id) throw new Error("Vendor ID is required.");
    let stampUrl = null;
    try {
      const db = tryGetDb();
      const local = db ? await db.table("vendor_profiles").get(id) : null;
      stampUrl = local?.stamp_url || null;
      if (!stampUrl) {
        const { data } = await supabase.from("vendor_profiles").select("stamp_url").eq("id", id).maybeSingle();
        stampUrl = data?.stamp_url || null;
      }
    } catch {
      // ignore
    }
    const { error } = await supabase.from("vendor_profiles").delete().eq("id", id);
    if (error) throw error;
    await cacheDeleteRow("vendor_profiles", id);
    if (stampUrl) await deleteStorageByUrl(stampUrl, "stamps");
  },
};
