ALTER TABLE public.distribution_batches
  ADD COLUMN IF NOT EXISTS payout_timing text,
  ADD COLUMN IF NOT EXISTS payout_dates date[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS payout_timing_note text;

ALTER TABLE public.distribution_batches
  ADD CONSTRAINT distribution_batches_payout_timing_check
  CHECK (payout_timing IS NULL OR payout_timing IN ('as_ready', 'set_dates', 'other'));

COMMENT ON COLUMN public.distribution_batches.payout_timing IS 'Manager''s chosen payment timing: as_ready, set_dates or other. Informational schedule only; never moves money.';