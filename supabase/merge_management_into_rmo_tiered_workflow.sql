-- =============================================================================
-- SmartCampus CHMSU — Merge Management into Tiered RMO Workflow
-- =============================================================================
-- Idempotent migration. Safe to re-run in the Supabase SQL Editor.
--
-- What this migration does:
--   1. Ensures every operational user (`profiles.campus_id`) and every document
--      (`documents.campus_id`, `origin_campus_id`, `destination_campus_id`,
--      `is_cross_campus`) is tagged with its owning campus.
--   2. Merges `role = 'management'` into `role = 'rmo'` and introduces
--      `profiles.rmo_scope` (`'central_rmo'` for Talisay Main, `'campus_rmo'`
--      for Alijis, Binalbagan, and Fortune Towne), maintained automatically via
--      a BEFORE INSERT OR UPDATE trigger.
--   3. Routes cross-campus `pending_rmo_verification` submissions automatically
--      to Central RMO (Talisay Main) and same-campus submissions to the campus's
--      own RMO, with targeted notifications (zero premature recipient alerts).
--   4. Updates `verify_and_dispatch_document(...)`, `return_intake_document(...)`,
--      and `resubmit_intake_document(...)` with tiered Central RMO vs Campus RMO
--      authorization.
--   5. Updates `enforce_single_receive_custody_flow()` so the original sender
--      (`created_by = auth.uid()`) can click `Completed` after receiving the
--      signed document back (single-receive custody enforced), while non-originator
--      receiving offices may only Receive -> Forward or Return.
--   6. Updates `can_access_document(...)`, RLS policies on `documents`,
--      `document_routes`, `audit_logs`, and `run_sla_delay_check()` for tiered
--      Central RMO (all 4 campuses) vs Campus RMO (own campus only) scope.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tag every operational user & document with campus_id + is_cross_campus
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS rmo_scope text;

DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'profiles'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%rmo_scope%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;
END;
$$;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_rmo_scope_check
  CHECK (rmo_scope IS NULL OR rmo_scope IN ('central_rmo', 'campus_rmo'));

-- Backfill any null campus_id on non-superadmin profiles to Talisay (Main)
UPDATE public.profiles
SET campus_id = (
  SELECT id
  FROM public.campuses
  WHERE is_main = true OR slug = 'talisay'
  ORDER BY is_main DESC, name ASC
  LIMIT 1
)
WHERE campus_id IS NULL
  AND role::text <> 'superadmin';

-- Merge existing `management` accounts into `rmo`
UPDATE public.profiles
SET
  role = 'rmo'::public.user_role,
  requested_role = CASE
    WHEN requested_role::text = 'management' THEN 'rmo'::public.user_role
    ELSE requested_role
  END,
  updated_at = now()
WHERE role::text = 'management'
   OR requested_role::text = 'management';

-- BEFORE INSERT OR UPDATE trigger to keep profiles.rmo_scope automatically synced
CREATE OR REPLACE FUNCTION public.sync_profile_rmo_scope()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_main boolean := false;
BEGIN
  IF NEW.role::text = 'rmo' THEN
    IF NEW.campus_id IS NOT NULL THEN
      SELECT COALESCE(c.is_main, false) OR c.slug = 'talisay'
      INTO v_is_main
      FROM public.campuses c
      WHERE c.id = NEW.campus_id
      LIMIT 1;
    END IF;

    NEW.rmo_scope := CASE
      WHEN v_is_main THEN 'central_rmo'
      ELSE 'campus_rmo'
    END;
  ELSE
    NEW.rmo_scope := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_profile_rmo_scope ON public.profiles;
CREATE TRIGGER trg_sync_profile_rmo_scope
  BEFORE INSERT OR UPDATE OF role, campus_id, rmo_scope ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_profile_rmo_scope();

-- Backfill rmo_scope for all existing rows
UPDATE public.profiles p
SET rmo_scope = CASE
  WHEN p.role::text <> 'rmo' THEN NULL
  WHEN EXISTS (
    SELECT 1
    FROM public.campuses c
    WHERE c.id = p.campus_id
      AND (c.is_main = true OR c.slug = 'talisay')
  ) THEN 'central_rmo'
  ELSE 'campus_rmo'
END;

CREATE INDEX IF NOT EXISTS idx_profiles_rmo_scope
  ON public.profiles (rmo_scope, campus_id)
  WHERE role = 'rmo';

-- Ensure documents has campus_id, destination_campus_id, destination_office,
-- requested_recipient_id, and is_cross_campus
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS campus_id uuid REFERENCES public.campuses(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS destination_campus_id uuid REFERENCES public.campuses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS destination_office text,
  ADD COLUMN IF NOT EXISTS requested_recipient_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_cross_campus boolean NOT NULL DEFAULT false;

-- Backfill documents.campus_id, destination_campus_id, and is_cross_campus
UPDATE public.documents
SET
  campus_id = COALESCE(campus_id, origin_campus_id),
  destination_campus_id = COALESCE(destination_campus_id, current_campus_id, origin_campus_id),
  is_cross_campus = (
    origin_campus_id IS DISTINCT FROM COALESCE(destination_campus_id, current_campus_id, origin_campus_id)
  )
WHERE campus_id IS NULL
   OR destination_campus_id IS NULL
   OR is_cross_campus IS DISTINCT FROM (
     origin_campus_id IS DISTINCT FROM COALESCE(destination_campus_id, current_campus_id, origin_campus_id)
   );

ALTER TABLE public.documents
  ALTER COLUMN campus_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_campus_scope_status
  ON public.documents (campus_id, is_cross_campus, status);

-- -----------------------------------------------------------------------------
-- 2. BEFORE INSERT OR UPDATE trigger: keep campus_id / is_cross_campus synced
--    and route cross-campus pending_rmo_verification to Central RMO (Talisay)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_pending_rmo_document()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_talisay_id uuid;
BEGIN
  -- Keep campus_id & origin_campus_id always synced
  NEW.origin_campus_id := COALESCE(NEW.origin_campus_id, NEW.campus_id);
  NEW.campus_id := COALESCE(NEW.campus_id, NEW.origin_campus_id);
  NEW.destination_campus_id := COALESCE(NEW.destination_campus_id, NEW.current_campus_id, NEW.origin_campus_id);
  NEW.is_cross_campus := (NEW.origin_campus_id IS DISTINCT FROM NEW.destination_campus_id);

  IF TG_OP = 'INSERT' AND NEW.status::text = 'pending_rmo_verification' THEN
    NEW.destination_office := COALESCE(
      NULLIF(btrim(COALESCE(NEW.destination_office, '')), ''),
      NULLIF(btrim(COALESCE(NEW.current_office, '')), ''),
      'Records Management Office'
    );
    NEW.requested_recipient_id := COALESCE(NEW.requested_recipient_id, NEW.current_holder_id);

    IF NEW.is_cross_campus THEN
      SELECT id INTO v_talisay_id
      FROM public.campuses
      WHERE is_main = true OR slug = 'talisay'
      ORDER BY is_main DESC, name ASC
      LIMIT 1;

      NEW.current_campus_id := COALESCE(v_talisay_id, NEW.origin_campus_id);
    ELSE
      NEW.current_campus_id := NEW.origin_campus_id;
    END IF;

    NEW.current_office := 'Records Management Office';
    NEW.current_holder_id := NULL;
    NEW.due_at := NULL;
    NEW.is_delayed := false;
    NEW.delayed_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalize_pending_rmo_document ON public.documents;
CREATE TRIGGER trg_normalize_pending_rmo_document
  BEFORE INSERT OR UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_pending_rmo_document();

-- Re-route any existing pending cross-campus rows cleanly to Talisay Main RMO
UPDATE public.documents
SET
  current_campus_id = COALESCE(
    (SELECT id FROM public.campuses WHERE is_main = true OR slug = 'talisay' ORDER BY is_main DESC LIMIT 1),
    origin_campus_id
  ),
  current_office = 'Records Management Office',
  current_holder_id = NULL
WHERE status::text = 'pending_rmo_verification'
  AND is_cross_campus = true;

-- -----------------------------------------------------------------------------
-- 3. Notification trigger: route cross-campus intake alerts to Central RMO
--    and same-campus intake alerts to that campus's RMO
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_on_document_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_notif_title text;
  v_notif_msg text;
  v_sender_office text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status::text = 'pending_rmo_verification' THEN
      v_sender_office := COALESCE(NULLIF(btrim(COALESCE(NEW.sender_office, '')), ''), 'Campus Office');

      IF NEW.is_cross_campus THEN
        INSERT INTO public.notifications (
          user_id, campus_id, document_id, type, title, message, is_read
        )
        SELECT
          p.id,
          p.campus_id,
          NEW.id,
          'document_assigned',
          'Pending Cross-Campus RMO Verification: ' || NEW.tracking_code,
          NEW.sender_name || ' (' || v_sender_office || ') submitted cross-campus document "' || NEW.title || '" for Central RMO verification and dispatch.',
          false
        FROM public.profiles p
        WHERE p.role::text = 'rmo'
          AND p.rmo_scope = 'central_rmo'
          AND p.is_active = true
          AND p.approval_status = 'approved'
          AND p.id <> NEW.created_by
          AND NOT EXISTS (
            SELECT 1
            FROM public.notifications n
            WHERE n.user_id = p.id
              AND n.document_id = NEW.id
              AND n.title = 'Pending Cross-Campus RMO Verification: ' || NEW.tracking_code
              AND n.created_at > now() - interval '10 seconds'
          );
      ELSE
        INSERT INTO public.notifications (
          user_id, campus_id, document_id, type, title, message, is_read
        )
        SELECT
          p.id,
          NEW.origin_campus_id,
          NEW.id,
          'document_assigned',
          'Pending RMO Verification: ' || NEW.tracking_code,
          NEW.sender_name || ' (' || v_sender_office || ') submitted "' || NEW.title || '" for RMO verification and dispatch.',
          false
        FROM public.profiles p
        WHERE p.role::text = 'rmo'
          AND p.campus_id = NEW.origin_campus_id
          AND p.is_active = true
          AND p.approval_status = 'approved'
          AND p.id <> NEW.created_by
          AND NOT EXISTS (
            SELECT 1
            FROM public.notifications n
            WHERE n.user_id = p.id
              AND n.document_id = NEW.id
              AND n.title = 'Pending RMO Verification: ' || NEW.tracking_code
              AND n.created_at > now() - interval '10 seconds'
          );
      END IF;

      RETURN NEW;
    END IF;

    -- Direct RMO dispatch: notify assigned recipient
    IF NEW.status::text <> 'returned_by_rmo'
       AND NEW.current_holder_id IS NOT NULL
       AND NEW.current_holder_id <> NEW.created_by
       AND NOT EXISTS (
         SELECT 1
         FROM public.notifications n
         WHERE n.user_id = NEW.current_holder_id
           AND n.document_id = NEW.id
           AND n.type = 'document_assigned'
           AND n.created_at > now() - interval '10 seconds'
       ) THEN
      INSERT INTO public.notifications (
        user_id, campus_id, document_id, type, title, message, is_read
      ) VALUES (
        NEW.current_holder_id,
        NEW.current_campus_id,
        NEW.id,
        'document_assigned',
        'New Document Assigned: ' || NEW.tracking_code,
        '"' || NEW.title || '" has been routed to ' || NEW.current_office || '.',
        false
      );
    END IF;

    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Author resubmitted a returned intake document -> notify appropriate RMO tier
    IF OLD.status::text = 'returned_by_rmo'
       AND NEW.status::text = 'pending_rmo_verification' THEN
      v_sender_office := COALESCE(NULLIF(btrim(COALESCE(NEW.sender_office, '')), ''), 'Campus Office');

      IF NEW.is_cross_campus THEN
        INSERT INTO public.notifications (
          user_id, campus_id, document_id, type, title, message, is_read
        )
        SELECT
          p.id,
          p.campus_id,
          NEW.id,
          'document_assigned',
          'Pending Cross-Campus RMO Verification: ' || NEW.tracking_code,
          NEW.sender_name || ' (' || v_sender_office || ') resubmitted cross-campus document "' || NEW.title || '" for Central RMO verification.',
          false
        FROM public.profiles p
        WHERE p.role::text = 'rmo'
          AND p.rmo_scope = 'central_rmo'
          AND p.is_active = true
          AND p.approval_status = 'approved'
          AND p.id <> NEW.created_by;
      ELSE
        INSERT INTO public.notifications (
          user_id, campus_id, document_id, type, title, message, is_read
        )
        SELECT
          p.id,
          NEW.origin_campus_id,
          NEW.id,
          'document_assigned',
          'Pending RMO Verification: ' || NEW.tracking_code,
          NEW.sender_name || ' (' || v_sender_office || ') resubmitted "' || NEW.title || '" for RMO verification and dispatch.',
          false
        FROM public.profiles p
        WHERE p.role::text = 'rmo'
          AND p.campus_id = NEW.origin_campus_id
          AND p.is_active = true
          AND p.approval_status = 'approved'
          AND p.id <> NEW.created_by;
      END IF;

      RETURN NEW;
    END IF;

    -- Never send custody/forward notifications while document is unverified
    IF NEW.status::text IN ('pending_rmo_verification', 'returned_by_rmo') THEN
      RETURN NEW;
    END IF;

    -- Verification & dispatch transition is notified directly by verify_and_dispatch_document()
    IF OLD.status::text = 'pending_rmo_verification'
       AND NEW.status::text IN ('registered', 'in_transit') THEN
      RETURN NEW;
    END IF;

    -- Forwarded / reassigned to a new holder
    IF NEW.current_holder_id IS DISTINCT FROM OLD.current_holder_id
       AND NEW.current_holder_id IS NOT NULL
       AND NEW.current_holder_id IS DISTINCT FROM v_actor_id
       AND NOT EXISTS (
         SELECT 1
         FROM public.notifications n
         WHERE n.user_id = NEW.current_holder_id
           AND n.document_id = NEW.id
           AND n.type = 'document_forwarded'
           AND n.created_at > now() - interval '10 seconds'
       ) THEN
      INSERT INTO public.notifications (
        user_id, campus_id, document_id, type, title, message, is_read
      ) VALUES (
        NEW.current_holder_id,
        NEW.current_campus_id,
        NEW.id,
        'document_forwarded',
        'Document Forwarded: ' || NEW.tracking_code,
        '"' || NEW.title || '" was forwarded to ' || NEW.current_office || '.',
        false
      );
    END IF;

    -- Status changed to received / action_required / completed -> notify original sender
    IF NEW.status IS DISTINCT FROM OLD.status
       AND NEW.status::text IN ('received', 'action_required', 'completed', 'processed')
       AND NEW.created_by IS DISTINCT FROM v_actor_id
       AND NOT EXISTS (
         SELECT 1
         FROM public.notifications n
         WHERE n.user_id = NEW.created_by
           AND n.document_id = NEW.id
           AND n.type = 'document_forwarded'
           AND n.created_at > now() - interval '10 seconds'
       ) THEN
      v_notif_title := CASE NEW.status::text
        WHEN 'received' THEN 'Document Received: ' || NEW.tracking_code
        WHEN 'action_required' THEN 'Action Required: ' || NEW.tracking_code
        ELSE 'Document Completed: ' || NEW.tracking_code
      END;
      v_notif_msg := CASE NEW.status::text
        WHEN 'received' THEN '"' || NEW.title || '" was received at ' || NEW.current_office || '.'
        WHEN 'action_required' THEN '"' || NEW.title || '" was returned for action from ' || NEW.current_office || '.'
        ELSE '"' || NEW.title || '" has been marked as Completed and permanently locked in records.'
      END;

      INSERT INTO public.notifications (
        user_id, campus_id, document_id, type, title, message, is_read
      ) VALUES (
        NEW.created_by,
        NEW.origin_campus_id,
        NEW.id,
        'document_forwarded',
        v_notif_title,
        v_notif_msg,
        false
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_document_event ON public.documents;
CREATE TRIGGER trg_notify_on_document_event
  AFTER INSERT OR UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_document_event();

-- -----------------------------------------------------------------------------
-- 4. Tiered RMO RPCs: verify_and_dispatch_document, return_intake_document,
--    and resubmit_intake_document
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_and_dispatch_document(
  p_document_id uuid,
  p_sla_days integer,
  p_destination_campus_id uuid DEFAULT NULL,
  p_destination_office text DEFAULT NULL,
  p_recipient_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_actor record;
  v_doc record;
  v_updated public.documents;
  v_sla_days integer := COALESCE(p_sla_days, 2);
  v_sla_hours integer;
  v_due_at timestamptz;
  v_dest_campus_id uuid;
  v_dest_office text;
  v_dest_holder_id uuid;
  v_is_inter_campus boolean;
  v_next_status public.document_status;
  v_origin_campus_name text;
  v_dest_campus_name text;
  v_rmo_office text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT id, full_name, role, rmo_scope, campus_id, office_location, department
  INTO v_actor
  FROM public.profiles
  WHERE id = v_uid
    AND is_active = true
    AND approval_status = 'approved'
  LIMIT 1;

  IF NOT FOUND OR v_actor.role::text <> 'rmo' THEN
    RAISE EXCEPTION 'Only active Records Management Office (RMO) personnel may verify and dispatch intake submissions.'
      USING ERRCODE = '42501';
  END IF;

  IF v_sla_days < 1 OR v_sla_days > 90 THEN
    RAISE EXCEPTION 'SLA Target must be between 1 and 90 days.' USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_doc
  FROM public.documents
  WHERE id = p_document_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Tiered RMO authorization:
  --   * central_rmo (Talisay Main): all 4 campuses & all cross-campus documents
  --   * campus_rmo (satellite campuses): own campus same-campus documents ONLY
  IF v_actor.rmo_scope <> 'central_rmo' THEN
    IF v_doc.campus_id IS DISTINCT FROM v_actor.campus_id OR v_doc.is_cross_campus = true THEN
      RAISE EXCEPTION 'Campus RMO may only verify same-campus submissions from their assigned campus. Cross-campus transactions are verified by Central RMO (Talisay Main).'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_doc.status::text <> 'pending_rmo_verification' THEN
    RAISE EXCEPTION 'Only documents pending RMO verification can be verified and dispatched.'
      USING ERRCODE = '22023';
  END IF;

  v_dest_campus_id := COALESCE(p_destination_campus_id, v_doc.destination_campus_id, v_doc.current_campus_id);
  v_dest_office := COALESCE(
    NULLIF(btrim(COALESCE(p_destination_office, '')), ''),
    NULLIF(btrim(COALESCE(v_doc.destination_office, '')), ''),
    v_doc.current_office
  );
  v_dest_holder_id := COALESCE(p_recipient_id, v_doc.requested_recipient_id, v_doc.current_holder_id);

  IF v_dest_holder_id IS NOT NULL AND v_dest_holder_id = v_doc.created_by THEN
    RAISE EXCEPTION 'The original submitter cannot be assigned as the initial recipient.'
      USING ERRCODE = '22023';
  END IF;

  v_sla_hours := v_sla_days * 24;
  v_due_at := now() + make_interval(days => v_sla_days);
  v_is_inter_campus := (v_dest_campus_id IS DISTINCT FROM v_doc.origin_campus_id);
  v_next_status := CASE
    WHEN v_is_inter_campus THEN 'in_transit'::public.document_status
    ELSE 'registered'::public.document_status
  END;

  UPDATE public.documents
  SET
    current_campus_id = v_dest_campus_id,
    current_office = v_dest_office,
    current_holder_id = v_dest_holder_id,
    destination_campus_id = v_dest_campus_id,
    destination_office = v_dest_office,
    requested_recipient_id = v_dest_holder_id,
    is_cross_campus = v_is_inter_campus,
    sla_hours = v_sla_hours,
    due_at = v_due_at,
    is_delayed = false,
    delayed_at = NULL,
    rmo_remarks = NULL,
    status = v_next_status,
    updated_at = now()
  WHERE id = v_doc.id
  RETURNING * INTO v_updated;

  SELECT name INTO v_origin_campus_name FROM public.campuses WHERE id = v_doc.origin_campus_id;
  SELECT name INTO v_dest_campus_name FROM public.campuses WHERE id = v_dest_campus_id;
  v_rmo_office := COALESCE(NULLIF(btrim(v_actor.office_location), ''), 'Records Management Office');

  INSERT INTO public.document_routes (
    document_id, campus_id, from_office, to_office,
    from_user_id, to_user_id, acted_by, action, remarks, scanned_via_qr
  )
  VALUES (
    v_updated.id,
    v_actor.campus_id,
    v_rmo_office,
    v_dest_office,
    v_doc.created_by,
    v_dest_holder_id,
    v_uid,
    'registered'::public.route_action,
    format(
      'Verified & dispatched by %s (%s) with %s-day SLA target for %s (CHMSU %s).',
      CASE WHEN v_actor.rmo_scope = 'central_rmo' THEN 'Central RMO' ELSE 'Campus RMO' END,
      v_actor.full_name,
      v_sla_days,
      v_dest_office,
      COALESCE(v_dest_campus_name, 'CHMSU')
    ),
    false
  );

  INSERT INTO public.audit_logs (
    campus_id, actor_id, actor_role, action, entity_type, entity_id, metadata
  )
  VALUES (
    v_doc.origin_campus_id,
    v_uid,
    v_actor.role,
    'document.rmo_verified_dispatched',
    'document',
    v_updated.id,
    jsonb_build_object(
      'tracking_code', v_updated.tracking_code,
      'title', v_updated.title,
      'rmo_scope', v_actor.rmo_scope,
      'is_cross_campus', v_is_inter_campus,
      'sla_days', v_sla_days,
      'due_at', v_due_at,
      'destination_campus_id', v_dest_campus_id,
      'destination_office', v_dest_office
    )
  );

  IF v_doc.created_by IS NOT NULL AND v_doc.created_by <> v_uid THEN
    INSERT INTO public.notifications (
      user_id, campus_id, document_id, type, title, message, is_read
    )
    VALUES (
      v_doc.created_by,
      v_doc.origin_campus_id,
      v_updated.id,
      'document_forwarded',
      format('Document Verified & Dispatched: %s', v_updated.tracking_code),
      format(
        '"%s" has been verified by %s (%s) with a %s-day SLA and dispatched to %s (CHMSU %s).',
        v_updated.title,
        CASE WHEN v_actor.rmo_scope = 'central_rmo' THEN 'Central RMO' ELSE 'Campus RMO' END,
        v_actor.full_name,
        v_sla_days,
        v_dest_office,
        COALESCE(v_dest_campus_name, 'CHMSU')
      ),
      false
    );
  END IF;

  IF v_dest_holder_id IS NOT NULL AND v_dest_holder_id <> v_uid THEN
    INSERT INTO public.notifications (
      user_id, campus_id, document_id, type, title, message, is_read
    )
    VALUES (
      v_dest_holder_id,
      v_dest_campus_id,
      v_updated.id,
      'document_assigned',
      format('New Document Assigned: %s', v_updated.tracking_code),
      format(
        '"%s" (%s) was verified by CHMSU %s RMO and routed to %s.',
        v_updated.title,
        v_updated.document_type,
        COALESCE(v_origin_campus_name, 'CHMSU'),
        v_dest_office
      ),
      false
    );
  ELSIF v_dest_holder_id IS NULL THEN
    INSERT INTO public.notifications (
      user_id, campus_id, document_id, type, title, message, is_read
    )
    SELECT
      p.id,
      v_dest_campus_id,
      v_updated.id,
      'document_assigned',
      format('New Document Assigned: %s', v_updated.tracking_code),
      format(
        '"%s" (%s) was verified by CHMSU %s RMO and routed to %s.',
        v_updated.title,
        v_updated.document_type,
        COALESCE(v_origin_campus_name, 'CHMSU'),
        v_dest_office
      ),
      false
    FROM public.profiles p
    WHERE p.campus_id = v_dest_campus_id
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND p.role::text IN ('faculty', 'staff', 'rmo')
      AND p.id <> v_uid
      AND p.id <> v_doc.created_by
      AND (
        lower(btrim(COALESCE(p.office_location, ''))) = lower(btrim(v_dest_office))
        OR lower(btrim(COALESCE(p.department, ''))) = lower(btrim(v_dest_office))
      );
  END IF;

  RETURN jsonb_build_object('ok', true, 'document', to_jsonb(v_updated));
END;
$$;

CREATE OR REPLACE FUNCTION public.return_intake_document(
  p_document_id uuid,
  p_remarks text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_actor record;
  v_doc record;
  v_updated public.documents;
  v_clean_remarks text := btrim(COALESCE(p_remarks, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_remarks) < 3 THEN
    RAISE EXCEPTION 'Please provide remarks explaining why this submission is being returned.'
      USING ERRCODE = '22023';
  END IF;

  SELECT id, full_name, role, rmo_scope, campus_id
  INTO v_actor
  FROM public.profiles
  WHERE id = v_uid
    AND is_active = true
    AND approval_status = 'approved'
  LIMIT 1;

  IF NOT FOUND OR v_actor.role::text <> 'rmo' THEN
    RAISE EXCEPTION 'Only active Records Management Office (RMO) personnel may return intake submissions.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_doc
  FROM public.documents
  WHERE id = p_document_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_actor.rmo_scope <> 'central_rmo' THEN
    IF v_doc.campus_id IS DISTINCT FROM v_actor.campus_id OR v_doc.is_cross_campus = true THEN
      RAISE EXCEPTION 'Campus RMO may only return same-campus submissions from their assigned campus.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_doc.status::text <> 'pending_rmo_verification' THEN
    RAISE EXCEPTION 'Only documents pending RMO verification can be returned.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.documents
  SET
    status = 'returned_by_rmo'::public.document_status,
    rmo_remarks = v_clean_remarks,
    due_at = NULL,
    is_delayed = false,
    delayed_at = NULL,
    updated_at = now()
  WHERE id = v_doc.id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    campus_id, actor_id, actor_role, action, entity_type, entity_id, metadata
  )
  VALUES (
    v_doc.origin_campus_id,
    v_uid,
    v_actor.role,
    'document.rmo_returned_intake',
    'document',
    v_updated.id,
    jsonb_build_object(
      'tracking_code', v_updated.tracking_code,
      'title', v_updated.title,
      'rmo_scope', v_actor.rmo_scope,
      'remarks', v_clean_remarks
    )
  );

  IF v_doc.created_by IS NOT NULL AND v_doc.created_by <> v_uid THEN
    INSERT INTO public.notifications (
      user_id, campus_id, document_id, type, title, message, is_read
    )
    VALUES (
      v_doc.created_by,
      v_doc.origin_campus_id,
      v_updated.id,
      'document_forwarded',
      format('Returned by RMO: %s', v_updated.tracking_code),
      format(
        '"%s" was returned by %s (%s) for correction: %s',
        v_updated.title,
        CASE WHEN v_actor.rmo_scope = 'central_rmo' THEN 'Central RMO' ELSE 'Campus RMO' END,
        v_actor.full_name,
        v_clean_remarks
      ),
      false
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'document', to_jsonb(v_updated));
END;
$$;

CREATE OR REPLACE FUNCTION public.resubmit_intake_document(
  p_document_id uuid,
  p_title text,
  p_document_type text,
  p_priority public.document_priority,
  p_description text DEFAULT NULL,
  p_destination_campus_id uuid DEFAULT NULL,
  p_destination_office text DEFAULT NULL,
  p_recipient_id uuid DEFAULT NULL,
  p_file_path text DEFAULT NULL,
  p_file_name text DEFAULT NULL,
  p_file_mime_type text DEFAULT NULL,
  p_file_size_bytes bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_actor record;
  v_doc record;
  v_updated public.documents;
  v_clean_title text := btrim(COALESCE(p_title, ''));
  v_clean_type text := btrim(COALESCE(p_document_type, ''));
  v_clean_office text := btrim(COALESCE(p_destination_office, ''));
  v_dest_campus_id uuid;
  v_is_cross boolean;
  v_talisay_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_clean_title) < 3 THEN
    RAISE EXCEPTION 'Document title must be at least 3 characters.' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_clean_type) < 2 THEN
    RAISE EXCEPTION 'Document type is required.' USING ERRCODE = '22023';
  END IF;

  IF char_length(v_clean_office) < 2 THEN
    RAISE EXCEPTION 'Destination office is required.' USING ERRCODE = '22023';
  END IF;

  IF p_recipient_id IS NOT NULL AND p_recipient_id = v_uid THEN
    RAISE EXCEPTION 'You cannot assign yourself as the document recipient.' USING ERRCODE = '22023';
  END IF;

  SELECT id, full_name, role, campus_id
  INTO v_actor
  FROM public.profiles
  WHERE id = v_uid
    AND is_active = true
    AND approval_status = 'approved'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active account required.' USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_doc
  FROM public.documents
  WHERE id = p_document_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_doc.created_by IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Only the original submitter may resubmit a returned document.' USING ERRCODE = '42501';
  END IF;

  IF v_doc.status::text <> 'returned_by_rmo' THEN
    RAISE EXCEPTION 'Only documents returned by RMO may be edited and resubmitted.' USING ERRCODE = '22023';
  END IF;

  v_dest_campus_id := COALESCE(p_destination_campus_id, v_doc.destination_campus_id, v_doc.origin_campus_id);
  v_is_cross := (v_doc.origin_campus_id IS DISTINCT FROM v_dest_campus_id);

  IF v_is_cross THEN
    SELECT id INTO v_talisay_id
    FROM public.campuses
    WHERE is_main = true OR slug = 'talisay'
    ORDER BY is_main DESC, name ASC
    LIMIT 1;
  END IF;

  UPDATE public.documents
  SET
    title = v_clean_title,
    document_type = v_clean_type,
    priority = COALESCE(p_priority, v_doc.priority),
    description = NULLIF(btrim(COALESCE(p_description, '')), ''),
    current_campus_id = CASE WHEN v_is_cross THEN COALESCE(v_talisay_id, v_doc.origin_campus_id) ELSE v_doc.origin_campus_id END,
    current_office = 'Records Management Office',
    current_holder_id = NULL,
    destination_campus_id = v_dest_campus_id,
    destination_office = v_clean_office,
    requested_recipient_id = p_recipient_id,
    is_cross_campus = v_is_cross,
    file_path = COALESCE(p_file_path, v_doc.file_path),
    file_name = COALESCE(p_file_name, v_doc.file_name),
    file_mime_type = COALESCE(p_file_mime_type, v_doc.file_mime_type),
    file_size_bytes = COALESCE(p_file_size_bytes, v_doc.file_size_bytes),
    status = 'pending_rmo_verification'::public.document_status,
    rmo_remarks = NULL,
    due_at = NULL,
    is_delayed = false,
    delayed_at = NULL,
    updated_at = now()
  WHERE id = v_doc.id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    campus_id, actor_id, actor_role, action, entity_type, entity_id, metadata
  )
  VALUES (
    v_doc.origin_campus_id,
    v_uid,
    v_actor.role,
    'document.intake_resubmitted',
    'document',
    v_updated.id,
    jsonb_build_object(
      'tracking_code', v_updated.tracking_code,
      'title', v_updated.title,
      'is_cross_campus', v_is_cross,
      'destination_campus_id', v_updated.destination_campus_id,
      'destination_office', v_updated.destination_office
    )
  );

  RETURN jsonb_build_object('ok', true, 'document', to_jsonb(v_updated));
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. Simple Closing Flow: Original Sender OR authorized RMO can click Completed
--    (Single-Receive Custody remains strictly enforced; non-originator offices
--    can ONLY Receive -> Forward or Return)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_single_receive_custody_flow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_actor record;
  v_doc record;
  v_last_action text;
  v_last_actor uuid;
  v_action text := NEW.action::text;
  v_is_received boolean := false;
BEGIN
  IF v_action NOT IN ('received', 'forwarded', 'returned', 'completed') THEN
    RETURN NEW;
  END IF;

  SELECT
    d.id,
    d.tracking_code,
    d.title,
    d.campus_id,
    d.origin_campus_id,
    d.is_cross_campus,
    d.created_by,
    d.status::text AS status_text
  INTO v_doc
  FROM public.documents d
  WHERE d.id = NEW.document_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_doc.status_text IN ('pending_rmo_verification', 'returned_by_rmo') THEN
    RAISE EXCEPTION 'This document is awaiting RMO verification and cannot be received or routed yet.'
      USING ERRCODE = '42501';
  END IF;

  IF v_doc.status_text IN ('completed', 'processed', 'archived') THEN
    RAISE EXCEPTION 'Completed documents are permanently locked in records and cannot be edited, re-routed, or deleted.'
      USING ERRCODE = '42501';
  END IF;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to record document custody actions.'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.id, p.full_name, p.role::text AS role_text, p.rmo_scope, p.campus_id
  INTO v_actor
  FROM public.profiles p
  WHERE p.id = v_uid
    AND p.is_active = true
    AND p.approval_status = 'approved'
  LIMIT 1;

  IF NOT FOUND OR v_actor.role_text NOT IN ('faculty', 'staff', 'rmo') THEN
    RAISE EXCEPTION 'Only active Faculty, Staff, or RMO custodians may perform document custody actions.'
      USING ERRCODE = '42501';
  END IF;

  -- Completion rule:
  --   * Original sender (`created_by = auth.uid()`) can close once they receive it back.
  --   * RMO (`central_rmo` for any/cross-campus; `campus_rmo` for own campus) can close
  --     documents they handle directly.
  --   * Non-originator receiving offices (`faculty` / `staff`) CANNOT prematurely close.
  IF v_action = 'completed' THEN
    IF v_doc.created_by IS DISTINCT FROM v_uid THEN
      IF v_actor.role_text <> 'rmo' THEN
        RAISE EXCEPTION 'Only the original document sender (after receiving the signed document back) or authorized RMO personnel may mark this document as Completed.'
          USING ERRCODE = '42501';
      END IF;
      IF v_actor.rmo_scope <> 'central_rmo' AND v_doc.campus_id IS DISTINCT FROM v_actor.campus_id THEN
        RAISE EXCEPTION 'Campus RMO may only complete documents belonging to their assigned campus.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  SELECT r.action::text, r.acted_by
  INTO v_last_action, v_last_actor
  FROM public.document_routes r
  WHERE r.document_id = NEW.document_id
    AND r.action::text NOT IN ('delay_flagged')
  ORDER BY r.created_at DESC, r.id DESC
  LIMIT 1;

  v_is_received := (
    v_doc.status_text IN ('received', 'in_review')
    OR v_last_action = 'received'
  );

  IF v_action = 'received' THEN
    IF v_is_received THEN
      RAISE EXCEPTION 'This document has already been received. You may only Forward, Return, or mark it as Completed.'
        USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;

  IF v_action IN ('forwarded', 'returned', 'completed') THEN
    IF NOT v_is_received OR v_doc.status_text IN ('registered', 'in_transit', 'action_required') THEN
      RAISE EXCEPTION 'You must receive this document first before forwarding, returning, or marking it as completed.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Notify RMO / last handler when the original sender closes the document
  IF v_action = 'completed' AND v_doc.created_by = v_uid THEN
    INSERT INTO public.audit_logs (
      campus_id, actor_id, actor_role, action, entity_type, entity_id, metadata
    )
    VALUES (
      v_doc.origin_campus_id,
      v_uid,
      v_actor.role_text::public.user_role,
      'document.completed_by_sender',
      'document',
      v_doc.id,
      jsonb_build_object(
        'tracking_code', v_doc.tracking_code,
        'title', v_doc.title,
        'completed_by', v_actor.full_name
      )
    );

    -- Notify campus RMO (or Central RMO if cross-campus)
    INSERT INTO public.notifications (
      user_id, campus_id, document_id, type, title, message, is_read
    )
    SELECT
      p.id,
      p.campus_id,
      v_doc.id,
      'document_forwarded',
      format('Document Completed by Sender: %s', v_doc.tracking_code),
      format(
        '"%s" has been received back and marked Completed by %s.',
        v_doc.title,
        v_actor.full_name
      ),
      false
    FROM public.profiles p
    WHERE p.role::text = 'rmo'
      AND p.is_active = true
      AND p.approval_status = 'approved'
      AND p.id <> v_uid
      AND (
        (v_doc.is_cross_campus = true AND p.rmo_scope = 'central_rmo')
        OR (v_doc.is_cross_campus = false AND p.campus_id = v_doc.origin_campus_id)
      );
  ELSIF v_action = 'completed' AND v_doc.created_by IS NOT NULL AND v_doc.created_by <> v_uid THEN
    -- RMO closed the document -> notify original sender
    INSERT INTO public.notifications (
      user_id, campus_id, document_id, type, title, message, is_read
    )
    VALUES (
      v_doc.created_by,
      v_doc.origin_campus_id,
      v_doc.id,
      'document_forwarded',
      format('Document Completed & Ready for Pickup: %s', v_doc.tracking_code),
      format(
        '"%s" has been finalized by RMO (%s) and is ready for pickup.',
        v_doc.title,
        v_actor.full_name
      ),
      false
    );
  END IF;

  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. Update can_access_document(...) & RLS Policies for Tiered RMO Scope
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_access_document(
  p_document_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user record;
  v_doc  record;
BEGIN
  IF p_document_id IS NULL OR p_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT
    role,
    rmo_scope,
    campus_id,
    office_location,
    department,
    is_active,
    approval_status
  INTO v_user
  FROM public.profiles
  WHERE id = p_user_id
  LIMIT 1;

  IF NOT FOUND
     OR v_user.is_active IS DISTINCT FROM true
     OR v_user.approval_status IS DISTINCT FROM 'approved' THEN
    RETURN false;
  END IF;

  IF v_user.role::text = 'student' THEN
    RETURN false;
  END IF;

  SELECT
    id,
    status,
    campus_id,
    origin_campus_id,
    current_campus_id,
    destination_campus_id,
    is_cross_campus,
    current_office,
    current_holder_id,
    created_by
  INTO v_doc
  FROM public.documents
  WHERE id = p_document_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Rule 1: Superadmin & Central RMO (Talisay Main) — Full 4-Campus Access
  IF v_user.role::text = 'superadmin' THEN
    RETURN true;
  END IF;

  IF v_user.role::text = 'rmo' AND v_user.rmo_scope = 'central_rmo' THEN
    IF v_doc.status::text = 'returned_by_rmo' AND v_doc.created_by <> p_user_id THEN
      RETURN false;
    END IF;
    RETURN true;
  END IF;

  -- Rule 1B: Pre-Verification / Returned Isolation Gate
  IF v_doc.status::text IN ('pending_rmo_verification', 'returned_by_rmo') THEN
    IF v_doc.created_by = p_user_id THEN
      RETURN true;
    END IF;

    -- Campus RMO sees ONLY same-campus pending_rmo_verification docs of their campus
    IF v_user.role::text = 'rmo'
       AND v_user.rmo_scope = 'campus_rmo'
       AND v_doc.status::text = 'pending_rmo_verification'
       AND v_doc.is_cross_campus = false
       AND v_user.campus_id IS NOT NULL
       AND v_doc.campus_id = v_user.campus_id THEN
      RETURN true;
    END IF;

    RETURN false;
  END IF;

  -- Rule 2: Campus RMO (Alijis, Fortune Towne, Binalbagan) — Own Campus Dispatched Oversight
  IF v_user.role::text = 'rmo' AND v_user.rmo_scope = 'campus_rmo' THEN
    IF v_user.campus_id IS NOT NULL AND v_doc.campus_id = v_user.campus_id THEN
      RETURN true;
    END IF;
    IF v_doc.created_by = p_user_id OR v_doc.current_holder_id = p_user_id THEN
      RETURN true;
    END IF;
    RETURN false;
  END IF;

  -- Rule 3: Campus Admin — Campus-Travel Read
  IF v_user.role::text = 'campus_admin' THEN
    IF v_user.campus_id IS NULL THEN
      RETURN false;
    END IF;
    RETURN (
      v_doc.campus_id = v_user.campus_id
      OR v_doc.current_campus_id = v_user.campus_id
    );
  END IF;

  -- Rule 4: Faculty & Staff — Direct sender, holder, route participant, or unassigned office match
  IF v_user.role::text IN ('faculty', 'staff', 'dept_head') THEN
    IF v_doc.created_by = p_user_id
       OR v_doc.current_holder_id = p_user_id THEN
      RETURN true;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.document_routes r
      WHERE r.document_id = v_doc.id
        AND (
          r.from_user_id = p_user_id
          OR r.to_user_id = p_user_id
          OR r.acted_by = p_user_id
        )
    ) THEN
      RETURN true;
    END IF;

    IF v_doc.current_holder_id IS NULL
       AND v_user.campus_id IS NOT NULL
       AND v_doc.current_campus_id = v_user.campus_id
       AND NULLIF(btrim(COALESCE(v_doc.current_office, '')), '') IS NOT NULL
       AND (
         lower(btrim(v_doc.current_office)) = lower(btrim(COALESCE(v_user.office_location, '')))
         OR lower(btrim(v_doc.current_office)) = lower(btrim(COALESCE(v_user.department, '')))
       ) THEN
      RETURN true;
    END IF;

    RETURN false;
  END IF;

  RETURN false;
END;
$$;

-- Update documents_authorized_read with inline author + tiered RMO checks (safe for INSERT ... RETURNING *)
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
          AND (
            me.rmo_scope = 'central_rmo'
            OR (
              me.rmo_scope = 'campus_rmo'
              AND documents.campus_id = me.campus_id
              AND documents.is_cross_campus = false
            )
          )
      )
    )
    OR public.can_access_document(id, (SELECT auth.uid()))
  );

-- Allow Central RMO to SELECT all document audit logs across all 4 campuses,
-- and Campus RMO to SELECT document audit logs for their assigned campus only
DROP POLICY IF EXISTS "audit_logs_rmo_document_read" ON public.audit_logs;
CREATE POLICY "audit_logs_rmo_document_read"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.role::text = 'rmo'
        AND me.is_active = true
        AND me.approval_status = 'approved'
        AND (
          audit_logs.entity_type IN ('document', 'document_route', 'documents', 'document_routes')
          OR audit_logs.action ILIKE 'document%'
          OR audit_logs.action ILIKE '%sla%'
        )
        AND (
          me.rmo_scope = 'central_rmo'
          OR audit_logs.campus_id = me.campus_id
        )
    )
  );

-- -----------------------------------------------------------------------------
-- 7. Update run_sla_delay_check() for Central RMO (all campuses) & Campus RMO (own campus)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_sla_delay_check()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_actor record;
  v_doc record;
  v_flagged_count integer := 0;
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT id, role::text AS role_text, rmo_scope, campus_id, is_active, approval_status
  INTO v_actor
  FROM public.profiles
  WHERE id = v_uid
    AND is_active = true
    AND approval_status = 'approved'
  LIMIT 1;

  IF NOT FOUND OR v_actor.role_text NOT IN ('superadmin', 'rmo') THEN
    RAISE EXCEPTION 'Only authorized RMO or System Admin personnel may run SLA delay checks.'
      USING ERRCODE = '42501';
  END IF;

  FOR v_doc IN
    SELECT
      d.id,
      d.tracking_code,
      d.title,
      d.campus_id,
      d.origin_campus_id,
      d.current_campus_id,
      d.current_office,
      d.current_holder_id,
      d.due_at
    FROM public.documents d
    WHERE d.status::text NOT IN (
      'pending_rmo_verification',
      'returned_by_rmo',
      'completed',
      'processed',
      'archived'
    )
      AND d.due_at IS NOT NULL
      AND d.due_at < v_now
      AND d.is_delayed = false
      AND (
        v_actor.role_text = 'superadmin'
        OR v_actor.rmo_scope = 'central_rmo'
        OR d.campus_id = v_actor.campus_id
      )
    FOR UPDATE
  LOOP
    UPDATE public.documents
    SET
      is_delayed = true,
      delayed_at = COALESCE(delayed_at, v_now),
      status = 'delayed'::public.document_status,
      updated_at = v_now
    WHERE id = v_doc.id;

    INSERT INTO public.document_routes (
      document_id, campus_id, from_office, to_office,
      acted_by, action, remarks, scanned_via_qr
    )
    VALUES (
      v_doc.id,
      v_doc.current_campus_id,
      v_doc.current_office,
      v_doc.current_office,
      v_uid,
      'delay_flagged'::public.route_action,
      format('SLA deadline (%s) exceeded. Automated delay alert triggered.', to_char(v_doc.due_at, 'YYYY-MM-DD HH24:MI TZ')),
      false
    );

    INSERT INTO public.audit_logs (
      campus_id, actor_id, actor_role, action, entity_type, entity_id, metadata
    )
    VALUES (
      v_doc.origin_campus_id,
      v_uid,
      v_actor.role_text::public.user_role,
      'document.sla_delay_flagged',
      'document',
      v_doc.id,
      jsonb_build_object(
        'tracking_code', v_doc.tracking_code,
        'title', v_doc.title,
        'due_at', v_doc.due_at,
        'current_office', v_doc.current_office
      )
    );

    -- Notify current holder & relevant RMO
    IF v_doc.current_holder_id IS NOT NULL THEN
      INSERT INTO public.notifications (
        user_id, campus_id, document_id, type, title, message, is_read
      )
      VALUES (
        v_doc.current_holder_id,
        v_doc.current_campus_id,
        v_doc.id,
        'delay_alert',
        format('SLA Delay Alert: %s', v_doc.tracking_code),
        format('"%s" at %s has exceeded its SLA deadline.', v_doc.title, v_doc.current_office),
        false
      );
    END IF;

    v_flagged_count := v_flagged_count + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'flagged_count', v_flagged_count);
END;
$$;

REVOKE ALL ON FUNCTION public.run_sla_delay_check() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.run_sla_delay_check() FROM anon;
GRANT EXECUTE ON FUNCTION public.run_sla_delay_check() TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. Allow Central RMO (Talisay Main) to SELECT all active University-Wide &
--    campus announcements across all 4 campuses
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "announcements_central_rmo_read" ON public.announcements;
CREATE POLICY "announcements_central_rmo_read"
  ON public.announcements FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles me
      WHERE me.id = (SELECT auth.uid())
        AND me.role::text = 'rmo'
        AND me.rmo_scope = 'central_rmo'
        AND me.is_active = true
        AND me.approval_status = 'approved'
    )
    AND (is_active = true OR author_id = (SELECT auth.uid()))
  );
