CREATE OR REPLACE FUNCTION public.guard_membership_transfer_verification() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.investor_onboardings; p public.persons; login_status text; screening text;
BEGIN
 IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
  SELECT * INTO r FROM public.investor_onboardings WHERE id = NEW.to_onboarding_id FOR UPDATE;
  SELECT * INTO p FROM public.persons WHERE id = r.person_id FOR SHARE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'The new holder must have an approved identity check and screening before transfer approval.'; END IF;
  IF r.investor_user_id IS NOT NULL AND p.user_id = r.investor_user_id THEN
   SELECT status INTO login_status FROM public.account_identity_checks WHERE user_id = r.investor_user_id ORDER BY created_at DESC, id DESC LIMIT 1;
  END IF;
  SELECT e.entity_aml_status::text INTO screening FROM public.entity_verifications e JOIN public.investment_profiles ip ON ip.id = e.profile_id
   WHERE e.profile_id = r.investment_profile_id AND ip.profile_type::text IN ('llc','corporation','partnership','trust','family_office','foundation','other_entity');
  screening := COALESCE(screening, p.aml_status::text);
  IF NOT (lower(COALESCE(CASE WHEN login_status = 'approved' THEN 'approved' ELSE p.kyc_status::text END, '')) = ANY(ARRAY['approved','verified','passed','clear','complete','completed']))
    OR NOT (lower(COALESCE(screening,'')) = ANY(ARRAY['approved','verified','passed','clear','complete','completed']))
    OR (p.reverification_due_at IS NOT NULL AND p.reverification_due_at <= now()) THEN
   RAISE EXCEPTION 'The new holder must have an approved identity check and screening before transfer approval.';
  END IF;
 END IF;
 RETURN NEW;
END; $$;