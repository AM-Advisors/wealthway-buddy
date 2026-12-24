CREATE TABLE public.bank_assignment_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), offering_id uuid NOT NULL REFERENCES public.offerings(id), bank_transaction_id uuid NOT NULL, actor_id uuid NOT NULL, before_assignment jsonb NOT NULL, after_assignment jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX bank_assignment_events_fund_tx ON public.bank_assignment_events(offering_id,bank_transaction_id,created_at);
GRANT SELECT,INSERT ON public.bank_assignment_events TO service_role;
ALTER TABLE public.bank_assignment_events ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.save_bank_line_assignment(p_fund uuid,p_tx uuid,p_actor uuid,p_investor uuid,p_asset uuid,p_label text,p_vendor text,p_expected jsonb DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE old_tag public.fund_transaction_tags; before_value jsonb; after_value jsonb; counted uuid;
BEGIN
PERFORM 1 FROM public.bank_transactions WHERE id=p_tx AND offering_id=p_fund FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'That bank transaction is not in this fund.'; END IF;
SELECT * INTO old_tag FROM public.fund_transaction_tags WHERE bank_transaction_id=p_tx FOR UPDATE;
IF old_tag.offering_id IS NOT NULL AND old_tag.offering_id<>p_fund THEN RAISE EXCEPTION 'That assignment is not in this fund.'; END IF;
before_value:=jsonb_build_object('investor',old_tag.onboarding_id,'asset',old_tag.portfolio_asset_id,'label',old_tag.asset_label,'vendor',old_tag.vendor_name);
IF p_expected IS NOT NULL AND before_value IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'This line changed. Refresh before saving.'; END IF;
IF (CASE WHEN p_investor IS NOT NULL THEN 1 ELSE 0 END + CASE WHEN p_asset IS NOT NULL OR nullif(btrim(p_label),'') IS NOT NULL THEN 1 ELSE 0 END + CASE WHEN nullif(btrim(p_vendor),'') IS NOT NULL THEN 1 ELSE 0 END)>1 THEN RAISE EXCEPTION 'Choose one vendor, investor or asset.'; END IF;
IF p_investor IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.investor_onboardings WHERE id=p_investor AND offering_id=p_fund AND removed_at IS NULL) THEN RAISE EXCEPTION 'That investor is not in this fund.'; END IF;
IF p_asset IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.portfolio_assets WHERE id=p_asset AND offering_id=p_fund) THEN RAISE EXCEPTION 'That asset is not in this fund.'; END IF;
IF p_asset IS NULL AND nullif(btrim(p_label),'') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.portfolio_assets WHERE offering_id=p_fund AND asset_name=p_label UNION ALL SELECT 1 FROM public.fund_proposed_assets WHERE offering_id=p_fund AND asset_name=p_label) THEN RAISE EXCEPTION 'That asset is not in this fund.'; END IF;
IF EXISTS(SELECT 1 FROM public.investor_onboarding_events WHERE event='bank_transaction_matched' AND subject_id=p_tx AND onboarding_id IS DISTINCT FROM p_investor) THEN RAISE EXCEPTION 'This wire already counts toward an investor''s funding, so the investor cannot be changed here.'; END IF;
INSERT INTO public.fund_transaction_tags(bank_transaction_id,offering_id,onboarding_id,portfolio_asset_id,asset_label,vendor_name,tagged_by,updated_at) VALUES(p_tx,p_fund,p_investor,p_asset,nullif(btrim(p_label),''),nullif(btrim(p_vendor),''),p_actor,clock_timestamp()) ON CONFLICT(bank_transaction_id) DO UPDATE SET onboarding_id=EXCLUDED.onboarding_id,portfolio_asset_id=EXCLUDED.portfolio_asset_id,asset_label=EXCLUDED.asset_label,vendor_name=EXCLUDED.vendor_name,tagged_by=EXCLUDED.tagged_by,updated_at=EXCLUDED.updated_at;
after_value:=jsonb_build_object('investor',p_investor,'asset',p_asset,'label',nullif(btrim(p_label),''),'vendor',nullif(btrim(p_vendor),''));
IF before_value IS DISTINCT FROM after_value THEN INSERT INTO public.bank_assignment_events(offering_id,bank_transaction_id,actor_id,before_assignment,after_assignment) VALUES(p_fund,p_tx,p_actor,before_value,after_value); END IF;
END $$;
REVOKE ALL ON FUNCTION public.save_bank_line_assignment(uuid,uuid,uuid,uuid,uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.save_bank_line_assignment(uuid,uuid,uuid,uuid,uuid,text,text,jsonb) TO service_role;