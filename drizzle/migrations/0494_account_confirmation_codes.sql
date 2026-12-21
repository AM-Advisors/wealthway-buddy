CREATE TABLE public.account_confirmation_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  email text NOT NULL,
  code_hash text NOT NULL,
  issued_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX account_confirmation_codes_email_idx ON public.account_confirmation_codes (email, created_at DESC);
CREATE INDEX account_confirmation_codes_user_idx ON public.account_confirmation_codes (user_id);
GRANT ALL ON public.account_confirmation_codes TO service_role;
ALTER TABLE public.account_confirmation_codes ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.account_confirmation_codes IS 'Staff-issued one-time codes read by phone to confirm a login whose confirmation email cannot be delivered. Service role only; no policies on purpose.';

-- Counts one try against the newest live code for an email and returns it, so wrong guesses are limited atomically.
CREATE FUNCTION public.claim_account_confirmation_attempt(p_email text)
RETURNS TABLE (id uuid, user_id uuid, code_hash text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.account_confirmation_codes c
     SET attempts = c.attempts + 1
   WHERE c.id = (
     SELECT x.id FROM public.account_confirmation_codes x
      WHERE x.email = lower(btrim(p_email))
        AND x.used_at IS NULL AND x.revoked_at IS NULL
        AND x.expires_at > now() AND x.attempts < 5
      ORDER BY x.created_at DESC
      LIMIT 1
      FOR UPDATE
   )
  RETURNING c.id, c.user_id, c.code_hash;
$$;
REVOKE ALL ON FUNCTION public.claim_account_confirmation_attempt(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_account_confirmation_attempt(text) TO service_role;