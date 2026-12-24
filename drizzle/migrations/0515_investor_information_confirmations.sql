CREATE TABLE public.investor_information_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id uuid NOT NULL,
  onboarding_id uuid NOT NULL,
  reason text NOT NULL DEFAULT 'upcoming_distribution',
  requested_by uuid NOT NULL,
  requested_role text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  requested_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_emailed_at timestamptz,
  email_outcome text,
  email_count integer NOT NULL DEFAULT 0,
  confirmed_at timestamptz,
  confirmed_by uuid,
  confirmed_snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX investor_information_confirmations_offering_idx ON public.investor_information_confirmations (offering_id, requested_at DESC);
CREATE INDEX investor_information_confirmations_onboarding_idx ON public.investor_information_confirmations (onboarding_id, requested_at DESC);
CREATE UNIQUE INDEX investor_information_confirmations_one_open ON public.investor_information_confirmations (onboarding_id) WHERE confirmed_at IS NULL;

REVOKE ALL ON public.investor_information_confirmations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.investor_information_confirmations TO service_role;
ALTER TABLE public.investor_information_confirmations ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.protect_investor_information_confirmation() RETURNS trigger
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
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER protect_investor_information_confirmation
  BEFORE UPDATE OR DELETE ON public.investor_information_confirmations
  FOR EACH ROW EXECUTE FUNCTION public.protect_investor_information_confirmation();