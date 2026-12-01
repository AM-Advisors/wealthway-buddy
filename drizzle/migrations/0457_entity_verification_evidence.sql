-- Preserve the preparing actor in the same transaction that submits or screens the entity.
ALTER TABLE public.entity_verifications ADD COLUMN preparation_actor_id uuid;
--> statement-breakpoint
CREATE FUNCTION public.record_entity_preparation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.preparation_actor_id IS NOT NULL THEN
    INSERT INTO public.investment_profile_events (profile_id, actor_id, event)
      VALUES (NEW.profile_id, NEW.preparation_actor_id, 'entity_check_prepared');
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER record_entity_preparation AFTER INSERT OR UPDATE OF preparation_actor_id
ON public.entity_verifications FOR EACH ROW EXECUTE FUNCTION public.record_entity_preparation();
--> statement-breakpoint
-- Invoked only after the server verifies the staff member and their access to the investment.
CREATE FUNCTION public.commit_entity_review(p_id uuid, p_expected timestamptz, p_actor uuid,
  p_action text, p_clear boolean, p_note text) RETURNS SETOF uuid
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  prev public.entity_verifications%ROWTYPE;
  changed_at timestamptz := clock_timestamp();
BEGIN
  SELECT * INTO STRICT prev FROM public.entity_verifications WHERE id = p_id FOR UPDATE;
  IF prev.updated_at IS DISTINCT FROM p_expected OR prev.kyb_status <> 'review' THEN
    RAISE EXCEPTION 'The check changed. Refresh before deciding.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_actor
      AND role IN ('super_admin','admin','compliance','operations','account_manager')) THEN
    RAISE EXCEPTION 'A verification reviewer is required.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.investment_profile_events WHERE profile_id = prev.profile_id
      AND actor_id = p_actor AND event IN ('entity_application_submitted','entity_details_submitted','formation_submitted','entity_check_prepared'))
    OR EXISTS (SELECT 1 FROM public.investor_onboarding_events e JOIN public.investor_onboardings o ON o.id = e.onboarding_id
      WHERE o.investment_profile_id = prev.profile_id AND e.actor_user_id = p_actor
      AND (e.event = 'automatic_entity_verification_run' OR (e.event = 'prior_verification_loaded' AND e.detail->'rerun'->>'kyb' = 'true'))) THEN
    RAISE EXCEPTION 'A different reviewer must decide this check.';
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
      jsonb_build_object('screening_cleared',p_action='approve' AND p_clear AND prev.entity_aml_status='review'));
  -- A missing summary is durably eligible for the existing readiness refresh even after a process exit.
  DELETE FROM public.onboarding_readiness_summaries s USING public.investor_onboardings o
    WHERE s.onboarding_id=o.id AND o.investment_profile_id=prev.profile_id AND o.stage NOT IN ('declined','cancelled');
  RETURN QUERY SELECT id FROM public.investor_onboardings
    WHERE investment_profile_id=prev.profile_id AND stage NOT IN ('declined','cancelled');
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.commit_entity_review(uuid,timestamptz,uuid,text,boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_entity_review(uuid,timestamptz,uuid,text,boolean,text) TO service_role;
