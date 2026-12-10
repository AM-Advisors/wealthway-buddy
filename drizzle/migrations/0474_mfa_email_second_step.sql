CREATE TABLE public.mfa_email_sessions (
  session_id text PRIMARY KEY,
  user_id uuid NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX mfa_email_sessions_user_idx ON public.mfa_email_sessions(user_id);
ALTER TABLE public.mfa_email_sessions ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.mfa_method_preferences (
  user_id uuid PRIMARY KEY,
  method text NOT NULL CHECK (method IN ('totp','email')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.mfa_method_preferences ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.mfa_email_sessions, public.mfa_method_preferences TO service_role;