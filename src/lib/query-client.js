// src/lib/query-client.js
// Aggressive low-egress React Query configuration:
//   - Serves instantly from memory + Dexie IndexedDB cache
//   - Never auto-refetches on tab focus, mount, or network reconnect
//   - Updates are applied locally on mutation and synced via lightweight delta checks
import { QueryClient } from "@tanstack/react-query";

export const queryClientInstance = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: Infinity,
      gcTime: 24 * 60 * 60 * 1000, // 24 hours in memory
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      networkMode: "always",
    },
    mutations: {
      networkMode: "always",
    },
  },
});
