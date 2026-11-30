CREATE OR REPLACE FUNCTION public.apply_wix_historical_receipt(_actor uuid, _onboarding uuid, _offering uuid, _wix_fund text, _wix_id text, _source_total bigint, _before bigint, _expected bigint, _funding_status text, _stage text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.investor_onboardings%ROWTYPE; prior jsonb; source_amount bigint; source_fund text; assigned_fund text; target uuid; delta bigint; ev uuid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _actor AND role::text = 'admin') THEN RAISE EXCEPTION 'Harmonious investor operations authority is required'; END IF;
 SELECT * INTO r FROM public.investor_onboardings WHERE id = _onboarding AND offering_id = _offering FOR UPDATE;
 IF NOT FOUND OR r.removed_at IS NOT NULL OR r.stage IN ('declined','cancelled') THEN RAISE EXCEPTION 'Investment unavailable'; END IF;
 SELECT offering_id INTO target FROM public.wix_staging_associations WHERE kind = 'fund' AND wix_id = _wix_fund ORDER BY created_at DESC LIMIT 1;
 IF target IS DISTINCT FROM _offering THEN RAISE EXCEPTION 'Fund connection changed'; END IF;
 SELECT received_cents, wix_fund_id INTO source_amount, source_fund FROM public.wix_investment_staging WHERE wix_id = _wix_id;
 IF NOT FOUND OR COALESCE(source_amount,0) <> _source_total THEN RAISE EXCEPTION 'Source received amount changed'; END IF;
 SELECT wix_fund_id INTO assigned_fund FROM public.wix_staging_associations WHERE kind = 'investment' AND wix_id = _wix_id ORDER BY created_at DESC LIMIT 1;
 IF FOUND THEN source_fund := assigned_fund; END IF;
 IF source_fund IS DISTINCT FROM _wix_fund THEN RAISE EXCEPTION 'Investor fund assignment changed'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.investor_onboarding_events WHERE onboarding_id = _onboarding AND offering_id = _offering AND event = 'wix_investor_imported' AND detail->>'wixId' = _wix_id AND detail->>'wixFundId' = _wix_fund) THEN RAISE EXCEPTION 'Exact investor import reference required'; END IF;
 SELECT detail INTO prior FROM public.investor_onboarding_events WHERE onboarding_id = _onboarding AND detail->>'source' = 'wix_import' AND detail->>'wixId' = _wix_id AND event IN ('manual_receipt_recorded','wix_received_synced') ORDER BY created_at DESC LIMIT 1;
 IF FOUND THEN
  IF (prior->>'sourceReceivedCents')::bigint <> _source_total THEN RAISE EXCEPTION 'Source amount changed; reviewed correction required'; END IF;
  RETURN jsonb_build_object('appliedCents',0,'fundedAmountCents',r.funded_amount_cents,'fundingStatus',r.funding_status,'alreadySynced',true);
 END IF;
 IF _source_total < 0 OR _before < 0 OR _expected < 0 THEN RAISE EXCEPTION 'Invalid receipt amount'; END IF;
 IF r.funded_amount_cents IS DISTINCT FROM _before OR COALESCE(r.accepted_amount_cents,r.commitment_amount_cents,r.requested_amount_cents,0) IS DISTINCT FROM _expected THEN RAISE EXCEPTION 'Investment changed; refresh and retry'; END IF;
 delta := GREATEST(0, _source_total - r.funded_amount_cents);
 IF delta > 0 THEN
  IF r.funding_status IN ('returned','failed','funding_exception','exception','cancelled') THEN RAISE EXCEPTION 'Resolve the funding issue first'; END IF;
  IF _funding_status NOT IN ('funded','partially_funded','overfunded','not_funded') THEN RAISE EXCEPTION 'Invalid funding status'; END IF;
  IF _stage IS NOT NULL AND (_stage <> 'funded' OR _funding_status <> 'funded' OR r.stage NOT IN ('approved_to_fund','awaiting_funds','funded')) THEN RAISE EXCEPTION 'Investment stage cannot advance'; END IF;
  UPDATE public.investor_onboardings SET funded_amount_cents = _source_total, funding_status = _funding_status, stage = COALESCE(_stage,stage), updated_at = now(), last_activity_at = now() WHERE id = r.id;
 END IF;
 INSERT INTO public.investor_onboarding_events(onboarding_id,offering_id,event,from_status,to_status,actor_user_id,actor_role,detail)
 VALUES(r.id,r.offering_id,CASE WHEN delta > 0 THEN 'manual_receipt_recorded' ELSE 'wix_received_synced' END,r.funding_status,CASE WHEN delta > 0 THEN _funding_status ELSE r.funding_status END,_actor,'harmonious',jsonb_build_object('amountCents',delta,'sourceReceivedCents',_source_total,'previousReceivedCents',r.funded_amount_cents,'source','wix_import','wixId',_wix_id,'wixFundId',_wix_fund,'reference','wix:' || _wix_fund || ':' || _wix_id,'receivedOn',NULL,'importedOn',now(),'stageAtReceipt',r.stage,'beforeApproval',r.stage NOT IN ('approved_to_fund','awaiting_funds','funded'))) RETURNING id INTO ev;
 RETURN jsonb_build_object('appliedCents',delta,'fundedAmountCents',GREATEST(r.funded_amount_cents,_source_total),'fundingStatus',CASE WHEN delta > 0 THEN _funding_status ELSE r.funding_status END,'alreadySynced',false,'receiptEventId',ev);
END;
$$;
REVOKE ALL ON FUNCTION public.apply_wix_historical_receipt(uuid,uuid,uuid,text,text,bigint,bigint,bigint,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_wix_historical_receipt(uuid,uuid,uuid,text,text,bigint,bigint,bigint,text,text) TO service_role;