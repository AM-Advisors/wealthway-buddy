CREATE OR REPLACE FUNCTION public.released_bank_instruction_details(p_offering_id uuid)
RETURNS TABLE(version integer, details jsonb, verified_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, private
AS $$
BEGIN
  IF NOT COALESCE((public.offering_wire_release_state(p_offering_id)->>'available')::boolean, false) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT v.version, v.details, v.verified_at
    FROM private.offering_bank_instruction_versions v
    WHERE v.offering_id = p_offering_id
      AND v.version = (SELECT MAX(x.version) FROM private.offering_bank_instruction_versions x WHERE x.offering_id = p_offering_id)
      AND v.status = 'verified' AND v.ownership_review <> 'review_required';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.released_bank_instruction_details(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.released_bank_instruction_details(uuid) TO service_role;