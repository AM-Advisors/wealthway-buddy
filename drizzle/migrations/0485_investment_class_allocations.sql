CREATE TABLE public.investment_class_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  onboarding_id uuid NOT NULL REFERENCES public.investor_onboardings(id),
  offering_id uuid NOT NULL REFERENCES public.offerings(id),
  class_key text NOT NULL CHECK (length(class_key) BETWEEN 1 AND 60),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  recorded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by uuid
);
GRANT ALL ON public.investment_class_allocations TO service_role;
ALTER TABLE public.investment_class_allocations ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX investment_class_allocations_one_live ON public.investment_class_allocations (onboarding_id, class_key) WHERE ended_at IS NULL;
CREATE INDEX investment_class_allocations_offering_idx ON public.investment_class_allocations (offering_id) WHERE ended_at IS NULL;

-- Replaces the live split in one transaction; earlier rows stay as ended history.
CREATE OR REPLACE FUNCTION public.set_investment_class_split(_onboarding uuid, _parts jsonb, _actor uuid, _reason text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _offering uuid;
  _n integer := COALESCE(jsonb_array_length(_parts), 0);
BEGIN
  IF _actor IS NULL OR length(btrim(COALESCE(_reason, ''))) = 0 THEN RAISE EXCEPTION 'A reason and a recording person are required.'; END IF;
  IF _n = 1 THEN RAISE EXCEPTION 'A split needs at least two classes.'; END IF;
  IF (SELECT count(DISTINCT p->>'classKey') FROM jsonb_array_elements(_parts) p) <> _n THEN RAISE EXCEPTION 'Each class may appear only once.'; END IF;
  SELECT offering_id INTO _offering FROM public.investor_onboardings WHERE id = _onboarding FOR UPDATE;
  IF _offering IS NULL THEN RAISE EXCEPTION 'Investment not found.'; END IF;
  UPDATE public.investment_class_allocations SET ended_at = now(), ended_by = _actor WHERE onboarding_id = _onboarding AND ended_at IS NULL;
  INSERT INTO public.investment_class_allocations (onboarding_id, offering_id, class_key, amount_cents, reason, recorded_by)
  SELECT _onboarding, _offering, p->>'classKey', (p->>'amountCents')::bigint, btrim(_reason), _actor FROM jsonb_array_elements(_parts) p;
  RETURN _n;
END;
$$;
REVOKE ALL ON FUNCTION public.set_investment_class_split(uuid, jsonb, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_investment_class_split(uuid, jsonb, uuid, text) TO service_role;