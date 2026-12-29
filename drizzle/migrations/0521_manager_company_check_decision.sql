DROP FUNCTION IF EXISTS public.commit_entity_review(uuid, timestamp with time zone, uuid, text, boolean, text);

CREATE FUNCTION public.commit_entity_review(p_id uuid, p_expected timestamp with time zone, p_actor uuid, p_action text, p_clear boolean, p_note text, p_manager_offering uuid DEFAULT NULL)
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  prev public.entity_verifications%ROWTYPE;
  changed_at timestamptz := clock_timestamp();
  is_reviewer boolean;
BEGIN
  SELECT * INTO STRICT prev FROM public.entity_verifications WHERE id = p_id FOR UPDATE;
  IF prev.updated_at IS DISTINCT FROM p_expected OR prev.kyb_status <> 'review' THEN
    RAISE EXCEPTION 'The check changed. Refresh before deciding.';
  END IF;
  is_reviewer := EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_actor
      AND role IN ('super_admin','admin','compliance','operations','account_manager'));
  IF NOT is_reviewer THEN
    -- The fund's own manager: recorded manager of that exact fund, never the investor themself,
    -- and only when this investing party has no open investment in a different fund.
    IF p_manager_offering IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.fund_managers m WHERE m.user_id = p_actor AND m.offering_id = p_manager_offering)
      OR NOT EXISTS (SELECT 1 FROM public.investor_onboardings o WHERE o.investment_profile_id = prev.profile_id
          AND o.offering_id = p_manager_offering AND o.removed_at IS NULL AND o.investor_user_id IS DISTINCT FROM p_actor)
      OR EXISTS (SELECT 1 FROM public.investor_onboardings o WHERE o.investment_profile_id = prev.profile_id
          AND o.offering_id <> p_manager_offering AND o.removed_at IS NULL AND o.stage NOT IN ('declined','cancelled'))
      OR nullif(trim(p_note),'') IS NULL THEN
      RAISE EXCEPTION 'A verification reviewer is required.';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.investment_profile_events WHERE profile_id = prev.profile_id
      AND actor_id = p_actor AND event IN ('entity_application_submitted','entity_details_submitted','formation_submitted','entity_check_prepared'))
    OR EXISTS (SELECT 1 FROM public.investor_onboarding_events e JOIN public.investor_onboardings o ON o.id = e.onboarding_id
      WHERE o.investment_profile_id = prev.profile_id AND e.actor_user_id = p_actor
      AND (e.event = 'automatic_entity_verification_run' OR (e.event = 'prior_verification_loaded' AND e.detail->'rerun'->>'kyb' = 'true'))) THEN
    IF NOT public.sod_override_active(ARRAY[p_id]::uuid[]) THEN RAISE EXCEPTION 'A different reviewer must decide this check.'; END IF;
  END IF;
  IF p_action = 'approve' AND (prev.entity_aml_status = 'approved' OR (prev.entity_aml_status = 'review' AND p_clear IS TRUE)) THEN
    UPDATE public.entity_verifications SET kyb_status='approved', entity_aml_status='approved',
      verified_at=changed_at, reviewer_id=p_actor, review_notes=nullif(trim(p_note),''), updated_at=changed_at WHERE id=p_id;
  ELSIF p_action = 'decline' AND nullif(trim(p_note),'') IS NOT NULL THEN
    UPDATE public.entity_verifications SET kyb_status='declined', reviewer_id=p_actor,
      review_notes=trim(p_note), updated_at=changed_at WHERE id=p_id;
  ELSE
    RAISE EXCEPTION 'The screening result or decision reason does not support this decision.';
  END IF;
  INSERT INTO public.investment_profile_events (profile_id, actor_id, event, detail)
    VALUES (prev.profile_id,p_actor,CASE WHEN p_action='approve' THEN 'entity_verification_approved' ELSE 'entity_verification_declined' END,
      jsonb_build_object('screening_cleared',p_action='approve' AND p_clear AND prev.entity_aml_status='review',
        'decided_as', CASE WHEN is_reviewer THEN 'harmonious' ELSE 'fund_manager' END));
  DELETE FROM public.onboarding_readiness_summaries s USING public.investor_onboardings o
    WHERE s.onboarding_id=o.id AND o.investment_profile_id=prev.profile_id AND o.stage NOT IN ('declined','cancelled');
  RETURN QUERY SELECT id FROM public.investor_onboardings
    WHERE investment_profile_id=prev.profile_id AND stage NOT IN ('declined','cancelled');
END;
$function$;

REVOKE ALL ON FUNCTION public.commit_entity_review(uuid, timestamp with time zone, uuid, text, boolean, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_entity_review(uuid, timestamp with time zone, uuid, text, boolean, text, uuid) TO service_role;