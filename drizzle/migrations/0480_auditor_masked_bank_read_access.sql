CREATE OR REPLACE FUNCTION public.list_bank_instruction_versions(p_offering_id uuid)
 RETURNS TABLE(version integer, status text, ownership_review text, bank_name text, account_name text, account_last4 text, routing_last4 text, has_swift boolean, has_ffc boolean, wire_document_id uuid, verified_at timestamp with time zone, verified_by uuid, verification_method text, rejection_reason text, ownership_explanation text, created_by uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_staff boolean := private.has_role(auth.uid(), 'admin'::public.app_role);
BEGIN
  IF NOT (
    public.can_manage_diligence(p_offering_id)
    OR EXISTS (
      SELECT 1
      FROM public.fund_team_members tm
      WHERE tm.offering_id = p_offering_id
        AND tm.user_id = auth.uid()
        AND tm.team_role = 'auditor'
        AND tm.removed_at IS NULL
        AND 'view' = ANY(tm.permissions)
        AND 'banking' = ANY(tm.permissions)
    )
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
    SELECT v.version, v.status,
      CASE WHEN v.status = 'pending_verification' AND v.ownership_review = 'review_required'
        AND public.bank_account_owner_matches(v.details->>'account_name', (SELECT o.legal_entity_name FROM public.offerings o WHERE o.id = p_offering_id))
        THEN 'not_needed' ELSE v.ownership_review END,
      v.details->>'bank_name', v.details->>'account_name',
      right(coalesce(v.details->>'account_number',''), 4), right(coalesce(v.details->>'routing_number',''), 4),
      coalesce(v.details->>'swift','') <> '', coalesce(v.details->>'memo','') <> '', v.wire_document_id,
      v.verified_at, CASE WHEN v_staff THEN v.verified_by END, v.verification_method,
      CASE WHEN v_staff THEN v.rejection_reason END, CASE WHEN v_staff THEN v.ownership_explanation END,
      CASE WHEN v_staff THEN v.created_by END, v.created_at
    FROM private.offering_bank_instruction_versions v
    WHERE v.offering_id = p_offering_id ORDER BY v.version DESC;
END;
$function$;