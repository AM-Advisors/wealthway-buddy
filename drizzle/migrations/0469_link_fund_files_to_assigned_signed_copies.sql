ALTER TABLE public.prior_signed_documents
  ADD COLUMN source_fund_file_id uuid REFERENCES public.fund_files(id);

COMMENT ON COLUMN public.prior_signed_documents.source_fund_file_id IS 'Original fund Documents file copied into this investor signed-copy record.';

CREATE UNIQUE INDEX prior_signed_documents_source_fund_file_unique
  ON public.prior_signed_documents (source_fund_file_id)
  WHERE source_fund_file_id IS NOT NULL;

CREATE INDEX prior_signed_documents_source_fund_file_idx
  ON public.prior_signed_documents (source_fund_file_id)
  WHERE source_fund_file_id IS NOT NULL;