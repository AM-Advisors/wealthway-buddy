CREATE TABLE public.membership_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id uuid NOT NULL REFERENCES public.offerings(id) ON DELETE RESTRICT,
  from_onboarding_id uuid NOT NULL REFERENCES public.investor_onboardings(id) ON DELETE RESTRICT,
  to_onboarding_id uuid REFERENCES public.investor_onboardings(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('full','partial')),
  commitment_cents bigint NOT NULL CHECK (commitment_cents > 0),
  funded_cents bigint NOT NULL DEFAULT 0 CHECK (funded_cents >= 0),
  effective_date date NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 3),
  recipient_source text NOT NULL CHECK (recipient_source IN ('existing','new')),
  details_mode text CHECK (details_mode IN ('saved','edited','entered','restart')),
  recipient_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  invitation_sent boolean,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','completed','cancelled')),
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  self_approved boolean NOT NULL DEFAULT false,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  CHECK (to_onboarding_id IS NULL OR to_onboarding_id <> from_onboarding_id)
);
CREATE INDEX membership_transfers_offering_idx ON public.membership_transfers (offering_id, requested_at DESC);
CREATE INDEX membership_transfers_from_idx ON public.membership_transfers (from_onboarding_id);
CREATE INDEX membership_transfers_to_idx ON public.membership_transfers (to_onboarding_id);
CREATE UNIQUE INDEX membership_transfers_one_open ON public.membership_transfers (from_onboarding_id) WHERE status = 'requested';
GRANT SELECT ON public.membership_transfers TO authenticated;
GRANT ALL ON public.membership_transfers TO service_role;
ALTER TABLE public.membership_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff and fund managers read membership transfers" ON public.membership_transfers
  FOR SELECT TO authenticated USING (public.is_any_staff() OR private.manages_offering(offering_id));

CREATE TABLE public.signature_update_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offering_id uuid NOT NULL REFERENCES public.offerings(id) ON DELETE RESTRICT,
  onboarding_id uuid NOT NULL REFERENCES public.investor_onboardings(id) ON DELETE RESTRICT,
  offering_document_id uuid NOT NULL REFERENCES public.offering_documents(id) ON DELETE RESTRICT,
  document_title text NOT NULL,
  document_version integer,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 3),
  details_mode text NOT NULL CHECK (details_mode IN ('saved','edited','entered','restart')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','signed','cancelled')),
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  signature jsonb,
  signed_details jsonb,
  signed_at timestamptz,
  cancelled_by uuid,
  cancelled_at timestamptz,
  cancel_reason text
);
CREATE INDEX signature_update_requests_offering_idx ON public.signature_update_requests (offering_id, requested_at DESC);
CREATE INDEX signature_update_requests_onboarding_idx ON public.signature_update_requests (onboarding_id);
CREATE INDEX signature_update_requests_document_idx ON public.signature_update_requests (offering_document_id);
CREATE UNIQUE INDEX signature_update_requests_one_open ON public.signature_update_requests (onboarding_id, offering_document_id) WHERE status = 'open';
GRANT SELECT ON public.signature_update_requests TO authenticated;
GRANT ALL ON public.signature_update_requests TO service_role;
ALTER TABLE public.signature_update_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff, fund managers and the investor read signature updates" ON public.signature_update_requests
  FOR SELECT TO authenticated USING (
    public.is_any_staff() OR private.manages_offering(offering_id)
    OR EXISTS (SELECT 1 FROM public.investor_onboardings o WHERE o.id = onboarding_id AND o.investor_user_id = auth.uid())
  );

-- Finished records are history: no edits once decided, and nothing is ever deleted.
CREATE OR REPLACE FUNCTION public.block_decided_investor_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'this record is kept as history and cannot be deleted'; END IF;
  IF TG_TABLE_NAME = 'membership_transfers' THEN
    IF OLD.status <> 'requested' THEN RAISE EXCEPTION 'a finished or cancelled transfer cannot be changed'; END IF;
    IF NEW.offering_id <> OLD.offering_id OR NEW.from_onboarding_id <> OLD.from_onboarding_id OR NEW.commitment_cents <> OLD.commitment_cents
       OR NEW.funded_cents <> OLD.funded_cents OR NEW.requested_by <> OLD.requested_by
       OR (OLD.to_onboarding_id IS NOT NULL AND NEW.to_onboarding_id IS DISTINCT FROM OLD.to_onboarding_id) THEN
      RAISE EXCEPTION 'the terms of a transfer cannot be changed; cancel it and start a new one';
    END IF;
  ELSE
    IF OLD.status <> 'open' THEN RAISE EXCEPTION 'a signed or cancelled request cannot be changed'; END IF;
    IF NEW.offering_id <> OLD.offering_id OR NEW.onboarding_id <> OLD.onboarding_id OR NEW.offering_document_id <> OLD.offering_document_id
       OR NEW.requested_by <> OLD.requested_by THEN
      RAISE EXCEPTION 'a request cannot be moved to another investor or document';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER membership_transfers_history BEFORE UPDATE OR DELETE ON public.membership_transfers
  FOR EACH ROW EXECUTE FUNCTION public.block_decided_investor_change();
CREATE TRIGGER signature_update_requests_history BEFORE UPDATE OR DELETE ON public.signature_update_requests
  FOR EACH ROW EXECUTE FUNCTION public.block_decided_investor_change();

-- One approval moves the amounts between the two investors, logs both sides and closes the transfer, all together.
CREATE OR REPLACE FUNCTION public.complete_membership_transfer(_transfer uuid, _actor uuid, _actor_role text, _source text, _note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  t public.membership_transfers;
  f public.investor_onboardings;
  r public.investor_onboardings;
  f_hold bigint; r_hold bigint;
  f_commit bigint; r_commit bigint;
  f_accept bigint; r_accept bigint;
  f_funded bigint; r_funded bigint;
  f_status text; r_status text;
  outcome jsonb;
  simple text[] := ARRAY['', 'not_funded', 'not_started', 'partially_funded', 'funded', 'overfunded'];
BEGIN
  SELECT * INTO t FROM public.membership_transfers WHERE id = _transfer FOR UPDATE;
  IF NOT FOUND OR t.status <> 'requested' THEN RAISE EXCEPTION 'This transfer is no longer waiting for approval.'; END IF;
  IF t.to_onboarding_id IS NULL THEN RAISE EXCEPTION 'Add the new holder before approving this transfer.'; END IF;
  PERFORM 1 FROM public.investor_onboardings WHERE id IN (t.from_onboarding_id, t.to_onboarding_id) ORDER BY id FOR UPDATE;
  SELECT * INTO f FROM public.investor_onboardings WHERE id = t.from_onboarding_id;
  SELECT * INTO r FROM public.investor_onboardings WHERE id = t.to_onboarding_id;
  IF f.id IS NULL OR r.id IS NULL OR f.offering_id <> t.offering_id OR r.offering_id <> t.offering_id THEN
    RAISE EXCEPTION 'Both investors must be in this fund.';
  END IF;
  IF f.removed_at IS NOT NULL OR f.merged_into_onboarding_id IS NOT NULL OR r.removed_at IS NOT NULL OR r.merged_into_onboarding_id IS NOT NULL THEN
    RAISE EXCEPTION 'One of these investors is no longer active in this fund.';
  END IF;
  f_hold := COALESCE(f.commitment_amount_cents, f.requested_amount_cents, 0);
  r_hold := COALESCE(r.commitment_amount_cents, r.requested_amount_cents, 0);
  IF t.commitment_cents > f_hold THEN RAISE EXCEPTION 'The current investor now holds less than this transfer. Cancel it and start a new one.'; END IF;
  IF t.funded_cents > COALESCE(f.funded_amount_cents, 0) THEN RAISE EXCEPTION 'The current investor now has less money received than this transfer moves. Cancel it and start a new one.'; END IF;

  f_commit := f_hold - t.commitment_cents;
  r_commit := r_hold + t.commitment_cents;
  f_accept := CASE WHEN f.accepted_amount_cents IS NULL THEN NULL ELSE GREATEST(f.accepted_amount_cents - t.commitment_cents, 0) END;
  r_accept := CASE WHEN r.accepted_amount_cents IS NULL THEN NULL ELSE r.accepted_amount_cents + t.commitment_cents END;
  f_funded := COALESCE(f.funded_amount_cents, 0) - t.funded_cents;
  r_funded := COALESCE(r.funded_amount_cents, 0) + t.funded_cents;
  f_status := CASE WHEN NOT (f.funding_status = ANY (simple)) THEN f.funding_status
    WHEN f_funded > 0 AND COALESCE(f_accept, f_commit) > 0 THEN CASE WHEN f_funded > COALESCE(f_accept, f_commit) THEN 'overfunded' WHEN f_funded = COALESCE(f_accept, f_commit) THEN 'funded' ELSE 'partially_funded' END
    ELSE 'not_funded' END;
  r_status := CASE WHEN NOT (r.funding_status = ANY (simple)) THEN r.funding_status
    WHEN r_funded > 0 AND COALESCE(r_accept, r_commit) > 0 THEN CASE WHEN r_funded > COALESCE(r_accept, r_commit) THEN 'overfunded' WHEN r_funded = COALESCE(r_accept, r_commit) THEN 'funded' ELSE 'partially_funded' END
    ELSE 'not_funded' END;

  UPDATE public.investor_onboardings SET commitment_amount_cents = f_commit, accepted_amount_cents = f_accept, funded_amount_cents = f_funded,
    funding_status = f_status, last_activity_at = now() WHERE id = f.id;
  UPDATE public.investor_onboardings SET commitment_amount_cents = r_commit, accepted_amount_cents = r_accept, funded_amount_cents = r_funded,
    requested_amount_cents = COALESCE(requested_amount_cents, t.commitment_cents), funding_status = r_status, last_activity_at = now() WHERE id = r.id;

  outcome := jsonb_build_object(
    'from', jsonb_build_object('commitmentBefore', f_hold, 'commitmentAfter', f_commit, 'fundedBefore', COALESCE(f.funded_amount_cents, 0), 'fundedAfter', f_funded, 'fundingStatus', f_status),
    'to', jsonb_build_object('commitmentBefore', r_hold, 'commitmentAfter', r_commit, 'fundedBefore', COALESCE(r.funded_amount_cents, 0), 'fundedAfter', r_funded, 'fundingStatus', r_status));

  INSERT INTO public.investor_onboarding_events (onboarding_id, offering_id, event, subject_table, subject_id, detail, actor_user_id, actor_role) VALUES
    (f.id, t.offering_id, 'membership_transfer_out', 'membership_transfers', t.id, jsonb_build_object('commitmentCents', t.commitment_cents, 'fundedCents', t.funded_cents, 'effectiveDate', t.effective_date, 'kind', t.kind, 'otherOnboardingId', r.id, 'reason', t.reason), _actor, _actor_role),
    (r.id, t.offering_id, 'membership_transfer_in', 'membership_transfers', t.id, jsonb_build_object('commitmentCents', t.commitment_cents, 'fundedCents', t.funded_cents, 'effectiveDate', t.effective_date, 'kind', t.kind, 'otherOnboardingId', f.id, 'reason', t.reason), _actor, _actor_role);
  INSERT INTO public.investor_record_changes (offering_id, onboarding_id, subject_table, subject_id, field, old_value, new_value, source, actor_user_id) VALUES
    (t.offering_id, f.id, 'investor_onboardings', f.id, 'commitment_amount_cents', to_jsonb(f.commitment_amount_cents), to_jsonb(f_commit), _source, _actor),
    (t.offering_id, f.id, 'investor_onboardings', f.id, 'funded_amount_cents', to_jsonb(f.funded_amount_cents), to_jsonb(f_funded), _source, _actor),
    (t.offering_id, f.id, 'investor_onboardings', f.id, 'membership_transfer', NULL, jsonb_build_object('transferId', t.id, 'direction', 'out', 'reason', t.reason), _source, _actor),
    (t.offering_id, r.id, 'investor_onboardings', r.id, 'commitment_amount_cents', to_jsonb(r.commitment_amount_cents), to_jsonb(r_commit), _source, _actor),
    (t.offering_id, r.id, 'investor_onboardings', r.id, 'funded_amount_cents', to_jsonb(r.funded_amount_cents), to_jsonb(r_funded), _source, _actor),
    (t.offering_id, r.id, 'investor_onboardings', r.id, 'membership_transfer', NULL, jsonb_build_object('transferId', t.id, 'direction', 'in', 'reason', t.reason), _source, _actor);

  UPDATE public.membership_transfers SET status = 'completed', decided_by = _actor, decided_at = now(), decision_note = NULLIF(btrim(COALESCE(_note, '')), ''),
    self_approved = (t.requested_by = _actor), result = outcome WHERE id = t.id;
  RETURN outcome;
END $$;
REVOKE ALL ON FUNCTION public.complete_membership_transfer(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_membership_transfer(uuid, uuid, text, text, text) TO service_role;