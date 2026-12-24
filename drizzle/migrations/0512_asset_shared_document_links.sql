CREATE TABLE public.portfolio_asset_document_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.portfolio_assets(id) ON DELETE RESTRICT,
  offering_id uuid NOT NULL REFERENCES public.offerings(id) ON DELETE RESTRICT,
  kind public.valuation_evidence_kind NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  document_date date,
  period_label text,
  url text NOT NULL CHECK (char_length(url) <= 2000 AND url ~ '^https://'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  supersedes_id uuid REFERENCES public.portfolio_asset_document_links(id) ON DELETE RESTRICT,
  superseded_at timestamptz,
  withdrawn_at timestamptz,
  withdrawn_by uuid,
  withdrawn_reason text,
  added_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX portfolio_asset_document_links_asset_idx ON public.portfolio_asset_document_links (asset_id, created_at DESC);
CREATE INDEX portfolio_asset_document_links_offering_idx ON public.portfolio_asset_document_links (offering_id);
CREATE UNIQUE INDEX portfolio_asset_document_links_one_replacement ON public.portfolio_asset_document_links (supersedes_id) WHERE supersedes_id IS NOT NULL;

GRANT ALL ON public.portfolio_asset_document_links TO service_role;
ALTER TABLE public.portfolio_asset_document_links ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.protect_asset_document_link()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF tg_op = 'DELETE' THEN
    RAISE EXCEPTION 'Asset document links are kept; withdraw or replace instead.';
  END IF;
  IF (to_jsonb(new) - 'superseded_at' - 'withdrawn_at' - 'withdrawn_by' - 'withdrawn_reason')
     IS DISTINCT FROM
     (to_jsonb(old) - 'superseded_at' - 'withdrawn_at' - 'withdrawn_by' - 'withdrawn_reason') THEN
    RAISE EXCEPTION 'A filed asset document link cannot be rewritten; add a replacement instead.';
  END IF;
  IF old.superseded_at IS NOT NULL AND new.superseded_at IS DISTINCT FROM old.superseded_at THEN
    RAISE EXCEPTION 'This document link was already replaced.';
  END IF;
  IF old.withdrawn_at IS NOT NULL AND (new.withdrawn_at, new.withdrawn_by, new.withdrawn_reason) IS DISTINCT FROM (old.withdrawn_at, old.withdrawn_by, old.withdrawn_reason) THEN
    RAISE EXCEPTION 'This document link was already withdrawn.';
  END IF;
  IF new.withdrawn_at IS NOT NULL AND (new.withdrawn_by IS NULL OR length(btrim(coalesce(new.withdrawn_reason, ''))) = 0) THEN
    RAISE EXCEPTION 'Withdrawing a document link needs a person and a reason.';
  END IF;
  RETURN new;
END;
$$;

CREATE TRIGGER protect_asset_document_link
BEFORE UPDATE OR DELETE ON public.portfolio_asset_document_links
FOR EACH ROW EXECUTE FUNCTION public.protect_asset_document_link();