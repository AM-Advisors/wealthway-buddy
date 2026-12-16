ALTER TYPE public.valuation_evidence_kind ADD VALUE IF NOT EXISTS 'pitch_deck';
ALTER TYPE public.valuation_evidence_kind ADD VALUE IF NOT EXISTS 'tax_document';
ALTER TYPE public.valuation_evidence_kind ADD VALUE IF NOT EXISTS 'due_diligence';
ALTER TYPE public.valuation_evidence_kind ADD VALUE IF NOT EXISTS 'investor_update';
ALTER TYPE public.valuation_evidence_kind ADD VALUE IF NOT EXISTS 'ownership_confirmation';
ALTER TYPE public.valuation_evidence_kind ADD VALUE IF NOT EXISTS 'certificate';
ALTER TYPE public.valuation_evidence_kind ADD VALUE IF NOT EXISTS 'ppm';
ALTER TYPE public.valuation_evidence_kind ADD VALUE IF NOT EXISTS 'valuation_report';
ALTER TYPE public.valuation_evidence_kind ADD VALUE IF NOT EXISTS 'performance_report';

CREATE TABLE public.portfolio_asset_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.portfolio_assets(id) ON DELETE RESTRICT,
  offering_id uuid NOT NULL REFERENCES public.offerings(id) ON DELETE RESTRICT,
  kind public.valuation_evidence_kind NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  document_date date,
  period_label text,
  storage_bucket text NOT NULL DEFAULT 'valuation-evidence',
  storage_path text NOT NULL UNIQUE,
  content_hash text NOT NULL,
  file_name text NOT NULL,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL,
  version integer NOT NULL DEFAULT 1,
  supersedes_id uuid REFERENCES public.portfolio_asset_documents(id) ON DELETE RESTRICT,
  superseded_at timestamptz,
  withdrawn_at timestamptz,
  withdrawn_by uuid,
  withdrawn_reason text,
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX portfolio_asset_documents_asset_idx ON public.portfolio_asset_documents (asset_id, created_at DESC);
CREATE INDEX portfolio_asset_documents_offering_idx ON public.portfolio_asset_documents (offering_id);
CREATE UNIQUE INDEX portfolio_asset_documents_one_replacement ON public.portfolio_asset_documents (supersedes_id) WHERE supersedes_id IS NOT NULL;

GRANT ALL ON public.portfolio_asset_documents TO service_role;
ALTER TABLE public.portfolio_asset_documents ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.protect_asset_document()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF tg_op = 'DELETE' THEN
    RAISE EXCEPTION 'Asset documents are kept; withdraw or replace instead.';
  END IF;
  IF (to_jsonb(new) - 'superseded_at' - 'withdrawn_at' - 'withdrawn_by' - 'withdrawn_reason')
     IS DISTINCT FROM
     (to_jsonb(old) - 'superseded_at' - 'withdrawn_at' - 'withdrawn_by' - 'withdrawn_reason') THEN
    RAISE EXCEPTION 'A filed asset document cannot be rewritten; add a replacement instead.';
  END IF;
  IF old.superseded_at IS NOT NULL AND new.superseded_at IS DISTINCT FROM old.superseded_at THEN
    RAISE EXCEPTION 'This document was already replaced.';
  END IF;
  IF old.withdrawn_at IS NOT NULL AND (new.withdrawn_at, new.withdrawn_by, new.withdrawn_reason) IS DISTINCT FROM (old.withdrawn_at, old.withdrawn_by, old.withdrawn_reason) THEN
    RAISE EXCEPTION 'This document was already withdrawn.';
  END IF;
  IF new.withdrawn_at IS NOT NULL AND (new.withdrawn_by IS NULL OR length(btrim(coalesce(new.withdrawn_reason, ''))) = 0) THEN
    RAISE EXCEPTION 'Withdrawing a document needs a person and a reason.';
  END IF;
  RETURN new;
END;
$$;

CREATE TRIGGER protect_asset_document
BEFORE UPDATE OR DELETE ON public.portfolio_asset_documents
FOR EACH ROW EXECUTE FUNCTION public.protect_asset_document();

ALTER TABLE public.valuation_evidence
  ADD COLUMN asset_document_id uuid REFERENCES public.portfolio_asset_documents(id) ON DELETE RESTRICT;
CREATE INDEX valuation_evidence_asset_document_idx ON public.valuation_evidence (asset_document_id) WHERE asset_document_id IS NOT NULL;
CREATE UNIQUE INDEX valuation_evidence_one_link_per_document ON public.valuation_evidence (valuation_id, asset_document_id) WHERE asset_document_id IS NOT NULL;