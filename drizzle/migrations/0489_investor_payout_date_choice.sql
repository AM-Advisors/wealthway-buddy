ALTER TABLE public.distribution_batches
  ADD COLUMN IF NOT EXISTS investors_choose_date boolean NOT NULL DEFAULT true;

ALTER TABLE public.distribution_lines
  ADD COLUMN IF NOT EXISTS payout_date_choice date,
  ADD COLUMN IF NOT EXISTS payout_date_chosen_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_date_chosen_by uuid;

COMMENT ON COLUMN public.distribution_lines.payout_date_choice IS 'Which of the fund''s set payment dates this investor is planned for. A plan only; never moves money.';