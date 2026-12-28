CREATE TABLE public.email_send_keys (
  send_key text PRIMARY KEY,
  template text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.email_send_keys TO service_role;
ALTER TABLE public.email_send_keys ENABLE ROW LEVEL SECURITY;