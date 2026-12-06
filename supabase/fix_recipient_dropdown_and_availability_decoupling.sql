-- =============================================================================
-- SmartCampus CHMSU — Decouple Availability Status from Document Recipients RPC
-- =============================================================================
-- Idempotent migration. Safe to re-run in the Supabase SQL Editor.
--
-- What this migration does:
--   1. Recreates `public.get_eligible_document_recipients(p_campus_id, p_destination_office)`
--      so active, verified operational users (`faculty`, `staff`, `rmo`) are matched
--      strictly by `profiles.campus_id` and their official `profiles.office_location`
--      (with exact College — Sub-Office support), completely independent of
--      `availability_status` (`available`, `in_class`, `in_meeting`, `on_leave`, `offline`),
--      `show_on_kiosk`, or any room/consultation availability fields.
--   2. Returns `id`, `full_name`, `role`, `office`, `campus_id`, `department`
--      ordered alphabetically by `full_name`.
--   3. If a legacy `public.faculty_availability` table exists, syncs any drifted
--      `room_location` / `office_location` values back to `public.profiles.office_location`.
-- =============================================================================

DROP FUNCTION IF EXISTS public.get_eligible_document_recipients(uuid, text);

CREATE OR REPLACE FUNCTION public.get_eligible_document_recipients(
  p_campus_id uuid,
  p_destination_office text
)
RETURNS TABLE (
  id uuid,
  full_name text,
  role public.user_role,
  office text,
  campus_id uuid,
  department text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_is_allowed boolean := false;
  v_clean_dest text := btrim(coalesce(p_destination_office, ''));
  v_has_college_sep boolean := false;
  v_college text := '';
  v_sub_office text := '';
BEGIN
  IF v_caller_id IS NULL OR p_campus_id IS NULL OR v_clean_dest = '' THEN
    RETURN;
  END IF;

  -- Verify caller is an active, approved operational user
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles me
    WHERE me.id = v_caller_id
      AND me.is_active = true
      AND me.approval_status = 'approved'
      AND me.role IN (
        'faculty'::public.user_role,
        'staff'::public.user_role,
        'rmo'::public.user_role
      )
  ) INTO v_is_allowed;

  IF NOT v_is_allowed THEN
    RETURN;
  END IF;

  v_has_college_sep := position(' — ' in v_clean_dest) > 0;

  IF v_has_college_sep THEN
    v_college := btrim(split_part(v_clean_dest, ' — ', 1));
    v_sub_office := btrim(split_part(v_clean_dest, ' — ', 2));

    -- Strictly match active, verified faculty/staff/rmo in the target campus & exact
    -- College — Sub-Office. NEVER filter by availability_status or show_on_kiosk.
    RETURN QUERY
    SELECT
      p.id,
      p.full_name,
      p.role,
      p.office_location AS office,
      p.campus_id,
      p.department
    FROM public.profiles p
    WHERE p.is_active = true
      AND p.approval_status = 'approved'
      AND p.role IN (
        'faculty'::public.user_role,
        'staff'::public.user_role,
        'rmo'::public.user_role
      )
      AND p.id <> v_caller_id
      AND p.campus_id = p_campus_id
      AND nullif(btrim(coalesce(p.office_location, '')), '') IS NOT NULL
      AND (
        lower(btrim(p.office_location)) = lower(v_clean_dest)
        OR (
          lower(btrim(coalesce(p.department, ''))) = lower(v_college)
          AND lower(btrim(p.office_location)) = lower(v_sub_office)
        )
      )
    ORDER BY lower(p.full_name) ASC;
  ELSE
    -- Standalone administrative office: exact case-insensitive trimmed match on
    -- official profiles.office_location (falling back to profiles.department if null).
    -- NEVER filter by availability_status or show_on_kiosk.
    RETURN QUERY
    SELECT
      p.id,
      p.full_name,
      p.role,
      coalesce(nullif(btrim(p.office_location), ''), nullif(btrim(p.department), '')) AS office,
      p.campus_id,
      p.department
    FROM public.profiles p
    WHERE p.is_active = true
      AND p.approval_status = 'approved'
      AND p.role IN (
        'faculty'::public.user_role,
        'staff'::public.user_role,
        'rmo'::public.user_role
      )
      AND p.id <> v_caller_id
      AND p.campus_id = p_campus_id
      AND lower(
        coalesce(
          nullif(btrim(p.office_location), ''),
          nullif(btrim(p.department), ''),
          ''
        )
      ) = lower(v_clean_dest)
    ORDER BY lower(p.full_name) ASC;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_eligible_document_recipients(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_eligible_document_recipients(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_eligible_document_recipients(uuid, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- Optional Sync: If a standalone public.faculty_availability table exists,
-- sync any drifted room_location back to public.profiles.office_location.
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'faculty_availability'
      AND table_type = 'BASE TABLE'
  ) AND EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'faculty_availability'
      AND column_name = 'room_location'
  ) THEN
    UPDATE public.faculty_availability fa
    SET room_location = p.office_location
    FROM public.profiles p
    WHERE fa.user_id = p.id
      AND p.role = 'faculty'::public.user_role
      AND nullif(btrim(coalesce(p.office_location, '')), '') IS NOT NULL
      AND fa.room_location IS DISTINCT FROM p.office_location;
  END IF;
END
$$;
