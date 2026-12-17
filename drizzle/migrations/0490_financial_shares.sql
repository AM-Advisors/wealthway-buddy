CREATE TABLE public.financial_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id uuid NOT NULL REFERENCES public.offerings(id) ON DELETE RESTRICT,
  include_statements boolean NOT NULL DEFAULT true,
  include_ledger boolean NOT NULL DEFAULT false,
  period_start date NOT NULL,
  period_end date NOT NULL,
  audiences text[] NOT NULL DEFAULT '{}',
  outside_emails text[] NOT NULL DEFAULT '{}',
  note text,
  snapshot jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','replaced','stopped','cancelled')),
  replaces_id uuid REFERENCES public.financial_shares(id),
  prepared_by uuid NOT NULL,
  prepared_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid,
  approved_at timestamptz,
  self_approved boolean NOT NULL DEFAULT false,
  stopped_by uuid,
  stopped_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start),
  CHECK (include_statements OR include_ledger)
);
CREATE INDEX financial_shares_offering_idx ON public.financial_shares (offering_id, prepared_at DESC);
CREATE INDEX financial_shares_replaces_idx ON public.financial_shares (replaces_id);
GRANT ALL ON public.financial_shares TO service_role;
ALTER TABLE public.financial_shares ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.financial_share_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_id uuid NOT NULL REFERENCES public.financial_shares(id) ON DELETE RESTRICT,
  audience text NOT NULL CHECK (audience IN ('manager','auditor','investor','outside')),
  user_id uuid,
  email text,
  display_name text,
  token_hash text UNIQUE,
  expires_at timestamptz,
  code_hash text,
  code_expires_at timestamptz,
  code_attempts integer NOT NULL DEFAULT 0,
  notified_at timestamptz,
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  open_count integer NOT NULL DEFAULT 0,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX financial_share_recipients_share_idx ON public.financial_share_recipients (share_id);
CREATE INDEX financial_share_recipients_user_idx ON public.financial_share_recipients (user_id, audience);
GRANT ALL ON public.financial_share_recipients TO service_role;
ALTER TABLE public.financial_share_recipients ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.financial_share_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_id uuid NOT NULL REFERENCES public.financial_shares(id) ON DELETE RESTRICT,
  event text NOT NULL,
  actor_user_id uuid,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX financial_share_events_share_idx ON public.financial_share_events (share_id, created_at);
GRANT ALL ON public.financial_share_events TO service_role;
ALTER TABLE public.financial_share_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.protect_financial_share()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'shared financial copies are kept and cannot be deleted';
  END IF;
  IF NEW.snapshot IS DISTINCT FROM OLD.snapshot
     OR NEW.offering_id IS DISTINCT FROM OLD.offering_id
     OR NEW.period_start IS DISTINCT FROM OLD.period_start
     OR NEW.period_end IS DISTINCT FROM OLD.period_end
     OR NEW.include_statements IS DISTINCT FROM OLD.include_statements
     OR NEW.include_ledger IS DISTINCT FROM OLD.include_ledger
     OR NEW.prepared_by IS DISTINCT FROM OLD.prepared_by THEN
    RAISE EXCEPTION 'a shared financial copy is fixed; share a new copy instead';
  END IF;
  IF OLD.status <> 'pending' AND (NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
     OR NEW.audiences IS DISTINCT FROM OLD.audiences
     OR NEW.outside_emails IS DISTINCT FROM OLD.outside_emails) THEN
    RAISE EXCEPTION 'an approved shared copy cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER financial_shares_protect BEFORE UPDATE OR DELETE ON public.financial_shares
  FOR EACH ROW EXECUTE FUNCTION public.protect_financial_share();

CREATE OR REPLACE FUNCTION public.block_financial_share_event_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'financial share history is append-only';
END;
$$;
CREATE TRIGGER financial_share_events_append_only BEFORE UPDATE OR DELETE ON public.financial_share_events
  FOR EACH ROW EXECUTE FUNCTION public.block_financial_share_event_mutation();