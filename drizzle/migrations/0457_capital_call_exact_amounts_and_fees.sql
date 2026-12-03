ALTER TABLE public.capital_calls
  ADD COLUMN IF NOT EXISTS fees jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS total_fees_cents bigint NOT NULL DEFAULT 0;
ALTER TABLE public.capital_call_lines
  ADD COLUMN IF NOT EXISTS participating boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS fee_cents bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fee_detail jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS total_due_cents bigint;
UPDATE public.capital_call_lines SET total_due_cents = called_cents WHERE total_due_cents IS NULL;