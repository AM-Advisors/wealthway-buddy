CREATE TABLE public.signed_agreement_amounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id uuid NOT NULL,
  onboarding_id uuid NOT NULL REFERENCES public.investor_onboardings(id),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  found_in text NOT NULL CHECK (length(btrim(found_in)) BETWEEN 2 AND 500),
  reason text,
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX signed_agreement_amounts_onboarding_idx ON public.signed_agreement_amounts (onboarding_id, created_at DESC);
CREATE INDEX signed_agreement_amounts_offering_idx ON public.signed_agreement_amounts (offering_id);
GRANT ALL ON public.signed_agreement_amounts TO service_role;
ALTER TABLE public.signed_agreement_amounts ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.block_signed_agreement_amount_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'Recorded agreement amounts are kept as history. Add a corrected entry instead.';
END;
$$;
CREATE TRIGGER signed_agreement_amounts_append_only
  BEFORE UPDATE OR DELETE ON public.signed_agreement_amounts
  FOR EACH ROW EXECUTE FUNCTION public.block_signed_agreement_amount_mutation();