-- =============================================================================
-- SmartCampus CHMSU — Fix RMO Pre-Verification Routing, Notifications & RLS
-- =============================================================================
-- Idempotent migration. Safe to re-run in the Supabase SQL Editor.
--
-- What this migration fixes:
--   1. Adds requested destination columns (`destination_campus_id`,
--      `destination_office`, `requested_recipient_id`) to `public.documents` so
--      pending submissions hold `current_campus_id = origin_campus_id`,
--      `current_office = 'Records Management Office'`, and
--      `current_holder_id = NULL` while preserving requested routing targets.
--   2. Adds BEFORE INSERT trigger `trg_normalize_pending_rmo_document` to
--      guarantee pre-verification submissions never leak into recipient custody.
--   3. Updates AFTER INSERT OR UPDATE trigger `public.notify_on_document_event()`
--      so `pending_rmo_verification` inserts notify ONLY active campus RMO users
--      and NEVER send premature "New Document Assigned" alerts to recipients.
--   4. Updates `public.verify_and_dispatch_document(...)` to dispatch the
--      document to `destination_campus_id` / `destination_office` /
--      `requested_recipient_id` and ONLY THEN notify the assigned recipient
--      (or matching destination office staff/faculty if unassigned) and author.
--   5. Updates `public.resubmit_intake_document(...)` to preserve RMO holding
--      custody while updating requested destination & recipient fields.
--   6. Updates `public.can_access_document(...)` and `documents_authorized_read`
--      RLS policy so:
--        - Active campus RMO can SELECT all `pending_rmo_verification` docs of
--          their campus (`origin_campus_id = rmo_profile.campus_id`).
--        - Authors (`created_by = auth.uid()`) can always SELECT their own
--          `pending_rmo_verification` and `returned_by_rmo` documents.
--        - Assigned recipients (`created_by <> auth.uid()`) do NOT see
--          `pending_rmo_verification` or `returned_by_rmo` docs until RMO
--          verifies and dispatches them.
-- =============================================================================

-- 1. Add requested destination columns on public.documents
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS destination_campus_id uuid REFERENCES public.campuses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS destination_office text,
  ADD COLUMN IF NOT EXISTS requested_recipient_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_documents_destination_campus
  ON public.documents (destination_campus_id)
  WHERE destination_campus_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_requested_recipient
  ON public.documents (requested_recipient_id)
  WHERE requested_recipient_id IS NOT NULL;

-- Backfill any existing pending_rmo_verification / returned_by_rmo rows so
-- requested targets are preserved and current custody sits cleanly with RMO.
UPDATE public.documents
SET
  destination_campus_id = COALESCE(destination_campus_id, current_campus_id),
  destination_office = COALESCE(NULLIF(btrim(destination_office), ''), current_office),
  requested_recipient_id = COALESCE(requested_recipient_id, current_holder_id),
  current_campus_id = origin_campus_id,
  current_office = 'Records Management Office',
  current_holder_id = NULL,
  due_at = NULL,
  is_delayed = false,
  delayed_at = NULL
WHERE status::text IN ('pending_rmo_verification', 'returned_by_rmo')
  AND (
    destination_campus_id IS NULL
    OR destination_office IS NULL
    OR current_holder_id IS NOT NULL
    OR current_office <> 'Records Management Office'
    OR current_campus_id IS DISTINCT FROM origin_campus_id
  );

-- 2. BEFORE INSERT trigger: enforce RMO intake holding state for pending submissions
CREATE OR REPLACE FUNCTION public.normalize_pending_rmo_document()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status::text = 'pending_rmo_verification' THEN
    NEW.destination_campus_id := COALESCE(NEW.destination_campus_id, NEW.current_campus_id, NEW.origin_campus_id);
    NEW.destination_office := COALESCE(
      NULLIF(btrim(COALESCE(NEW.destination_office, '')), ''),
      NULLIF(btrim(COALESCE(NEW.current_office, '')), ''),
      'Records Management Office'
    );
    NEW.requested_recipient_id := COALESCE(NEW.requested_recipient_id, NEW.current_holder_id);

    -- Hold document at sender's campus RMO until verified & dispatched
    NEW.current_campus_id := NEW.origin_campus_id;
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
  BEFORE INSERT ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_pending_rmo_document();

-- 3. AFTER INSERT OR UPDATE notification trigger: block premature recipient alerts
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
    -- Pre-verification intake: notify ONLY active RMO users of the sender's campus
    IF NEW.status::text = 'pending_rmo_verification' THEN
      v_sender_office := COALESCE(NULLIF(btrim(COALESCE(NEW.sender_office, '')), ''), 'Campus Office');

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
    -- Author resubmitted a returned intake document -> notify campus RMO users
    IF OLD.status::text = 'returned_by_rmo'
       AND NEW.status::text = 'pending_rmo_verification' THEN
      v_sender_office := COALESCE(NULLIF(btrim(COALESCE(NEW.sender_office, '')), ''), 'Campus Office');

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
        AND p.id <> NEW.created_by
        AND NOT EXISTS (
          SELECT 1
          FROM public.notifications n
          WHERE n.user_id = p.id
            AND n.document_id = NEW.id
            AND n.title = 'Pending RMO Verification: ' || NEW.tracking_code
            AND n.created_at > now() - interval '10 seconds'
        );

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
        ELSE 'Document Processed: ' || NEW.tracking_code
      END;
      v_notif_msg := CASE NEW.status::text
        WHEN 'received' THEN '"' || NEW.title || '" was received at ' || NEW.current_office || '.'
        WHEN 'action_required' THEN '"' || NEW.title || '" was returned for action from ' || NEW.current_office || '.'
        ELSE '"' || NEW.title || '" has been marked as Processed and is ready for pickup at RMO.'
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

-- 4. Update RMO RPC: verify_and_dispatch_document(...)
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

  SELECT id, full_name, role, campus_id, office_location, department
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

  IF v_doc.origin_campus_id IS DISTINCT FROM v_actor.campus_id THEN
    RAISE EXCEPTION 'You may only verify submissions originating from your assigned campus.'
      USING ERRCODE = '42501';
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
    v_doc.origin_campus_id,
    v_rmo_office,
    v_dest_office,
    v_doc.created_by,
    v_dest_holder_id,
    v_uid,
    'registered'::public.route_action,
    format(
      'Verified & dispatched by RMO (%s) with %s-day SLA target for %s (CHMSU %s).',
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
      'sla_days', v_sla_days,
      'due_at', v_due_at,
      'destination_campus_id', v_dest_campus_id,
      'destination_office', v_dest_office
    )
  );

  -- Notify original author that RMO verified & dispatched their submission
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
        '"%s" has been verified by RMO (%s) with a %s-day SLA and dispatched to %s (CHMSU %s).',
        v_updated.title,
        v_actor.full_name,
        v_sla_days,
        v_dest_office,
        COALESCE(v_dest_campus_name, 'CHMSU')
      ),
      false
    );
  END IF;

  -- ONLY NOW notify assigned recipient (or destination office staff/faculty if unassigned)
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

REVOKE ALL ON FUNCTION public.verify_and_dispatch_document(uuid, integer, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_and_dispatch_document(uuid, integer, uuid, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.verify_and_dispatch_document(uuid, integer, uuid, text, uuid) TO authenticated;

-- 5. Update Faculty/Staff RPC: resubmit_intake_document(...)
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

  UPDATE public.documents
  SET
    title = v_clean_title,
    document_type = v_clean_type,
    priority = COALESCE(p_priority, v_doc.priority),
    description = NULLIF(btrim(COALESCE(p_description, '')), ''),
    -- Hold at sender's campus RMO while preserving edited destination targets
    current_campus_id = v_doc.origin_campus_id,
    current_office = 'Records Management Office',
    current_holder_id = NULL,
    destination_campus_id = COALESCE(p_destination_campus_id, v_doc.destination_campus_id, v_doc.origin_campus_id),
    destination_office = v_clean_office,
    requested_recipient_id = p_recipient_id,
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
      'destination_campus_id', v_updated.destination_campus_id,
      'destination_office', v_updated.destination_office
    )
  );

  RETURN jsonb_build_object('ok', true, 'document', to_jsonb(v_updated));
END;
$$;

REVOKE ALL ON FUNCTION public.resubmit_intake_document(uuid, text, text, public.document_priority, text, uuid, text, uuid, text, text, text, bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resubmit_intake_document(uuid, text, text, public.document_priority, text, uuid, text, uuid, text, text, text, bigint) FROM anon;
GRANT EXECUTE ON FUNCTION public.resubmit_intake_document(uuid, text, text, public.document_priority, text, uuid, text, uuid, text, text, text, bigint) TO authenticated;

-- 6. Update public.can_access_document(...) for strict pre-verification RLS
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

  -- Students have zero document tracking / QR scanning access
  IF v_user.role::text = 'student' THEN
    RETURN false;
  END IF;

  SELECT
    id,
    status,
    origin_campus_id,
    current_campus_id,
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

  -- Rule 1: System Admin (superadmin) — Full University-Wide Bypass
  IF v_user.role::text = 'superadmin' THEN
    RETURN true;
  END IF;

  -- Rule 1B: Pre-Verification / Returned Isolation Gate
  --   * Author (`created_by = auth.uid()`) can ALWAYS see their own submissions.
  --   * Active campus RMO can see all `pending_rmo_verification` docs of their campus.
  --   * Assigned recipients & other roles CANNOT see unverified docs until RMO dispatches.
  IF v_doc.status::text IN ('pending_rmo_verification', 'returned_by_rmo') THEN
    IF v_doc.created_by = p_user_id THEN
      RETURN true;
    END IF;

    IF v_user.role::text = 'rmo'
       AND v_doc.status::text = 'pending_rmo_verification'
       AND v_user.campus_id IS NOT NULL
       AND v_doc.origin_campus_id = v_user.campus_id THEN
      RETURN true;
    END IF;

    RETURN false;
  END IF;

  -- Rule 2: Campus Admin — Campus-Travel Bypass
  IF v_user.role::text = 'campus_admin' THEN
    IF v_user.campus_id IS NULL THEN
      RETURN false;
    END IF;

    IF v_doc.origin_campus_id = v_user.campus_id
       OR v_doc.current_campus_id = v_user.campus_id THEN
      RETURN true;
    END IF;

    RETURN EXISTS (
      SELECT 1
      FROM public.document_routes r
      WHERE r.document_id = v_doc.id
        AND r.campus_id = v_user.campus_id
    );
  END IF;

  -- Rule 3: Regular Non-Student Roles (faculty, staff, dept_head, rmo, management)
  IF v_user.role::text IN ('faculty', 'staff', 'dept_head', 'rmo', 'management') THEN
    -- Direct creator or active individual holder
    IF v_doc.created_by = p_user_id
       OR v_doc.current_holder_id = p_user_id THEN
      RETURN true;
    END IF;

    -- Sent by them or addressed to them in document routing history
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

    -- Management campus oversight for dispatched documents
    IF v_user.role::text = 'management'
       AND v_user.campus_id IS NOT NULL
       AND (
         v_doc.origin_campus_id = v_user.campus_id
         OR v_doc.current_campus_id = v_user.campus_id
       ) THEN
      RETURN true;
    END IF;

    -- Office-level routing without a specific individual recipient
    IF v_doc.current_holder_id IS NULL
       AND v_user.campus_id IS NOT NULL
       AND v_doc.current_campus_id = v_user.campus_id
       AND NULLIF(btrim(COALESCE(v_doc.current_office, '')), '') IS NOT NULL
       AND (
         (
           NULLIF(btrim(COALESCE(v_user.office_location, '')), '') IS NOT NULL
           AND lower(btrim(v_doc.current_office)) = lower(btrim(v_user.office_location))
         )
         OR (
           NULLIF(btrim(COALESCE(v_user.department, '')), '') IS NOT NULL
           AND lower(btrim(v_doc.current_office)) = lower(btrim(v_user.department))
         )
         OR (
           NULLIF(btrim(COALESCE(v_user.department, '')), '') IS NOT NULL
           AND NULLIF(btrim(COALESCE(v_user.office_location, '')), '') IS NOT NULL
           AND lower(btrim(v_doc.current_office)) = lower(
             btrim(v_user.department) || ' — ' || btrim(v_user.office_location)
           )
         )
       ) THEN
      RETURN true;
    END IF;

    RETURN false;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_document(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_access_document(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.can_access_document(uuid, uuid) TO authenticated;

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
