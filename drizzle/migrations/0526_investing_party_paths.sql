ALTER TABLE public.investment_profiles
  ADD COLUMN IF NOT EXISTS couple_mode text CHECK (couple_mode IN ('both','one_acts')),
  ADD COLUMN IF NOT EXISTS responsible_person_id uuid,
  ADD COLUMN IF NOT EXISTS trust_registered boolean,
  ADD COLUMN IF NOT EXISTS type_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS type_confirmed_by uuid,
  ADD COLUMN IF NOT EXISTS needs_type_confirmation boolean NOT NULL DEFAULT false;

CREATE TABLE public.joint_account_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.investment_profiles(id),
  onboarding_id uuid REFERENCES public.investor_onboardings(id),
  consenting_person_id uuid NOT NULL,
  responsible_person_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  sent_to text,
  last_sent_at timestamptz,
  expires_at timestamptz NOT NULL,
  consent_text text NOT NULL,
  typed_name text,
  signed_at timestamptz,
  signed_ip text,
  withdrawn_at timestamptz,
  requested_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX joint_account_consents_profile_idx ON public.joint_account_consents (profile_id, created_at DESC);
CREATE INDEX joint_account_consents_onboarding_idx ON public.joint_account_consents (onboarding_id);
REVOKE ALL ON public.joint_account_consents FROM anon, authenticated;
GRANT ALL ON public.joint_account_consents TO service_role;
ALTER TABLE public.joint_account_consents ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.joint_account_consents_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Couple consents are kept permanently'; END IF;
  IF OLD.signed_at IS NOT NULL AND (NEW.signed_at IS DISTINCT FROM OLD.signed_at OR NEW.typed_name IS DISTINCT FROM OLD.typed_name
     OR NEW.consent_text IS DISTINCT FROM OLD.consent_text OR NEW.consenting_person_id IS DISTINCT FROM OLD.consenting_person_id
     OR NEW.responsible_person_id IS DISTINCT FROM OLD.responsible_person_id OR NEW.profile_id IS DISTINCT FROM OLD.profile_id) THEN
    RAISE EXCEPTION 'A signed couple consent cannot be changed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER joint_account_consents_guard BEFORE UPDATE OR DELETE ON public.joint_account_consents
  FOR EACH ROW EXECUTE FUNCTION public.joint_account_consents_guard();