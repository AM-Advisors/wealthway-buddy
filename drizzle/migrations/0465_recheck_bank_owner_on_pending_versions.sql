UPDATE private.offering_bank_instruction_versions v
SET ownership_review = 'not_needed'
FROM public.offerings o
WHERE o.id = v.offering_id
  AND v.status = 'pending_verification'
  AND v.ownership_review = 'review_required'
  AND public.bank_account_owner_matches(v.details->>'account_name', o.legal_entity_name);