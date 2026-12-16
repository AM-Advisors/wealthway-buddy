ALTER TABLE public.offerings
  ADD COLUMN class_signing_mode text
  CONSTRAINT offerings_class_signing_mode_check CHECK (class_signing_mode IN ('per_class', 'overall'));
COMMENT ON COLUMN public.offerings.class_signing_mode IS 'How an investor in several classes signs: per_class = one agreement per class; overall or null = one agreement for the whole investment with class amounts assigned.';

CREATE TABLE public.offering_class_signing_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id uuid NOT NULL REFERENCES public.offerings(id),
  previous_value text,
  new_value text NOT NULL,
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX offering_class_signing_events_offering_idx ON public.offering_class_signing_events (offering_id, changed_at DESC);
GRANT ALL ON public.offering_class_signing_events TO service_role;
ALTER TABLE public.offering_class_signing_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.investment_class_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  onboarding_id uuid NOT NULL REFERENCES public.investor_onboardings(id),
  offering_id uuid NOT NULL REFERENCES public.offerings(id),
  class_key text NOT NULL,
  class_name text NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  agreement_document_id uuid,
  agreement_title text NOT NULL,
  agreement_version integer,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'signed', 'withdrawn', 'replaced')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  sent_by uuid,
  email_delivered boolean,
  signer_name text,
  signed_at timestamptz,
  signed_by_user_id uuid,
  signer_statement text,
  fund_signer_name text,
  fund_signed_at timestamptz,
  fund_signed_by uuid,
  fund_signer_role text,
  fund_statement text,
  ended_at timestamptz,
  ended_by uuid,
  ended_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT investment_class_agreements_signed_check CHECK ((status IN ('signed', 'replaced')) = (signed_at IS NOT NULL) OR status = 'replaced'),
  CONSTRAINT investment_class_agreements_signer_check CHECK (signed_at IS NULL OR (signer_name IS NOT NULL AND signed_by_user_id IS NOT NULL))
);
CREATE UNIQUE INDEX investment_class_agreements_live_idx ON public.investment_class_agreements (onboarding_id, class_key) WHERE status IN ('sent', 'signed');
CREATE INDEX investment_class_agreements_onboarding_idx ON public.investment_class_agreements (onboarding_id, created_at);
CREATE INDEX investment_class_agreements_offering_idx ON public.investment_class_agreements (offering_id);
GRANT ALL ON public.investment_class_agreements TO service_role;
ALTER TABLE public.investment_class_agreements ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.protect_class_agreement() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Class agreements are kept as history and cannot be deleted.';
  END IF;
  IF NEW.onboarding_id <> OLD.onboarding_id OR NEW.offering_id <> OLD.offering_id OR NEW.class_key <> OLD.class_key
     OR NEW.class_name <> OLD.class_name OR NEW.amount_cents <> OLD.amount_cents
     OR NEW.agreement_document_id IS DISTINCT FROM OLD.agreement_document_id
     OR NEW.agreement_title <> OLD.agreement_title OR NEW.agreement_version IS DISTINCT FROM OLD.agreement_version THEN
    RAISE EXCEPTION 'The class, amount and agreement of a class agreement cannot be changed. Send a new one instead.';
  END IF;
  IF OLD.signed_at IS NOT NULL AND (NEW.signed_at IS DISTINCT FROM OLD.signed_at OR NEW.signer_name IS DISTINCT FROM OLD.signer_name
     OR NEW.signed_by_user_id IS DISTINCT FROM OLD.signed_by_user_id OR NEW.signer_statement IS DISTINCT FROM OLD.signer_statement) THEN
    RAISE EXCEPTION 'An investor signature cannot be changed.';
  END IF;
  IF OLD.fund_signed_at IS NOT NULL AND (NEW.fund_signed_at IS DISTINCT FROM OLD.fund_signed_at OR NEW.fund_signer_name IS DISTINCT FROM OLD.fund_signer_name
     OR NEW.fund_signed_by IS DISTINCT FROM OLD.fund_signed_by OR NEW.fund_signer_role IS DISTINCT FROM OLD.fund_signer_role
     OR NEW.fund_statement IS DISTINCT FROM OLD.fund_statement) THEN
    RAISE EXCEPTION 'A fund signature cannot be changed.';
  END IF;
  IF NEW.fund_signed_at IS NOT NULL AND NEW.signed_at IS NULL THEN
    RAISE EXCEPTION 'The fund signs after the investor.';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'sent' AND NEW.status IN ('signed', 'withdrawn'))
    OR (OLD.status = 'signed' AND NEW.status = 'replaced')) THEN
    RAISE EXCEPTION 'That change of status is not allowed for a class agreement.';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER protect_class_agreement BEFORE UPDATE OR DELETE ON public.investment_class_agreements
  FOR EACH ROW EXECUTE FUNCTION public.protect_class_agreement();