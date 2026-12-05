-- =============================================================================
-- SmartCampus CHMSU — Portal Records, Reports & University-Wide Announcements RLS
-- =============================================================================
-- Idempotent migration. Safe to re-run in the Supabase SQL Editor.
--
-- What this migration ensures:
--   1. `campus_admin` can SELECT `public.documents`, `public.document_routes`,
--      and `public.audit_logs` belonging to their assigned campus (`campus_id`)
--      for `Records -> Document Records` and `Reports -> Document Logs`.
--   2. `superadmin` can SELECT all `public.documents`, `public.document_routes`,
--      and `public.audit_logs` across all 4 CHMSU campuses.
--   3. All active authenticated roles (`student`, `staff`, `faculty`, `rmo`,
--      `campus_admin`, `superadmin`) and anonymous Kiosk viewers (`anon`) can
--      SELECT active University-Wide announcements (`campus_id IS NULL`)
--      alongside campus announcements.
-- =============================================================================

-- 1. public.documents — Ensure campus_admin (own campus) & superadmin (all) SELECT
DROP POLICY IF EXISTS "documents_admin_records_read" ON public.documents;
CREATE POLICY "documents_admin_records_read"
  ON public.documents FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND (
          me.role::text = 'superadmin'
          OR (
            me.role::text = 'campus_admin'
            AND me.campus_id IS NOT NULL
            AND (
              documents.campus_id = me.campus_id
              OR documents.origin_campus_id = me.campus_id
              OR documents.current_campus_id = me.campus_id
            )
          )
        )
    )
  );

-- 2. public.document_routes — Ensure campus_admin (own campus) & superadmin (all) SELECT
DROP POLICY IF EXISTS "document_routes_admin_records_read" ON public.document_routes;
CREATE POLICY "document_routes_admin_records_read"
  ON public.document_routes FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND (
          me.role::text = 'superadmin'
          OR (
            me.role::text = 'campus_admin'
            AND me.campus_id IS NOT NULL
            AND (
              document_routes.campus_id = me.campus_id
              OR EXISTS (
                SELECT 1
                FROM public.documents d
                WHERE d.id = document_routes.document_id
                  AND (
                    d.campus_id = me.campus_id
                    OR d.origin_campus_id = me.campus_id
                    OR d.current_campus_id = me.campus_id
                  )
              )
            )
          )
        )
    )
  );

-- 3. public.audit_logs — Ensure campus_admin (own campus, including document logs)
--    & superadmin (all 4 campuses) can SELECT cleanly
DROP POLICY IF EXISTS "audit_logs_admin_reports_read" ON public.audit_logs;
CREATE POLICY "audit_logs_admin_reports_read"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND (
          me.role::text = 'superadmin'
          OR (
            me.role::text = 'campus_admin'
            AND me.campus_id IS NOT NULL
            AND audit_logs.campus_id = me.campus_id
            AND COALESCE(audit_logs.actor_role::text, '') <> 'superadmin'
          )
        )
    )
  );

-- 4. public.announcements — Ensure all active authenticated roles & anon Kiosk
--    can SELECT active University-Wide (`campus_id IS NULL`) + campus notices
DROP POLICY IF EXISTS "announcements_university_and_campus_read" ON public.announcements;
CREATE POLICY "announcements_university_and_campus_read"
  ON public.announcements FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND (
          me.role::text = 'superadmin'
          OR (me.role::text = 'rmo' AND me.rmo_scope = 'central_rmo')
          OR announcements.author_id = me.id
          OR (
            announcements.is_active = true
            AND (
              announcements.campus_id IS NULL
              OR announcements.campus_id = me.campus_id
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "announcements_anon_public_read" ON public.announcements;
CREATE POLICY "announcements_anon_public_read"
  ON public.announcements FOR SELECT
  TO anon
  USING (
    is_active = true
    AND is_public = true
    AND published_at <= now()
    AND (expires_at IS NULL OR expires_at > now())
  );
