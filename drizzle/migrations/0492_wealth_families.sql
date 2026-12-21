CREATE TABLE public.wealth_families (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  lead_user_id uuid NOT NULL,
  created_by uuid NOT NULL,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.wealth_families TO service_role;
ALTER TABLE public.wealth_families ENABLE ROW LEVEL SECURITY;
CREATE INDEX wealth_families_lead_idx ON public.wealth_families (lead_user_id);

CREATE TABLE public.wealth_family_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES public.wealth_families(id) ON DELETE CASCADE,
  user_id uuid,
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 160),
  relationship text NOT NULL CHECK (relationship IN ('self','spouse','partner','child','parent','other')),
  email text,
  status text NOT NULL CHECK (status IN ('active','invited','listed','declined','left')),
  sharing text NOT NULL DEFAULT 'nothing' CHECK (sharing IN ('nothing','totals','everything')),
  lead_may_edit boolean NOT NULL DEFAULT false,
  added_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.wealth_family_members TO service_role;
ALTER TABLE public.wealth_family_members ENABLE ROW LEVEL SECURITY;
CREATE INDEX wealth_family_members_family_idx ON public.wealth_family_members (family_id);
CREATE INDEX wealth_family_members_user_idx ON public.wealth_family_members (user_id);
CREATE INDEX wealth_family_members_email_idx ON public.wealth_family_members (lower(email));
CREATE UNIQUE INDEX wealth_family_members_one_open_seat ON public.wealth_family_members (family_id, user_id) WHERE user_id IS NOT NULL AND status IN ('active','invited');

CREATE TABLE public.wealth_family_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES public.wealth_families(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL,
  action text NOT NULL,
  member_id uuid,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.wealth_family_events TO service_role;
ALTER TABLE public.wealth_family_events ENABLE ROW LEVEL SECURITY;
CREATE INDEX wealth_family_events_family_idx ON public.wealth_family_events (family_id, created_at);

CREATE OR REPLACE FUNCTION public.block_wealth_family_event_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  RAISE EXCEPTION 'Family history entries cannot be changed or removed.';
END $$;
CREATE TRIGGER wealth_family_events_no_change BEFORE UPDATE OR DELETE ON public.wealth_family_events FOR EACH ROW EXECUTE FUNCTION public.block_wealth_family_event_mutation();