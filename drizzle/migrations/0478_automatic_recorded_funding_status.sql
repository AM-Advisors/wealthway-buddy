CREATE OR REPLACE FUNCTION public.catch_up_recorded_funding_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE expected bigint; next_status text;
BEGIN
  IF NEW.removed_at IS NOT NULL OR NEW.merged_into_onboarding_id IS NOT NULL OR NEW.funding_status NOT IN ('', 'not_funded', 'not_started', 'investor_reports_sent', 'partially_funded', 'overfunded') THEN RETURN NEW; END IF;
  expected := COALESCE(NEW.accepted_amount_cents, NEW.commitment_amount_cents, NEW.requested_amount_cents, 0);
  IF NEW.funded_amount_cents <= 0 OR expected <= 0 THEN RETURN NEW; END IF;
  next_status := CASE WHEN NEW.funded_amount_cents = expected THEN 'funded' WHEN NEW.funded_amount_cents > expected THEN 'overfunded' ELSE 'partially_funded' END;
  IF next_status IS DISTINCT FROM NEW.funding_status THEN
    INSERT INTO public.investor_onboarding_events(onboarding_id, offering_id, event, from_status, to_status, actor_user_id, actor_role, detail)
    VALUES (NEW.id, NEW.offering_id, 'funding_status_caught_up', NEW.funding_status, next_status, auth.uid(), 'system', jsonb_build_object('automatic', true, 'trigger', 'recorded_funding_changed', 'receivedCents', NEW.funded_amount_cents, 'expectedCents', expected));
    NEW.funding_status := next_status;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.catch_up_recorded_funding_status() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER catch_up_recorded_funding_status BEFORE UPDATE OF funded_amount_cents, accepted_amount_cents, commitment_amount_cents, requested_amount_cents, funding_status ON public.investor_onboardings FOR EACH ROW EXECUTE FUNCTION public.catch_up_recorded_funding_status();
-- Install-time reconciliation uses the same trigger; no receipts or admissions are written.
UPDATE public.investor_onboardings SET funding_status = funding_status
WHERE removed_at IS NULL AND merged_into_onboarding_id IS NULL
AND funding_status IN ('', 'not_funded', 'not_started', 'investor_reports_sent', 'partially_funded', 'overfunded')
AND funded_amount_cents > 0 AND COALESCE(accepted_amount_cents, commitment_amount_cents, requested_amount_cents, 0) > 0
AND funding_status IS DISTINCT FROM CASE WHEN funded_amount_cents = COALESCE(accepted_amount_cents, commitment_amount_cents, requested_amount_cents) THEN 'funded' WHEN funded_amount_cents > COALESCE(accepted_amount_cents, commitment_amount_cents, requested_amount_cents) THEN 'overfunded' ELSE 'partially_funded' END;