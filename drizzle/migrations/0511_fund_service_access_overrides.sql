CREATE TABLE public.fund_service_access_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id uuid NOT NULL REFERENCES public.offerings(id),
  area text NOT NULL CHECK (area IN ('taxes','financial_statements')),
  is_open boolean NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 5),
  actor_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fund_service_access_overrides_fund_idx ON public.fund_service_access_overrides (offering_id, area, created_at DESC);
GRANT ALL ON public.fund_service_access_overrides TO service_role;
ALTER TABLE public.fund_service_access_overrides ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.block_fund_service_access_override_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN RAISE EXCEPTION 'Fund service access history is append-only'; END $$;

CREATE TRIGGER fund_service_access_overrides_append_only
BEFORE UPDATE OR DELETE ON public.fund_service_access_overrides
FOR EACH ROW EXECUTE FUNCTION public.block_fund_service_access_override_mutation();