CREATE TABLE public.subscription_commitment_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  onboarding_id uuid NOT NULL REFERENCES public.investor_onboardings(id),
  offering_id uuid NOT NULL REFERENCES public.offerings(id),
  agreement_document_id uuid,
  agreement_title text,
  agreement_version integer,
  agreement_signed boolean NOT NULL DEFAULT false,
  previous_amount_cents bigint,
  new_amount_cents bigint NOT NULL,
  reason text,
  source text NOT NULL DEFAULT 'staff_edit',
  actor_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subscription_commitment_updates_onboarding_idx ON public.subscription_commitment_updates (onboarding_id, created_at DESC);
CREATE INDEX subscription_commitment_updates_offering_idx ON public.subscription_commitment_updates (offering_id);
GRANT ALL ON public.subscription_commitment_updates TO service_role;
ALTER TABLE public.subscription_commitment_updates ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.offering_subscription_signing_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id uuid NOT NULL REFERENCES public.offerings(id),
  previous_value text,
  new_value text NOT NULL,
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX offering_subscription_signing_events_offering_idx ON public.offering_subscription_signing_events (offering_id, changed_at DESC);
GRANT ALL ON public.offering_subscription_signing_events TO service_role;
ALTER TABLE public.offering_subscription_signing_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.block_subscription_history_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'This history is append-only.';
END $$;
CREATE TRIGGER subscription_commitment_updates_append_only BEFORE UPDATE OR DELETE ON public.subscription_commitment_updates
  FOR EACH ROW EXECUTE FUNCTION public.block_subscription_history_mutation();
CREATE TRIGGER offering_subscription_signing_events_append_only BEFORE UPDATE OR DELETE ON public.offering_subscription_signing_events
  FOR EACH ROW EXECUTE FUNCTION public.block_subscription_history_mutation();

ALTER TABLE public.offerings ADD COLUMN subscription_signing_method text
  CONSTRAINT offerings_subscription_signing_method_check CHECK (subscription_signing_method IN ('questionnaire', 'signing_window'));
ALTER TABLE public.offerings ALTER COLUMN subscription_signing_method SET DEFAULT 'questionnaire';

ALTER TABLE public.investor_onboardings ADD COLUMN subscription_fund_confirmation jsonb;