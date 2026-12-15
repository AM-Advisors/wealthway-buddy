CREATE UNIQUE INDEX IF NOT EXISTS investor_onboarding_events_one_receipt_removal
  ON public.investor_onboarding_events (subject_id)
  WHERE event = 'manual_receipt_removed';

CREATE OR REPLACE FUNCTION public.remove_manual_receipt(
  _actor uuid, _onboarding uuid, _receipt_event uuid, _reason text,
  _before bigint, _new_total bigint, _funding_status text, _stage text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE r public.investor_onboardings%ROWTYPE; receipt public.investor_onboarding_events%ROWTYPE; amount bigint;
BEGIN
  IF _actor IS NULL OR length(trim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'A reason is required'; END IF;
  SELECT * INTO r FROM public.investor_onboardings WHERE id = _onboarding FOR UPDATE;
  IF NOT FOUND OR r.removed_at IS NOT NULL OR r.stage IN ('closed', 'declined', 'cancelled') THEN RAISE EXCEPTION 'Investment unavailable'; END IF;
  IF coalesce(r.funded_amount_cents, 0) <> _before THEN RAISE EXCEPTION 'Received amount changed'; END IF;
  SELECT * INTO receipt FROM public.investor_onboarding_events
    WHERE id = _receipt_event AND onboarding_id = _onboarding AND event = 'manual_receipt_recorded';
  IF NOT FOUND THEN RAISE EXCEPTION 'Receipt not found'; END IF;
  amount := coalesce((receipt.detail->>'amountCents')::bigint, 0);
  IF amount <= 0 OR _before - amount <> _new_total OR _new_total < 0 THEN RAISE EXCEPTION 'Received amount changed'; END IF;
  IF EXISTS (SELECT 1 FROM public.investor_onboarding_events WHERE event = 'manual_receipt_removed' AND subject_id = _receipt_event) THEN RAISE EXCEPTION 'Receipt already removed'; END IF;
  IF EXISTS (SELECT 1 FROM public.investor_onboarding_events WHERE onboarding_id = _onboarding AND event = 'bank_transaction_matched' AND detail->>'confirmsManualReceiptId' = _receipt_event::text) THEN RAISE EXCEPTION 'Receipt confirmed by the bank'; END IF;
  INSERT INTO public.investor_onboarding_events (onboarding_id, offering_id, event, from_status, to_status, subject_table, subject_id, detail, actor_user_id, actor_role)
  VALUES (_onboarding, r.offering_id, 'manual_receipt_removed', r.funding_status, _funding_status, 'investor_onboarding_events', _receipt_event,
    jsonb_build_object('amountCents', amount, 'reason', trim(_reason), 'reference', receipt.detail->>'reference', 'receivedBeforeCents', _before, 'receivedAfterCents', _new_total, 'stageBefore', r.stage),
    _actor, 'harmonious');
  UPDATE public.investor_onboardings
    SET funded_amount_cents = _new_total, funding_status = _funding_status, stage = coalesce(_stage, stage), last_activity_at = now()
    WHERE id = _onboarding;
  RETURN jsonb_build_object('fundedAmountCents', _new_total, 'fundingStatus', _funding_status, 'removedCents', amount);
END $function$;

REVOKE ALL ON FUNCTION public.remove_manual_receipt(uuid, uuid, uuid, text, bigint, bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_manual_receipt(uuid, uuid, uuid, text, bigint, bigint, text, text) TO service_role;