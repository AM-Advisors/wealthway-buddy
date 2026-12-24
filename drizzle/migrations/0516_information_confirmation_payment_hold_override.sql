ALTER TABLE public.investor_information_confirmations
  ADD COLUMN hold_overridden_at timestamptz,
  ADD COLUMN hold_overridden_by uuid,
  ADD COLUMN hold_override_reason text;

CREATE OR REPLACE FUNCTION public.protect_investor_information_confirmation() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Information confirmation requests are kept and cannot be deleted.';
  END IF;
  IF OLD.confirmed_at IS NOT NULL THEN
    RAISE EXCEPTION 'A confirmed information request cannot be changed.';
  END IF;
  IF NEW.offering_id <> OLD.offering_id OR NEW.onboarding_id <> OLD.onboarding_id
     OR NEW.requested_by <> OLD.requested_by OR NEW.requested_at <> OLD.requested_at THEN
    RAISE EXCEPTION 'The fund, investor and requester of an information request cannot be changed.';
  END IF;
  IF NEW.confirmed_at IS NOT NULL AND (NEW.confirmed_by IS NULL OR NEW.confirmed_snapshot IS NULL) THEN
    RAISE EXCEPTION 'A confirmation needs the person confirming and the details they confirmed.';
  END IF;
  IF OLD.hold_overridden_at IS NOT NULL AND (
       NEW.hold_overridden_at IS DISTINCT FROM OLD.hold_overridden_at
       OR NEW.hold_overridden_by IS DISTINCT FROM OLD.hold_overridden_by
       OR NEW.hold_override_reason IS DISTINCT FROM OLD.hold_override_reason) THEN
    RAISE EXCEPTION 'A recorded release of the payment hold cannot be changed.';
  END IF;
  IF NEW.hold_overridden_at IS NOT NULL AND (NEW.hold_overridden_by IS NULL OR length(btrim(coalesce(NEW.hold_override_reason, ''))) < 10) THEN
    RAISE EXCEPTION 'Releasing the payment hold needs the person releasing it and a written reason.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;