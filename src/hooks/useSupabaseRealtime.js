"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Reusable Supabase Realtime (`postgres_changes`) subscription hook.
 *
 * - Subscribes to one or more `public` tables with optional per-table `event` and `filter`.
 * - Debounces `onEvent` so multi-table bursts (e.g. document + route + audit log) trigger one clean sync.
 * - Re-syncs silently when the browser tab regains focus or becomes visible after sleep.
 * - Cleans up channel and pending timers cleanly on unmount.
 *
 * @param {object} options
 * @param {string} options.channelName Unique channel identifier for this component/user.
 * @param {Array<string | { table: string, event?: string, filter?: string }>} options.tables
 * @param {(payload?: object | null) => void} options.onEvent Callback fired on change or tab re-focus.
 * @param {boolean} [options.enabled=true]
 * @param {number} [options.debounceMs=300]
 */
export function useSupabaseRealtime({
  channelName,
  tables = [],
  onEvent,
  onStatusChange,
  enabled = true,
  debounceMs = 300,
}) {
  const onEventRef = useRef(onEvent);
  const onStatusChangeRef = useRef(onStatusChange);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  const tablesKey = JSON.stringify(
    tables.map((entry) =>
      typeof entry === "string"
        ? { table: entry, event: "*", filter: undefined }
        : {
            table: entry.table,
            event: entry.event ?? "*",
            filter: entry.filter ?? undefined,
          }
    )
  );

  useEffect(() => {
    if (!enabled || !channelName) return;

    const parsedTables = JSON.parse(tablesKey);
    if (!Array.isArray(parsedTables) || parsedTables.length === 0) return;

    const supabase = createClient();
    let debounceTimer = null;

    const scheduleSync = (payload = null) => {
      if (debounceMs <= 0) {
        onEventRef.current?.(payload);
        return;
      }
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        onEventRef.current?.(payload);
      }, debounceMs);
    };

    let channel = supabase.channel(channelName);

    for (const item of parsedTables) {
      const config = {
        event: item.event || "*",
        schema: "public",
        table: item.table,
      };
      if (item.filter) {
        config.filter = item.filter;
      }
      channel = channel.on("postgres_changes", config, (payload) => {
        scheduleSync(payload);
      });
    }

    channel.subscribe((status) => {
      onStatusChangeRef.current?.(status);
    });

    const handleVisibilityOrFocus = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      scheduleSync({ eventType: "FOCUS_SYNC" });
    };

    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleVisibilityOrFocus);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    }

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleVisibilityOrFocus);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      }
      supabase.removeChannel(channel);
    };
  }, [channelName, tablesKey, enabled, debounceMs]);
}

export default useSupabaseRealtime;
