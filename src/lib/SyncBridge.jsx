// src/lib/SyncBridge.jsx
// Starts throttled delta sync for the signed-in user and pushes updated rows from Dexie
// directly into React Query (`setQueryData`) — NEVER triggers full-table `invalidateQueries`!
import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CloudOff, RefreshCw, AlertTriangle } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { cacheGetAll } from "@/lib/localDb";
import {
  startSync,
  stopSync,
  onDataChanged,
  subscribeStatus,
  getStatus,
  retryFailed,
  syncNow,
} from "@/lib/sync";

export default function SyncBridge() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const s = useSyncExternalStore(subscribeStatus, getStatus);

  useEffect(() => {
    if (!user?.id) return;
    startSync(user.id);
    const off = onDataChanged(async (tables = []) => {
      if (tables.includes("invoices")) {
        const rows = await cacheGetAll("invoices");
        if (rows) queryClient.setQueryData(["invoices", user.id], rows);
      }
      if (tables.includes("vendor_profiles")) {
        const rows = await cacheGetAll("vendor_profiles");
        if (rows) queryClient.setQueryData(["vendor-profiles", user.id], rows);
      }
    });
    return () => {
      off();
      stopSync();
    };
  }, [user?.id, queryClient]);

  if (!user) return null;

  const show = !s.online || s.pending > 0 || s.failed > 0 || (Boolean(s.lastError) && !s.initialDone);
  if (!show) return null;

  let Icon = RefreshCw;
  let text = "Syncing...";
  let tone = "text-muted-foreground border-border bg-card/95";
  let spin = s.syncing;
  let onClick = null;

  if (s.failed > 0) {
    Icon = AlertTriangle;
    text = `${s.failed} change${s.failed > 1 ? "s" : ""} failed · Retry`;
    tone = "text-destructive border-destructive/40 bg-destructive/10";
    spin = false;
    onClick = retryFailed;
  } else if (!s.online) {
    Icon = CloudOff;
    text = s.pending > 0 ? `Offline · ${s.pending} queued` : "Offline mode";
    tone = "text-amber-700 dark:text-amber-300 border-amber-500/30 bg-amber-500/10";
    spin = false;
  } else if (s.lastError && !s.initialDone) {
    Icon = AlertTriangle;
    text = "Sync paused · Retry";
    tone = "text-amber-700 dark:text-amber-300 border-amber-500/30 bg-amber-500/10";
    spin = false;
    onClick = () => syncNow({ force: true });
  } else if (s.pending > 0) {
    text = `Syncing ${s.pending}…`;
  }

  const classes = `fixed bottom-20 md:bottom-4 right-3 md:right-4 z-40 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium shadow-sm backdrop-blur-sm ${tone}`;

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${classes} hover:opacity-90 transition-opacity`}>
        <Icon className={`h-3.5 w-3.5 ${spin ? "animate-spin" : ""}`} />
        <span>{text}</span>
      </button>
    );
  }

  return (
    <div role="status" aria-live="polite" className={classes}>
      <Icon className={`h-3.5 w-3.5 ${spin ? "animate-spin" : ""}`} />
      <span>{text}</span>
    </div>
  );
}
