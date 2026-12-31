// src/lib/repo.js
// Offline-first repository wrapper reading/writing Dexie and queueing background sync.
import { supabase } from "@/api/supabaseClient";
import { getDb, getSyncUserId, queueOp } from "./localDb";
import { requestSync } from "./sync";

function newId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0"));
  return `${h.slice(0, 4).join("")}-${h.slice(4, 6).join("")}-${h.slice(6, 8).join("")}-${h.slice(8, 10).join("")}-${h.slice(10).join("")}`;
}

const LOCKED = ["id", "user_id", "created_at", "updated_at"];

async function resolveActiveUserId() {
  const { data } = await supabase.auth.getSession();
  const sessionUid = data?.session?.user?.id;
  const syncUid = getSyncUserId();
  if (sessionUid && syncUid && sessionUid !== syncUid) {
    throw new Error("Session user mismatch. Please refresh and sign in again.");
  }
  const uid = sessionUid || syncUid;
  if (!uid) throw new Error("Not signed in.");
  return uid;
}

export function createRepo(table, { defaults = {} } = {}) {
  const tbl = () => getDb().table(table);

  return {
    async list(limit = 10000) {
      return tbl().orderBy("created_at").reverse().limit(limit).toArray();
    },

    async filter(filters = {}) {
      const entries = Object.entries(filters);
      if (filters.id !== undefined) {
        const row = await tbl().get(filters.id);
        return row && entries.every(([k, v]) => row[k] === v) ? [row] : [];
      }
      const rows = await tbl().orderBy("created_at").reverse().toArray();
      return rows.filter((r) => entries.every(([k, v]) => r[k] === v));
    },

    async create(data) {
      const userId = await resolveActiveUserId();
      const now = new Date().toISOString();
      const cleanData = { ...data };
      LOCKED.forEach((k) => delete cleanData[k]);

      const row = {
        ...defaults,
        ...cleanData,
        id: newId(),
        user_id: userId,
        created_at: now,
        updated_at: now,
      };
      const db = getDb();
      await db.transaction("rw", db.table(table), db.table("outbox"), async () => {
        await db.table(table).add(row);
        await queueOp(table, "insert", row.id, row, db);
      });
      requestSync();
      return row;
    },

    async update(id, data) {
      const db = getDb();
      let result;
      await db.transaction("rw", db.table(table), db.table("outbox"), async () => {
        const existing = await db.table(table).get(id);
        if (!existing) throw new Error("Record not found");
        const patch = { ...data };
        LOCKED.forEach((k) => delete patch[k]);
        result = { ...existing, ...patch, updated_at: new Date().toISOString() };
        await db.table(table).put(result);
        await queueOp(table, "update", id, patch, db);
      });
      requestSync();
      return result;
    },

    async delete(id) {
      const db = getDb();
      await db.transaction("rw", db.table(table), db.table("outbox"), async () => {
        const existing = await db.table(table).get(id);
        if (!existing) return;
        await db.table(table).delete(id);
        await queueOp(table, "delete", id, null, db);
      });
      requestSync();
    },
  };
}
