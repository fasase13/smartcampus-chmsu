-- =============================================================================
-- SmartCampus CHMSU — Fix Documents INSERT & RETURNING RLS Policy
-- =============================================================================
-- Idempotent migration. Safe to re-run in the Supabase SQL Editor.
--
-- Root Cause Fixed:
--   1. Supabase `.insert(...).select("*").single()` executes `INSERT ... RETURNING *`,
--      which evaluates BOTH the INSERT `WITH CHECK` policy AND the SELECT `USING`
--      policy on the newly inserted row.
--   2. `documents_authorized_read` previously relied ONLY on
--      `public.can_access_document(id, auth.uid())`, which is declared `STABLE`
--      and re-queries `public.documents`. In PostgreSQL, a `STABLE` function reads
--      the outer statement snapshot and CANNOT see the uncommitted row being
--      inserted by `INSERT ... RETURNING *`, returning `false` and throwing:
--        `new row violates row-level security policy for table "documents"`
--   3. This migration drops any conflicting INSERT policies on `public.documents`
--      and `public.document_routes`, enforces explicit role-aware INSERT checks
--      for `faculty`/`staff` (`status = 'pending_rmo_verification'`) and `rmo`
--      (direct dispatch), and guarantees `created_by = auth.uid()` + campus RMO
--      pending-queue access directly in `documents_authorized_read`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Drop ALL existing INSERT policies on public.documents & public.document_routes
--    so no conflicting legacy policy can block or bypass registration
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('documents', 'document_routes')
      AND cmd = 'INSERT'
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON %I.%I;',
      pol.policyname,
      pol.schemaname,
      pol.tablename
    );
  END LOOP;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. public.documents — Clean, Explicit INSERT Policy
--    * Active, approved `faculty` / `staff` / `dept_head`:
--        - created_by = auth.uid()
--        - origin_campus_id = me.campus_id
--        - status = 'pending_rmo_verification'
--        - cannot self-assign as recipient/holder
--    * Active, approved `rmo`:
--        - created_by = auth.uid()
--        - origin_campus_id = me.campus_id
--        - direct dispatch allowed (cannot self-assign as recipient/holder)
-- -----------------------------------------------------------------------------
CREATE POLICY "documents_staff_insert"
  ON public.documents FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND current_holder_id IS DISTINCT FROM (SELECT auth.uid())
    AND requested_recipient_id IS DISTINCT FROM (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND me.campus_id IS NOT NULL
        AND origin_campus_id = me.campus_id
        AND (
          (
            me.role::text IN ('faculty', 'staff', 'dept_head')
            AND status::text = 'pending_rmo_verification'
          )
          OR me.role::text = 'rmo'
        )
    )
  );

-- -----------------------------------------------------------------------------
-- 3. public.documents — Fix SELECT Policy for INSERT ... RETURNING *
--    * Author (`created_by = auth.uid()`) can ALWAYS select their own rows
--      directly (evaluated inline on the row, so INSERT ... RETURNING * passes
--      immediately for `pending_rmo_verification` & `returned_by_rmo`).
--    * Active campus RMO can ALWAYS select `pending_rmo_verification` rows
--      originating from their assigned campus.
--    * All other authorized access continues via `public.can_access_document()`.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "documents_authorized_read" ON public.documents;
CREATE POLICY "documents_authorized_read"
  ON public.documents FOR SELECT
  TO authenticated
  USING (
    created_by = (SELECT auth.uid())
    OR (
      status::text = 'pending_rmo_verification'
      AND EXISTS (
        SELECT 1
        FROM public.profiles me
        WHERE me.id = (SELECT auth.uid())
          AND me.role::text = 'rmo'
          AND me.is_active = true
          AND me.approval_status = 'approved'
          AND me.campus_id = documents.origin_campus_id
      )
    )
    OR public.can_access_document(id, (SELECT auth.uid()))
  );

-- -----------------------------------------------------------------------------
-- 4. public.documents — Clean UPDATE Policy (creator attachment upload + custody)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "documents_authorized_update" ON public.documents;
CREATE POLICY "documents_authorized_update"
  ON public.documents FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND me.role::text IN ('faculty', 'staff', 'dept_head', 'rmo')
    )
    AND (
      created_by = (SELECT auth.uid())
      OR public.can_access_document(id, (SELECT auth.uid()))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND me.role::text IN ('faculty', 'staff', 'dept_head', 'rmo')
    )
  );

-- -----------------------------------------------------------------------------
-- 5. public.document_routes — Clean INSERT & SELECT Policies
-- -----------------------------------------------------------------------------
CREATE POLICY "document_routes_authorized_insert"
  ON public.document_routes FOR INSERT
  TO authenticated
  WITH CHECK (
    acted_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND me.role::text IN ('faculty', 'staff', 'dept_head', 'rmo')
        AND (
          public.can_access_document(document_id, (SELECT auth.uid()))
          OR EXISTS (
            SELECT 1
            FROM public.documents d
            WHERE d.id = document_routes.document_id
              AND (
                d.created_by = (SELECT auth.uid())
                OR d.current_holder_id = (SELECT auth.uid())
                OR d.origin_campus_id = me.campus_id
                OR d.current_campus_id = me.campus_id
              )
          )
        )
    )
  );

DROP POLICY IF EXISTS "document_routes_authorized_read" ON public.document_routes;
CREATE POLICY "document_routes_authorized_read"
  ON public.document_routes FOR SELECT
  TO authenticated
  USING (
    acted_by = (SELECT auth.uid())
    OR public.can_access_document(document_id, (SELECT auth.uid()))
  );

-- -----------------------------------------------------------------------------
-- 6. public.audit_logs — Allow active operational roles to log intake events
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "audit_logs_authenticated_insert" ON public.audit_logs;
CREATE POLICY "audit_logs_authenticated_insert"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    actor_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
    )
  );

-- -----------------------------------------------------------------------------
-- 7. public.notifications — Allow authenticated senders & SECURITY DEFINER
--    triggers to dispatch notifications cleanly
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "notifications_staff_insert" ON public.notifications;
CREATE POLICY "notifications_staff_insert"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND me.role::text IN (
          'superadmin',
          'campus_admin',
          'management',
          'rmo',
          'dept_head',
          'faculty',
          'staff'
        )
    )
  );
