CREATE TABLE public.manager_attention_scans (
  offering_id uuid PRIMARY KEY REFERENCES public.offerings(id) ON DELETE CASCADE,
  ran_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.manager_attention_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.manager_attention_scans FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.manager_attention_scans TO service_role;
CREATE INDEX IF NOT EXISTS investor_email_sends_item_reminders ON public.investor_email_sends (offering_id, sent_at DESC) WHERE kind = 'item_reminder';