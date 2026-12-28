ALTER TABLE public.investor_payment_instructions ALTER COLUMN investor_user_id DROP NOT NULL;
ALTER TABLE public.payment_instruction_changes ALTER COLUMN investor_user_id DROP NOT NULL;
ALTER TABLE public.investor_payment_instructions ADD CONSTRAINT investor_payment_instructions_owner_present CHECK (investor_user_id IS NOT NULL OR (investment_profile_id IS NOT NULL AND offering_id IS NOT NULL));
ALTER TABLE public.payment_instruction_changes ADD CONSTRAINT payment_instruction_changes_owner_present CHECK (investor_user_id IS NOT NULL OR (investment_profile_id IS NOT NULL AND offering_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS investor_payment_instructions_profile_idx ON public.investor_payment_instructions (investment_profile_id, offering_id, status);