ALTER TABLE public.offerings ADD COLUMN IF NOT EXISTS didit_kyb_workflow_id text;
COMMENT ON COLUMN public.offerings.didit_kyb_workflow_id IS 'Optional company-check workflow for this fund; the platform default is used when empty.';

CREATE TABLE public.entity_check_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.investment_profiles(id),
  onboarding_id uuid REFERENCES public.investor_onboardings(id),
  offering_id uuid,
  method text NOT NULL CHECK (method IN ('lookup','link','attached')),
  status text NOT NULL CHECK (status IN ('queued','candidates','pending','resolved','no_match','sending','sent','in_progress','in_review','finished','declined','expired','failed')),
  provider_ref text,
  provider_status text,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  candidates jsonb,
  sent_to text,
  link_url text,
  last_sent_at timestamptz,
  note text,
  started_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX entity_check_results_profile_idx ON public.entity_check_results (profile_id, created_at DESC);
CREATE INDEX entity_check_results_onboarding_idx ON public.entity_check_results (onboarding_id);
CREATE INDEX entity_check_results_queue_idx ON public.entity_check_results (created_at) WHERE status = 'queued';
CREATE UNIQUE INDEX entity_check_results_provider_ref_key ON public.entity_check_results (provider_ref) WHERE provider_ref IS NOT NULL;

REVOKE ALL ON public.entity_check_results FROM anon, authenticated;
GRANT ALL ON public.entity_check_results TO service_role;
ALTER TABLE public.entity_check_results ENABLE ROW LEVEL SECURITY;

-- Results are history: a check may progress, but it is never removed.
CREATE OR REPLACE FUNCTION public.entity_check_results_no_delete() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'Company check results are kept as history and cannot be deleted.';
END $$;
CREATE TRIGGER entity_check_results_no_delete BEFORE DELETE ON public.entity_check_results
FOR EACH ROW EXECUTE FUNCTION public.entity_check_results_no_delete();