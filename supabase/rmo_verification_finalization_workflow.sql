-- =============================================================================
-- SmartCampus CHMSU — RMO Pre-Verification & Finalization Document Workflow
-- =============================================================================
-- Idempotent migration. Safe to re-run in the Supabase SQL Editor.
--
-- What this migration does:
--   1. Adds `pending_rmo_verification` and `returned_by_rmo` to
--      `public.document_status` enum, adds `rmo_remarks text` to
--      `public.documents`, and expands `sla_hours` CHECK to allow up to 90 days
--      (2160 hours).
--   2. Creates RMO intake verification RPCs (strictly active `rmo` of campus):
--        - `public.verify_and_dispatch_document(...)`
--        - `public.return_intake_document(...)`
--   3. Creates Faculty/Staff resubmit RPC (strictly `created_by = auth.uid()`):
--        - `public.resubmit_intake_document(...)`
--   4. Updates `public.enforce_single_receive_custody_flow()` trigger so:
--        - Unverified (`pending_rmo_verification`, `returned_by_rmo`) documents
--          cannot be received, forwarded, returned, or completed.
--        - ONLY active `rmo` users may execute `completed` (Mark as Processed),
--          automatically notifying the original submitter for pickup.
--   5. Updates `public.run_sla_delay_check()` to strictly exclude
--      `pending_rmo_verification` and `returned_by_rmo` submissions.
-- =============================================================================

-- 1. Extend document_status enum & documents table
ALTER TYPE public.document_status ADD VALUE IF NOT EXISTS 'pending_rmo_verification';
ALTER TYPE public.document_status ADD VALUE IF NOT EXISTS 'returned_by_rmo';

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS rmo_remarks text;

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
      AND t.relname = 'documents'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%sla_hours%'
  LOOP
    EXECUTE format('ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;
END;
$$;

ALTER TABLE public.documents
  ADD CONSTRAINT documents_sla_hours_check
  CHECK (sla_hours > 0 AND sla_hours <= 2160);

-- 2. RMO RPC: Verify & Dispatch pending Faculty/Staff submission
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

  v_dest_campus_id := COALESCE(p_destination_campus_id, v_doc.current_campus_id);
  v_dest_office := COALESCE(NULLIF(trim(COALESCE(p_destination_office, '')), ''), v_doc.current_office);
  v_dest_holder_id := COALESCE(p_recipient_id, v_doc.current_holder_id);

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
  v_rmo_office := COALESCE(NULLIF(trim(v_actor.office_location), ''), 'Records Management Office');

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

  -- Notify original submitter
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

  -- Notify assigned destination recipient (if specified)
  IF v_dest_holder_id IS NOT NULL AND v_dest_holder_id <> v_uid THEN
    INSERT INTO public.notifications (
      user_id, campus_id, document_id, type, title, message, is_read
    )
    VALUES (
      v_dest_holder_id,
      v_dest_campus_id,
      v_updated.id,
      'document_assigned',
      format('New Document Routed: %s', v_updated.tracking_code),
      format(
        '"%s" (%s) was verified by CHMSU %s RMO and routed to %s.',
        v_updated.title,
        v_updated.document_type,
        COALESCE(v_origin_campus_name, 'CHMSU'),
        v_dest_office
      ),
      false
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'document', to_jsonb(v_updated));
END;
$$;

REVOKE ALL ON FUNCTION public.verify_and_dispatch_document(uuid, integer, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_and_dispatch_document(uuid, integer, uuid, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.verify_and_dispatch_document(uuid, integer, uuid, text, uuid) TO authenticated;

-- 3. RMO RPC: Return intake submission to submitting Faculty/Staff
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
  v_clean_remarks text := NULLIF(trim(COALESCE(p_remarks, '')), '');
  v_updated public.documents;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF v_clean_remarks IS NULL THEN
    RAISE EXCEPTION 'Remarks are required when returning an intake submission.' USING ERRCODE = '22023';
  END IF;

  SELECT id, full_name, role, campus_id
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

  IF v_doc.origin_campus_id IS DISTINCT FROM v_actor.campus_id THEN
    RAISE EXCEPTION 'You may only return submissions originating from your assigned campus.'
      USING ERRCODE = '42501';
  END IF;

  IF v_doc.status::text <> 'pending_rmo_verification' THEN
    RAISE EXCEPTION 'Only documents pending RMO verification can be returned to sender.'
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
        '"%s" was returned by RMO (%s) for correction: %s',
        v_updated.title,
        v_actor.full_name,
        v_clean_remarks
      ),
      false
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'document', to_jsonb(v_updated));
END;
$$;

REVOKE ALL ON FUNCTION public.return_intake_document(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.return_intake_document(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.return_intake_document(uuid, text) TO authenticated;

-- 4. Faculty/Staff RPC: Edit & Resubmit a returned intake document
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
  v_clean_title text := trim(COALESCE(p_title, ''));
  v_clean_type text := trim(COALESCE(p_document_type, ''));
  v_clean_office text := trim(COALESCE(p_destination_office, ''));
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
    description = NULLIF(trim(COALESCE(p_description, '')), ''),
    current_campus_id = COALESCE(p_destination_campus_id, v_doc.current_campus_id),
    current_office = v_clean_office,
    current_holder_id = p_recipient_id,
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
      'destination_office', v_updated.current_office
    )
  );

  -- Notify active campus RMO users that a returned submission was resubmitted
  INSERT INTO public.notifications (
    user_id, campus_id, document_id, type, title, message, is_read
  )
  SELECT
    p.id,
    v_doc.origin_campus_id,
    v_updated.id,
    'document_assigned',
    format('Resubmitted for RMO Verification: %s', v_updated.tracking_code),
    format(
      '"%s" was edited and resubmitted by %s for RMO verification.',
      v_updated.title,
      v_actor.full_name
    ),
    false
  FROM public.profiles p
  WHERE p.role = 'rmo'::public.user_role
    AND p.campus_id = v_doc.origin_campus_id
    AND p.is_active = true
    AND p.approval_status = 'approved'
    AND p.id <> v_uid;

  RETURN jsonb_build_object('ok', true, 'document', to_jsonb(v_updated));
END;
$$;

REVOKE ALL ON FUNCTION public.resubmit_intake_document(
  uuid, text, text, public.document_priority, text, uuid, text, uuid, text, text, text, bigint
) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resubmit_intake_document(
  uuid, text, text, public.document_priority, text, uuid, text, uuid, text, text, text, bigint
) FROM anon;
GRANT EXECUTE ON FUNCTION public.resubmit_intake_document(
  uuid, text, text, public.document_priority, text, uuid, text, uuid, text, text, text, bigint
) TO authenticated;

-- 5. Update Custody Trigger: Block unverified routing & restrict Mark as Processed strictly to RMO
CREATE OR REPLACE FUNCTION public.enforce_single_receive_custody_flow()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_actor record;
  v_doc record;
  v_last_action text;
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
    d.origin_campus_id,
    d.created_by,
    d.status::text AS status_text
  INTO v_doc
  FROM public.documents d
  WHERE d.id = NEW.document_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found.' USING ERRCODE = 'P0002';
  END IF;

  -- Block any custody action on unverified intake submissions
  IF v_doc.status_text IN ('pending_rmo_verification', 'returned_by_rmo') THEN
    RAISE EXCEPTION 'This document is awaiting RMO verification and cannot be received or routed yet.'
      USING ERRCODE = '42501';
  END IF;

  -- Preserve permanent Processed lock
  IF v_doc.status_text IN ('completed', 'processed', 'archived') THEN
    RAISE EXCEPTION 'Processed documents are permanently locked in records and cannot be edited, re-routed, or deleted.'
      USING ERRCODE = '42501';
  END IF;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to record document custody actions.'
      USING ERRCODE = '42501';
  END IF;

  SELECT p.id, p.full_name, p.role::text AS role_text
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

  -- Strictly restrict Mark as Processed (`completed`) to RMO personnel only
  IF v_action = 'completed' AND v_actor.role_text <> 'rmo' THEN
    RAISE EXCEPTION 'Only Records Management Office (RMO) personnel may mark a document as Processed. Please forward signed documents back to RMO for final release and archiving.'
      USING ERRCODE = '42501';
  END IF;

  SELECT r.action::text
  INTO v_last_action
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
      RAISE EXCEPTION 'This document has already been received. You may only Forward, Return, or Mark as Processed.'
        USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;

  IF v_action IN ('forwarded', 'returned', 'completed') THEN
    IF NOT v_is_received OR v_doc.status_text IN ('registered', 'in_transit', 'action_required') THEN
      RAISE EXCEPTION 'You must receive this document first before forwarding, returning, or marking it as processed.'
        USING ERRCODE = '22023';
    END IF;

    -- Notify original submitter automatically when RMO finalizes & locks the document
    IF v_action = 'completed'
       AND v_doc.created_by IS NOT NULL
       AND v_doc.created_by <> v_uid THEN
      INSERT INTO public.notifications (
        user_id, campus_id, document_id, type, title, message, is_read
      )
      VALUES (
        v_doc.created_by,
        v_doc.origin_campus_id,
        v_doc.id,
        'document_forwarded',
        format('Document Finalized & Ready for Pickup: %s', v_doc.tracking_code),
        format(
          'Your signed document "%s" (%s) has been finalized by RMO (%s) and is now ready for pickup.',
          v_doc.title,
          v_doc.tracking_code,
          v_actor.full_name
        ),
        false
      );
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_single_receive_custody ON public.document_routes;
CREATE TRIGGER trg_enforce_single_receive_custody
  BEFORE INSERT ON public.document_routes
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_single_receive_custody_flow();

-- 6. Update run_sla_delay_check() to strictly exclude unverified intake submissions
CREATE OR REPLACE FUNCTION public.run_sla_delay_check()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid;
  v_role public.user_role;
  v_campus_id uuid;
  v_doc record;
  v_flagged_ids uuid[] := ARRAY[]::uuid[];
  v_flagged_count integer := 0;
  v_origin_name text;
  v_current_name text;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT role, campus_id INTO v_role, v_campus_id
  FROM public.profiles
  WHERE id = v_uid
    AND is_active = true
    AND approval_status = 'approved'
  LIMIT 1;

  IF v_role IS NULL OR v_role NOT IN ('superadmin', 'campus_admin', 'management', 'rmo') THEN
    RAISE EXCEPTION 'Insufficient privileges to run SLA delay check' USING ERRCODE = '42501';
  END IF;

  IF v_role <> 'superadmin' AND v_campus_id IS NULL THEN
    RETURN jsonb_build_object(
      'flagged_count', 0,
      'flagged_ids', '[]'::jsonb,
      'checked_at', now()
    );
  END IF;

  FOR v_doc IN
    SELECT
      d.id,
      d.tracking_code,
      d.title,
      d.origin_campus_id,
      d.current_campus_id,
      d.current_office,
      d.current_holder_id,
      d.due_at,
      d.sla_hours
    FROM public.documents d
    WHERE d.status::text NOT IN (
        'completed',
        'archived',
        'pending_rmo_verification',
        'returned_by_rmo'
      )
      AND d.due_at IS NOT NULL
      AND d.due_at < now()
      AND d.is_delayed = false
      AND (
        v_role = 'superadmin'
        OR d.origin_campus_id = v_campus_id
        OR d.current_campus_id = v_campus_id
      )
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.documents
    SET
      is_delayed = true,
      delayed_at = now(),
      status = 'delayed',
      updated_at = now()
    WHERE id = v_doc.id;

    INSERT INTO public.document_routes (
      document_id, campus_id, from_office, to_office,
      from_user_id, to_user_id, acted_by, action, remarks, scanned_via_qr
    )
    VALUES (
      v_doc.id,
      v_doc.current_campus_id,
      v_doc.current_office,
      v_doc.current_office,
      v_doc.current_holder_id,
      v_doc.current_holder_id,
      v_uid,
      'delay_flagged',
      format(
        'Automatically flagged as overdue (SLA deadline %s exceeded).',
        to_char(v_doc.due_at AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM')
      ),
      false
    );

    SELECT name INTO v_origin_name FROM public.campuses WHERE id = v_doc.origin_campus_id;
    SELECT name INTO v_current_name FROM public.campuses WHERE id = v_doc.current_campus_id;

    INSERT INTO public.notifications (
      user_id, campus_id, document_id, type, title, message, is_read
    )
    SELECT DISTINCT
      recipients.user_id,
      v_doc.current_campus_id,
      v_doc.id,
      'delay_alert',
      format('SLA Delay Alert: %s', v_doc.tracking_code),
      format(
        '"%s" (%s -> %s, %s) has exceeded its %s-day SLA deadline and is now flagged as Delayed.',
        v_doc.title,
        COALESCE(v_origin_name, 'CHMSU'),
        COALESCE(v_current_name, 'CHMSU'),
        v_doc.current_office,
        GREATEST(1, ROUND(COALESCE(v_doc.sla_hours, 48) / 24.0))
      ),
      false
    FROM (
      SELECT v_doc.current_holder_id AS user_id
      WHERE v_doc.current_holder_id IS NOT NULL
      UNION
      SELECT p.id AS user_id
      FROM public.profiles p
      WHERE p.is_active = true
        AND p.approval_status = 'approved'
        AND (
          p.role = 'superadmin'
          OR (
            p.role IN ('campus_admin', 'management', 'rmo')
            AND p.campus_id IN (v_doc.origin_campus_id, v_doc.current_campus_id)
          )
        )
    ) AS recipients
    WHERE recipients.user_id IS NOT NULL;

    INSERT INTO public.audit_logs (
      campus_id, actor_id, actor_role, action, entity_type, entity_id, metadata
    )
    VALUES (
      v_doc.current_campus_id,
      v_uid,
      v_role,
      'document.sla_delay_flagged',
      'document',
      v_doc.id,
      jsonb_build_object(
        'tracking_code', v_doc.tracking_code,
        'title', v_doc.title,
        'current_office', v_doc.current_office,
        'due_at', v_doc.due_at
      )
    );

    v_flagged_ids := array_append(v_flagged_ids, v_doc.id);
    v_flagged_count := v_flagged_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'flagged_count', v_flagged_count,
    'flagged_ids', to_jsonb(v_flagged_ids),
    'checked_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.run_sla_delay_check() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.run_sla_delay_check() FROM anon;
GRANT EXECUTE ON FUNCTION public.run_sla_delay_check() TO authenticated;
