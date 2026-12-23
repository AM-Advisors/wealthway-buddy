CREATE OR REPLACE FUNCTION public.guard_membership_transfer_verification() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.investor_onboardings; p public.persons; login_status text;
BEGIN
 IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
  SELECT * INTO r FROM public.investor_onboardings WHERE id = NEW.to_onboarding_id FOR UPDATE;
  SELECT * INTO p FROM public.persons WHERE id = r.person_id FOR SHARE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'The new holder must have an approved identity check and screening before transfer approval.'; END IF;
  IF r.investor_user_id IS NOT NULL AND p.user_id = r.investor_user_id THEN
   SELECT status INTO login_status FROM public.account_identity_checks WHERE user_id = r.investor_user_id ORDER BY created_at DESC, id DESC LIMIT 1;
  END IF;
  IF NOT (COALESCE(CASE WHEN login_status = 'approved' THEN 'approved' ELSE p.kyc_status::text END, '') = ANY(ARRAY['approved','verified','passed','clear','valid']))
    OR NOT (COALESCE(p.aml_status::text,'') = ANY(ARRAY['approved','verified','passed','clear','valid']))
    OR (p.reverification_due_at IS NOT NULL AND p.reverification_due_at <= now()) THEN
   RAISE EXCEPTION 'The new holder must have an approved identity check and screening before transfer approval.';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.guard_membership_transfer_verification() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER membership_transfer_verification_guard BEFORE UPDATE OF status ON public.membership_transfers FOR EACH ROW EXECUTE FUNCTION public.guard_membership_transfer_verification();

CREATE OR REPLACE FUNCTION public.lock_signature_update_investment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 PERFORM 1 FROM public.investor_onboardings WHERE id = NEW.onboarding_id FOR UPDATE;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.lock_signature_update_investment() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER signature_update_investment_lock BEFORE INSERT OR UPDATE ON public.signature_update_requests FOR EACH ROW EXECUTE FUNCTION public.lock_signature_update_investment();

CREATE OR REPLACE FUNCTION public.guard_open_signature_update_hold() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF ((NEW.approved_to_fund_at IS DISTINCT FROM OLD.approved_to_fund_at AND NEW.approved_to_fund_at IS NOT NULL)
  OR (NEW.funding_released_at IS DISTINCT FROM OLD.funding_released_at AND NEW.funding_released_at IS NOT NULL)
  OR (NEW.accepted_at IS DISTINCT FROM OLD.accepted_at AND NEW.accepted_at IS NOT NULL)
  OR (NEW.stage IS DISTINCT FROM OLD.stage AND NEW.stage IN ('approved_to_fund','awaiting_funds','accepted','closed')))
  AND EXISTS (SELECT 1 FROM public.signature_update_requests WHERE onboarding_id = NEW.id AND status = 'open') THEN
  RAISE EXCEPTION 'Funding and acceptance are on hold until the updated signature is signed or the request is cancelled.';
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.guard_open_signature_update_hold() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER investor_open_signature_update_hold BEFORE UPDATE ON public.investor_onboardings FOR EACH ROW EXECUTE FUNCTION public.guard_open_signature_update_hold();