// src/lib/localDb.js
// On-device IndexedDB cache & outbox (Dexie). One isolated DB per signed-in user.
// Dramatically reduces Supabase Postgres egress by serving cached rows across reloads
// and pulling only rows changed after the last sync cursor.
import Dexie from "dexie";

const USER_KEY = "sync_user_id";
export const SYNCED_TABLES = ["vendor_profiles", "invoices"]; // parents first

let currentUserId = null;
let db = null;

const dbNameFor = (id) => `invoice-app-${id}`;

export function setSyncUser(userId) {
  if (!userId) return;
  if (currentUserId && currentUserId !== userId && db) {
    db.close();
    db = null;
  }
  currentUserId = userId;
  try {
    localStorage.setItem(USER_KEY, userId);
  } catch {
    /* ignore */
  }
}

export function getSyncUserId() {
  if (currentUserId) return currentUserId;
  try {
    currentUserId = localStorage.getItem(USER_KEY);
  } catch {
    /* ignore */
  }
  return currentUserId;
}

export function clearSyncUser() {
  currentUserId = null;
  try {
    localStorage.removeItem(USER_KEY);
  } catch {
    /* ignore */
  }
  if (db) {
    db.close();
    db = null;
  }
}

export function openUserDb(userId) {
  const name = dbNameFor(userId);
  const instance = new Dexie(name);
  instance.version(2).stores({
    invoices: "id, user_id, created_at, updated_at, invoice_date, invoice_number, delivery_order_number, imei_serial, customer_mobile, vendor_id",
    vendor_profiles: "id, user_id, created_at, updated_at",
    outbox: "++seq, table, [table+id], failed",
    meta: "key",
  });
  return instance;
}

export function getDb() {
  const id = getSyncUserId();
  if (!id) throw new Error("Local database unavailable: not signed in");
  const name = dbNameFor(id);
  if (!db || db.name !== name) {
    if (db) db.close();
    db = openUserDb(id);
  }
  return db;
}

export function tryGetDb() {
  try {
    return getSyncUserId() ? getDb() : null;
  } catch {
    return null;
  }
}

export async function getMeta(key, dbInstance = null) {
  const target = dbInstance || getDb();
  const row = await target.table("meta").get(key);
  return row ? row.value : null;
}

export async function setMeta(key, value, dbInstance = null) {
  const target = dbInstance || getDb();
  await target.table("meta").put({ key, value });
}

export async function wipeUserDb(userId) {
  if (!userId) return;
  if (db && db.name === dbNameFor(userId)) {
    db.close();
    db = null;
  }
  try {
    await Dexie.delete(dbNameFor(userId));
  } catch (err) {
    console.warn("wipeUserDb warning:", err);
  }
}

/** Direct local cache write helpers (0 Postgres egress after create/update/delete). */
export async function cachePutRow(table, row) {
  const d = tryGetDb();
  if (!d || !row?.id) return;
  try {
    await d.table(table).put(row);
  } catch {
    /* ignore */
  }
}

export async function cacheDeleteRow(table, id) {
  const d = tryGetDb();
  if (!d || !id) return;
  try {
    await d.table(table).delete(id);
  } catch {
    /* ignore */
  }
}

export async function cacheReplaceTable(table, rows, cursorTs = null) {
  const d = tryGetDb();
  if (!d) return;
  try {
    await d.transaction("rw", d.table(table), d.table("meta"), async () => {
      await d.table(table).clear();
      if (rows?.length) await d.table(table).bulkPut(rows);
      if (cursorTs) await d.table("meta").put({ key: `cursor:${table}`, value: cursorTs });
      await d.table("meta").put({ key: `seeded:${table}`, value: Date.now() });
    });
  } catch {
    /* ignore */
  }
}

export async function cacheGetAll(table) {
  const d = tryGetDb();
  if (!d) return null;
  try {
    const seeded = await getMeta(`seeded:${table}`, d);
    if (!seeded) return null;
    const rows = await d.table(table).toArray();
    rows.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    return rows;
  } catch {
    return null;
  }
}

/**
 * Adds a pending change to the outbox using the caller's active transaction db instance.
 */
export async function queueOp(table, op, id, data = null, dbInstance = null) {
  const ob = (dbInstance || getDb()).table("outbox");
  const existing = await ob.where("[table+id]").equals([table, id]).sortBy("seq");
  const ins = existing.find((o) => o.op === "insert");
  const upd = existing.find((o) => o.op === "update");
  const del = existing.find((o) => o.op === "delete");

  if (op === "insert") {
    if (ins) {
      await ob.update(ins.seq, { data: { ...ins.data, ...data }, failed: false, error: null, attempts: 0 });
      return;
    }
    if (del) await ob.delete(del.seq);
    await ob.add({ table, id, op: "insert", data, ts: Date.now(), attempts: 0, failed: false, error: null });
    return;
  }

  if (op === "update") {
    if (del && !ins) return;
    if (ins) {
      await ob.update(ins.seq, { data: { ...ins.data, ...data }, failed: false, error: null, attempts: 0 });
      return;
    }
    if (upd) {
      await ob.update(upd.seq, { data: { ...upd.data, ...data }, failed: false, error: null, attempts: 0 });
      return;
    }
    await ob.add({ table, id, op: "update", data, ts: Date.now(), attempts: 0, failed: false, error: null });
    return;
  }

  if (op === "delete") {
    if (del) return;
    if (existing.length) await ob.bulkDelete(existing.map((o) => o.seq));
    if (ins) return;
    await ob.add({ table, id, op: "delete", data: null, ts: Date.now(), attempts: 0, failed: false, error: null });
  }
}
