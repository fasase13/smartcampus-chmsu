-- =============================================================================
-- SmartCampus CHMSU — Add 'advisory' Announcement Category & Fix Log Actors RLS
-- =============================================================================
-- Idempotent migration. Safe to re-run in the Supabase SQL Editor.

-- -----------------------------------------------------------------------------
-- 1. Add 'advisory' to public.announcement_category enum
-- -----------------------------------------------------------------------------
ALTER TYPE public.announcement_category ADD VALUE IF NOT EXISTS 'advisory';

-- -----------------------------------------------------------------------------
-- 2. Helper: private.current_user_is_central_rmo()
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION private.current_user_is_central_rmo()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND p.role = 'rmo'::public.user_role
      AND p.rmo_scope IN ('central', 'central_rmo')
  );
$$;

REVOKE ALL ON FUNCTION private.current_user_is_central_rmo() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_user_is_central_rmo() TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Fix public.profiles SELECT RLS for cross-campus actor resolution
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_authenticated_read" ON public.profiles;
CREATE POLICY "profiles_authenticated_read"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR private.current_user_role() = 'superadmin'::public.user_role
    OR private.current_user_is_central_rmo()
    OR (
      private.current_user_role() = 'campus_admin'::public.user_role
      AND campus_id = private.current_user_campus_id()
    )
    OR (
      private.current_user_role() IN (
        'campus_admin'::public.user_role,
        'rmo'::public.user_role,
        'faculty'::public.user_role,
        'staff'::public.user_role
      )
      AND is_active = true
      AND approval_status = 'approved'
      AND (
        campus_id = private.current_user_campus_id()
        OR role IN (
          'superadmin'::public.user_role,
          'campus_admin'::public.user_role,
          'rmo'::public.user_role,
          'faculty'::public.user_role,
          'staff'::public.user_role
        )
      )
    )
    OR (
      private.current_user_role() = 'student'::public.user_role
      AND campus_id = private.current_user_campus_id()
      AND role = 'faculty'::public.user_role
      AND is_active = true
      AND approval_status = 'approved'
      AND show_on_kiosk = true
    )
  );

-- -----------------------------------------------------------------------------
-- 4. BEFORE INSERT safety triggers: always populate actor_id / acted_by on user actions
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fill_audit_log_actor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.actor_id IS NULL
     AND auth.uid() IS NOT NULL
     AND coalesce(NEW.action, '') NOT ILIKE '%delay%'
     AND coalesce(NEW.action, '') NOT ILIKE '%sla%'
  THEN
    NEW.actor_id := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_fill_actor ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_fill_actor
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_audit_log_actor();

CREATE OR REPLACE FUNCTION public.fill_document_route_actor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.acted_by IS NULL
     AND auth.uid() IS NOT NULL
     AND NEW.action <> 'delay_flagged'::public.route_action
  THEN
    NEW.acted_by := auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_document_routes_fill_actor ON public.document_routes;
CREATE TRIGGER trg_document_routes_fill_actor
  BEFORE INSERT ON public.document_routes
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_document_route_actor();

-- -----------------------------------------------------------------------------
-- 5. Backfill existing non-SLA audit_logs rows where actor_id IS NULL
--    (auto-detects the actual ID/type column on public.audit_logs)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_id_col text;
  v_type_col text;
  v_id_expr text;
  v_type_filter text := '';
BEGIN
  -- Detect which ID column public.audit_logs uses
  SELECT column_name INTO v_id_col
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'audit_logs'
    AND column_name IN ('target_id', 'entity_id', 'resource_id', 'record_id', 'document_id')
  ORDER BY array_position(ARRAY['target_id', 'entity_id', 'resource_id', 'record_id', 'document_id'], column_name)
  LIMIT 1;

  -- Detect which type column public.audit_logs uses (if any)
  SELECT column_name INTO v_type_col
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'audit_logs'
    AND column_name IN ('target_type', 'entity_type', 'resource_type', 'table_name')
  ORDER BY array_position(ARRAY['target_type', 'entity_type', 'resource_type', 'table_name'], column_name)
  LIMIT 1;

  IF v_id_col IS NULL THEN
    -- Fallback to jsonb metadata/details column if present
    SELECT column_name INTO v_id_col
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'audit_logs'
      AND column_name IN ('metadata', 'details')
    LIMIT 1;

    IF v_id_col IS NULL THEN
      RAISE NOTICE 'No document reference column found on public.audit_logs; skipping backfill.';
      RETURN;
    END IF;

    v_id_expr := format('NULLIF(a.%I->>''document_id'', '''')', v_id_col);
  ELSE
    v_id_expr := format('a.%I::text', v_id_col);
  END IF;

  IF v_type_col IS NOT NULL THEN
    v_type_filter := format(' AND a.%I::text IN (''document'', ''documents'') ', v_type_col);
  END IF;

  ALTER TABLE public.audit_logs DISABLE TRIGGER USER;

  -- 5a. Match against document_routes by document_id + closest timestamp (within 10 seconds)
  EXECUTE format($q$
    UPDATE public.audit_logs al
    SET actor_id = matched.acted_by
    FROM (
      SELECT DISTINCT ON (a.id)
        a.id AS audit_id,
        r.acted_by
      FROM public.audit_logs a
      JOIN public.document_routes r
        ON r.document_id::text = %s
       AND r.acted_by IS NOT NULL
       AND abs(extract(epoch FROM (r.created_at - a.created_at))) <= 10
      WHERE a.actor_id IS NULL
        %s
        AND coalesce(a.action, '') NOT ILIKE '%%delay%%'
        AND coalesce(a.action, '') NOT ILIKE '%%sla%%'
      ORDER BY a.id, abs(extract(epoch FROM (r.created_at - a.created_at))) ASC
    ) AS matched
    WHERE al.id = matched.audit_id
      AND al.actor_id IS NULL
  $q$, v_id_expr, v_type_filter);

  -- 5b. Fallback for remaining non-SLA document logs: use documents.created_by
  EXECUTE format($q$
    UPDATE public.audit_logs al
    SET actor_id = d.created_by
    FROM public.documents d
    WHERE al.actor_id IS NULL
      %s
      AND %s = d.id::text
      AND d.created_by IS NOT NULL
      AND coalesce(al.action, '') NOT ILIKE '%%delay%%'
      AND coalesce(al.action, '') NOT ILIKE '%%sla%%'
  $q$, replace(v_type_filter, 'a.', 'al.'), replace(v_id_expr, 'a.', 'al.'));

  ALTER TABLE public.audit_logs ENABLE TRIGGER USER;
EXCEPTION WHEN OTHERS THEN
  ALTER TABLE public.audit_logs ENABLE TRIGGER USER;
  RAISE;
END
$$;