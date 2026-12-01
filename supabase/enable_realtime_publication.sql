-- =============================================================================
-- SmartCampus CHMSU — Enable Supabase Realtime Publication & Replica Identity
-- =============================================================================
-- Idempotent migration. Safe to re-run in the Supabase SQL Editor.
--
-- What this migration does:
--   1. Adds all live operational tables to the `supabase_realtime` publication
--      (skipping any table that is already a member or does not exist).
--   2. Sets `REPLICA IDENTITY FULL` on each operational table so `UPDATE` and
--      `DELETE` events reliably deliver complete row payloads under RLS.
-- =============================================================================

DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'notifications',
    'documents',
    'document_routes',
    'announcements',
    'profiles',
    'audit_logs',
    'system_settings'
  ];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    -- Only process tables that exist in the public schema
    IF EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = v_table
        AND c.relkind = 'r'
    ) THEN
      -- 1. Set REPLICA IDENTITY FULL for complete UPDATE / DELETE payloads under RLS
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', v_table);

      -- 2. Add to supabase_realtime publication if not already present
      IF EXISTS (
        SELECT 1
        FROM pg_publication
        WHERE pubname = 'supabase_realtime'
      ) AND NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format(
          'ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',
          v_table
        );
      END IF;
    END IF;
  END LOOP;
END;
$$;
