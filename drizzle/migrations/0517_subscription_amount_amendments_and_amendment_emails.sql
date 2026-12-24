CREATE TABLE public.subscription_amount_amendments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id uuid NOT NULL,
  onboarding_id uuid NOT NULL,
  agreements jsonb NOT NULL CHECK (jsonb_typeof(agreements) = 'array' AND jsonb_array_length(agreements) >= 1 AND jsonb_array_length(agreements) <= 100),
  signed_amount_cents bigint NOT NULL CHECK (signed_amount_cents > 0),
  new_amount_cents bigint NOT NULL CHECK (new_amount_cents > 0),
  reason text NOT NULL,
  amendment_text text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'signed', 'cancelled')),
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  signed_by uuid,
  signer_name text,
  signed_at timestamptz,
  signature jsonb,
  cancelled_by uuid,
  cancelled_at timestamptz,
  cancellation_reason text,
  CHECK (new_amount_cents <> signed_amount_cents)
);
CREATE INDEX subscription_amount_amendments_offering_idx ON public.subscription_amount_amendments (offering_id);
CREATE INDEX subscription_amount_amendments_investment_idx ON public.subscription_amount_amendments (onboarding_id, requested_at DESC, id);
CREATE UNIQUE INDEX subscription_amount_amendments_one_open_idx ON public.subscription_amount_amendments (onboarding_id) WHERE status = 'open';
GRANT ALL ON public.subscription_amount_amendments TO service_role;
ALTER TABLE public.subscription_amount_amendments ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.subscription_amount_amendments IS 'Separate signed amendment of the subscription amount. Server-only: reached through checked server functions, never directly.';

CREATE TABLE public.subscription_amendment_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amendment_kind text NOT NULL CHECK (amendment_kind IN ('date', 'party', 'amount')),
  amendment_id uuid NOT NULL,
  offering_id uuid NOT NULL,
  onboarding_id uuid NOT NULL,
  signer_key text NOT NULL,
  recipient_email text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('sent', 'failed', 'suppressed')),
  note text,
  sent_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subscription_amendment_emails_amendment_idx ON public.subscription_amendment_emails (amendment_kind, amendment_id, created_at DESC);
CREATE INDEX subscription_amendment_emails_investment_idx ON public.subscription_amendment_emails (onboarding_id);
CREATE INDEX subscription_amendment_emails_offering_idx ON public.subscription_amendment_emails (offering_id);
GRANT ALL ON public.subscription_amendment_emails TO service_role;
ALTER TABLE public.subscription_amendment_emails ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.subscription_amendment_emails IS 'Append-only log of amendment signature-request emails. Server-only.';