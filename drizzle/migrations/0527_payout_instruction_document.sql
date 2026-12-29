ALTER TABLE public.investor_payment_instructions
  ADD COLUMN IF NOT EXISTS instruction_document_path text,
  ADD COLUMN IF NOT EXISTS instruction_document_name text,
  ADD COLUMN IF NOT EXISTS instruction_document_uploaded_at timestamptz;