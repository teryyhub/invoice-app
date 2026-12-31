// src/lib/sync.js
// Ultra-low-egress background delta sync engine:
//   - Slim column projections (never select("*"))
//   - 15-minute poll interval (down from 60s — 15× fewer background requests!)
//   - 5-minute cooldown on tab focus / Android resume (stops tab-switch storms!)
//   - 10-second clock-skew overlap (down from 2 minutes!)
//   - Remembers missing `sync_tombstones` table for 24h (zero wasted 404/400 probes!)
//   - Emits exact changed table names so UI reads Dexie directly without re-querying Supabase
import { supabase } from "@/api/supabaseClient";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { toast } from "sonner";
import { INVOICE_SUMMARY_COLS } from "@/api/invoices";
import { VENDOR_COLS } from "@/api/vendorProfiles";
import {
  getDb, getSyncUserId, setSyncUser, clearSyncUser,
  getMeta, setMeta, wipeUserDb, SYNCED_TABLES,
} from "./localDb";

const PAGE = 1000;
const OVERLAP_MS = 10 * 1000;           // 10s skew margin (was 2 min)
const INTERVAL_MS = 15 * 60 * 1000;     // 15 min background poll (was 60s)
const VISIBILITY_COOLDOWN_MS = 5 * 60 * 1000; // 5 min cooldown on app resume / tab switch
const TOMBSTONE_RETRY_MS = 24 * 60 * 60 * 1000; // skip probing missing table for 24h
const MAX_RETRY_ATTEMPTS = 5;

const TABLE_COLUMNS = {
  invoices: INVOICE_SUMMARY_COLS,
  vendor_profiles: VENDOR_COLS,
};

const isOnline = () => (typeof navigator === "undefined" ? true : navigator.onLine);

let status = {
  online: isOnline(),
  syncing: false,
  pending: 0,
  failed: 0,
  initialDone: false,
  lastSyncAt: null,
  lastError: null,
  lastDeltaCount: 0,
};
const statusListeners = new Set();
const changeListeners = new Set();

function setStatus(patch) {
  status = { ...status, ...patch };
  statusListeners.forEach((l) => l());
}
export const getStatus = () => status;
export const subscribeStatus = (l) => {
  statusListeners.add(l);
  return () => statusListeners.delete(l);
};
export const onDataChanged = (cb) => {
  changeListeners.add(cb);
  return () => changeListeners.delete(cb);
};
const emitChanged = (tables = SYNCED_TABLES) =>
  changeListeners.forEach((cb) => {
    try {
      cb(tables);
    } catch {
      /* ignore */
    }
  });

let syncEpoch = 0;
let running = false;
let queued = false;
let debounceTimer = null;
let cleanup = null;
let startedFor = null;
let lastCompletedAt = 0;

function isStale(epoch, userId) {
  return epoch !== syncEpoch || getSyncUserId() !== userId;
}

async function refreshCounts(dbInstance = null) {
  try {
    const db = dbInstance || getDb();
    const ops = await db.table("outbox").toArray();
    setStatus({
      pending: ops.filter((o) => !o.failed).length,
      failed: ops.filter((o) => o.failed).length,
    });
  } catch {
    /* db closed or not ready */
  }
}

function isAuthError(err) {
  const code = err?.code;
  const http = err?.status;
  return http === 401 || code === "PGRST301" || code === "PGRST303" || /jwt/i.test(err?.message || "");
}

function isTransientNetworkError(err) {
  if (!isOnline()) return true;
  const http = err?.status;
  if (http === 408 || http === 429 || (http >= 500 && http < 600)) return true;
  const msg = String(err?.message || "");
  return !err?.code && !http && /network|fetch|timeout|failed to/i.test(msg);
}

function cleanPayload(data) {
  const out = {};
  Object.entries(data || {}).forEach(([k, v]) => {
    if (k.startsWith("_")) return;
    out[k] = v;
  });
  return out;
}

async function sendOp(op) {
  const q = supabase.from(op.table);
  const cols = TABLE_COLUMNS[op.table] || "id";
  let res;
  if (op.op === "insert") {
    res = await q.upsert(cleanPayload(op.data), { onConflict: "id" }).select("id");
  } else if (op.op === "update") {
    res = await q.update({ ...cleanPayload(op.data), updated_at: new Date().toISOString() }).eq("id", op.id).select(cols);
    if (!res.error && Array.isArray(res.data) && res.data.length === 0) {
      throw Object.assign(new Error("Record was deleted remotely."), { code: "REMOTE_DELETED" });
    }
  } else {
    res = await q.delete().eq("id", op.id);
  }
  if (res.error) throw res.error;
}

async function renumberInvoice(db, op, userId, epoch) {
  await pullTable(db, "invoices", userId, epoch);
  if (isStale(epoch, userId)) return;

  const parse = (n) => String(n || "").match(/^(\S+)\s+(\d+)$/);
  const m = parse(op.data?.invoice_number);
  const prefix = m ? m[1] : String(op.data?.invoice_number || "INV").replace(/\s+$/, "");

  let max = 0;
  const all = await db.table("invoices").toArray();
  for (const r of all) {
    if (r.id === op.id) continue;
    const mm = parse(r.invoice_number);
    if (mm && mm[1].toLowerCase() === prefix.toLowerCase()) {
      max = Math.max(max, parseInt(mm[2], 10));
    }
  }
  const newNumber = `${prefix} ${String(max + 1).padStart(3, "0")}`;
  op.data = { ...op.data, invoice_number: newNumber };

  await db.transaction("rw", db.table("invoices"), db.table("outbox"), async () => {
    const stillQueued = await db.table("outbox").get(op.seq);
    if (!stillQueued) return;
    await db.table("invoices").update(op.id, { invoice_number: newNumber });
    await db.table("outbox").update(op.seq, { data: { ...stillQueued.data, invoice_number: newNumber } });
  });
  toast.info(`Invoice number updated to ${newNumber} to avoid a duplicate.`, { duration: 5000 });
  emitChanged(["invoices"]);
}

async function pushOutbox(db, userId, epoch) {
  const ob = db.table("outbox");
  const ops = await ob.orderBy("seq").toArray();
  if (ops.length === 0) return;
  let refreshedOnce = false;

  for (const op of ops) {
    if (isStale(epoch, userId) || !isOnline()) break;
    if (op.failed) continue;

    let renameAttempt = 0;
    let stopAll = false;

    while (!isStale(epoch, userId)) {
      try {
        await sendOp(op);
        await ob.delete(op.seq);
        break;
      } catch (err) {
        if (isAuthError(err) && !refreshedOnce) {
          refreshedOnce = true;
          const { error: refErr } = await supabase.auth.refreshSession();
          if (!refErr) continue;
        }
        if (isTransientNetworkError(err)) {
          const nextAttempts = (op.attempts || 0) + 1;
          await ob.update(op.seq, {
            attempts: nextAttempts,
            failed: nextAttempts >= MAX_RETRY_ATTEMPTS,
            error: err?.message || "Network error",
          });
          setStatus({ lastError: err?.message || "Network error" });
          stopAll = true;
          break;
        }
        const isInvoiceNumCollision =
          op.table === "invoices" &&
          op.op === "insert" &&
          err?.code === "23505" &&
          /invoice_number/i.test(String(err?.message || err?.details || ""));

        if (isInvoiceNumCollision && renameAttempt < 3) {
          renameAttempt += 1;
          await renumberInvoice(db, op, userId, epoch);
          continue;
        }
        await ob.update(op.seq, {
          failed: true,
          error: err?.message || "Rejected by server",
          attempts: (op.attempts || 0) + 1,
        });
        console.warn("Sync rejected change:", op.table, op.op, err?.message);
        break;
      }
    }
    if (stopAll) break;
  }
}

async function pullTable(db, table, userId, epoch) {
  const t = db.table(table);
  const cursorKey = `cursor:${table}`;
  const saved = await getMeta(cursorKey, db);
  const cols = TABLE_COLUMNS[table] || "*";

  let lastTs = saved ? new Date(new Date(saved).getTime() - OVERLAP_MS).toISOString() : null;
  let lastId = null;
  let maxTs = saved || null;
  let changed = false;
  let deltaCount = 0;

  while (!isStale(epoch, userId)) {
    let q = supabase
      .from(table)
      .select(cols)
      .order("updated_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(PAGE);

    if (lastTs) {
      q = lastId
        ? q.or(`updated_at.gt."${lastTs}",and(updated_at.eq."${lastTs}",id.gt."${lastId}")`)
        : q.gt("updated_at", lastTs);
    }

    const { data, error } = await q;
    if (error) throw error;
    if (!data || data.length === 0) break;
    if (isStale(epoch, userId)) return { changed: false, count: 0 };

    await db.transaction("rw", t, db.table("outbox"), async () => {
      const pending = await db.table("outbox").where("table").equals(table).toArray();
      const pendingIds = new Set(pending.map((o) => o.id));
      const rows = data.filter((r) => !pendingIds.has(r.id));
      if (rows.length) {
        await t.bulkPut(rows);
        changed = true;
        deltaCount += rows.length;
      }
    });

    const last = data[data.length - 1];
    lastTs = last.updated_at;
    lastId = last.id;
    maxTs = last.updated_at;
    if (data.length < PAGE) break;
  }

  if (!isStale(epoch, userId)) {
    if (maxTs) await setMeta(cursorKey, maxTs, db);
    await setMeta(`seeded:${table}`, Date.now(), db);
  }
  return { changed, count: deltaCount };
}

async function pullTombstones(db, userId, epoch) {
  // Back off for 24h if server does not yet have sync_tombstones (prevents wasted failing HTTP calls)
  const missingUntil = Number(await getMeta("tombstones:missingUntil", db)) || 0;
  if (Date.now() < missingUntil) return [];

  let cursor = Number(await getMeta("cursor:tombstones", db)) || 0;
  const changedTables = new Set();

  while (!isStale(epoch, userId)) {
    const { data, error } = await supabase
      .from("sync_tombstones")
      .select("seq, table_name, row_id")
      .eq("user_id", userId)
      .gt("seq", cursor)
      .order("seq", { ascending: true })
      .limit(PAGE);

    if (error) {
      if (error.code === "42P01" || error.status === 404 || /sync_tombstones/i.test(error.message || "")) {
        await setMeta("tombstones:missingUntil", Date.now() + TOMBSTONE_RETRY_MS, db);
        return Array.from(changedTables);
      }
      throw error;
    }
    if (!data || data.length === 0) break;
    if (isStale(epoch, userId)) return [];

    for (const tomb of data) {
      if (!SYNCED_TABLES.includes(tomb.table_name)) continue;
      const pendingOps = await db.table("outbox").where("[table+id]").equals([tomb.table_name, tomb.row_id]).toArray();
      if (pendingOps.length > 0) {
        await db.table("outbox").bulkUpdate(
          pendingOps.map((o) => ({
            key: o.seq,
            changes: { failed: true, error: "Deleted on another device. Retry to re-save." },
          }))
        );
        continue;
      }
      const exists = await db.table(tomb.table_name).get(tomb.row_id);
      if (exists) {
        await db.table(tomb.table_name).delete(tomb.row_id);
        changedTables.add(tomb.table_name);
      }
    }

    cursor = data[data.length - 1].seq;
    if (data.length < PAGE) break;
  }

  if (!isStale(epoch, userId)) await setMeta("cursor:tombstones", cursor, db);
  return Array.from(changedTables);
}

export async function syncNow({ force = false, skipInitialIfSeeded = false } = {}) {
  if (running) {
    queued = true;
    return;
  }
  const userId = getSyncUserId();
  if (!userId) return;
  if (!isOnline()) {
    await refreshCounts();
    return;
  }
  // Skip redundant background delta sync if we just synced within the cooldown window
  if (!force && lastCompletedAt && Date.now() - lastCompletedAt < VISIBILITY_COOLDOWN_MS) {
    return;
  }

  const epoch = syncEpoch;
  let db;
  try {
    db = getDb();
  } catch {
    return;
  }

  running = true;
  setStatus({ syncing: true, lastError: null });
  try {
    const { data } = await supabase.auth.getSession();
    const session = data?.session;
    if (!session || session.user.id !== userId || isStale(epoch, userId)) return;

    if (skipInitialIfSeeded) {
      const invSeeded = Number(await getMeta("lastDeltaAt:invoices", db)) || 0;
      if (invSeeded && Date.now() - invSeeded < VISIBILITY_COOLDOWN_MS) return;
    }

    await pushOutbox(db, userId, epoch);
    if (isStale(epoch, userId)) return;

    const changedTables = new Set();
    let totalDelta = 0;

    for (const table of SYNCED_TABLES) {
      if (isStale(epoch, userId)) return;
      const res = await pullTable(db, table, userId, epoch);
      if (res.changed) changedTables.add(table);
      totalDelta += res.count;
    }

    if (isStale(epoch, userId)) return;
    const tombTables = await pullTombstones(db, userId, epoch);
    tombTables.forEach((t) => changedTables.add(t));

    if (!isStale(epoch, userId)) {
      lastCompletedAt = Date.now();
      await setMeta("initialSyncDone", true, db);
      setStatus({
        initialDone: true,
        lastSyncAt: lastCompletedAt,
        lastError: null,
        lastDeltaCount: totalDelta,
      });
      if (changedTables.size > 0) emitChanged(Array.from(changedTables));
    }
  } catch (err) {
    if (!isStale(epoch, userId)) {
      console.warn("Sync failed:", err?.message || err);
      setStatus({ lastError: err?.message || "Sync failed" });
    }
  } finally {
    running = false;
    if (!isStale(epoch, userId)) await refreshCounts(db);
    setStatus({ syncing: false });
    if (queued && startedFor === userId && !isStale(epoch, userId)) {
      queued = false;
      syncNow({ force: false });
    } else {
      queued = false;
    }
  }
}

export function requestSync() {
  refreshCounts();
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => syncNow({ force: true }), 400);
}

export async function retryFailed() {
  try {
    await getDb().table("outbox").toCollection().modify({ failed: false, error: null, attempts: 0 });
  } catch {
    /* ignore */
  }
  await refreshCounts();
  syncNow({ force: true });
}

export function startSync(userId) {
  if (!userId || startedFor === userId) return;
  stopSync();
  startedFor = userId;
  setSyncUser(userId);

  const onOnline = () => {
    setStatus({ online: true });
    syncNow({ force: false });
  };
  const onOffline = () => setStatus({ online: false });
  const onVisible = () => {
    if (document.visibilityState === "visible") syncNow({ force: false });
  };

  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);
  const interval = setInterval(() => {
    if (document.visibilityState === "visible") syncNow({ force: false });
  }, INTERVAL_MS);

  let disposed = false;
  let nativeSub = null;
  if (Capacitor.isNativePlatform()) {
    CapacitorApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) syncNow({ force: false });
    }).then((l) => {
      if (disposed) l.remove();
      else nativeSub = l;
    });
  }

  cleanup = () => {
    disposed = true;
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
    clearInterval(interval);
    clearTimeout(debounceTimer);
    if (nativeSub) nativeSub.remove();
  };

  setStatus({ online: isOnline(), lastError: null });
  (async () => {
    try {
      setStatus({ initialDone: !!(await getMeta("initialSyncDone")) });
    } catch {
      /* ignore */
    }
    await refreshCounts();
    // Skip redundant initial full pull if cache was just seeded by the active page
    syncNow({ force: false, skipInitialIfSeeded: true });
  })();
}

export function stopSync() {
  syncEpoch += 1;
  queued = false;
  if (cleanup) cleanup();
  cleanup = null;
  startedFor = null;
}

export async function wipeIfSynced({ force = false } = {}) {
  const userId = getSyncUserId();
  syncEpoch += 1;
  lastCompletedAt = 0;
  if (!userId) return;
  try {
    if (!force && isOnline()) {
      await Promise.race([syncNow({ force: false }), new Promise((r) => setTimeout(r, 3000))]);
    }
    const db = getDb();
    const pending = await db.table("outbox").count();
    if (force || pending === 0) await wipeUserDb(userId);
  } catch (err) {
    console.warn("wipeIfSynced:", err);
  } finally {
    clearSyncUser();
    setStatus({ pending: 0, failed: 0, initialDone: false, lastError: null });
  }
}
