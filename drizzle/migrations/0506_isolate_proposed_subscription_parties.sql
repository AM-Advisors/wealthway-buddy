ALTER TABLE public.investment_profile_relationships ADD COLUMN amendment_proposed boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.guard_proposed_party_activation() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
IF OLD.amendment_proposed AND NEW.status<>'removed' AND NOT EXISTS(SELECT 1 FROM public.subscription_party_amendments a WHERE a.status='effective' AND OLD.id=ANY(a.added_ids) AND a.profile_id=OLD.profile_id) THEN RAISE EXCEPTION 'Proposed party requires an effective signed amendment'; END IF;
RETURN NEW; END $$;
CREATE TRIGGER proposed_party_activation_guard BEFORE UPDATE ON public.investment_profile_relationships FOR EACH ROW EXECUTE FUNCTION public.guard_proposed_party_activation();
CREATE OR REPLACE FUNCTION public.complete_party_amendment(_id uuid,_actor uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE a public.subscription_party_amendments; b jsonb; s jsonb; BEGIN
 SELECT * INTO a FROM public.subscription_party_amendments WHERE id=_id FOR UPDATE;
 IF a.id IS NULL OR a.status<>'open' THEN RAISE EXCEPTION 'Amendment is not open'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.fund_managers WHERE offering_id=a.offering_id AND user_id=_actor) AND NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_actor AND role::text IN ('super_admin','admin','executive','operations','legal','compliance','fund_administration','finance','account_manager')) THEN RAISE EXCEPTION 'Fund authority required'; END IF;
 PERFORM 1 FROM public.investor_onboardings WHERE id=a.onboarding_id AND investment_profile_id=a.profile_id AND removed_at IS NULL AND merged_into_onboarding_id IS NULL FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.investor_onboardings WHERE investment_profile_id=a.profile_id AND id<>a.onboarding_id AND removed_at IS NULL AND merged_into_onboarding_id IS NULL) THEN RAISE EXCEPTION 'Shared or changed investment profile requires separate review'; END IF;
 PERFORM 1 FROM public.investment_profiles WHERE id=a.profile_id FOR UPDATE;
 PERFORM 1 FROM public.investment_profile_relationships WHERE profile_id=a.profile_id FOR UPDATE;
 IF a.effective_date>current_date THEN RAISE EXCEPTION 'Effective date has not arrived'; END IF;
 FOR b IN SELECT value FROM jsonb_array_elements(a.before_parties) LOOP
 IF NOT EXISTS(SELECT 1 FROM public.investment_profile_relationships r WHERE r.id=(b->>'id')::uuid AND r.profile_id=a.profile_id AND r.person_id=(b->>'person_id')::uuid AND r.status=b->>'status' AND r.role::text=b->>'role' AND r.is_authorized_signer=(b->>'is_authorized_signer')::boolean AND r.ownership_percent IS NOT DISTINCT FROM (b->>'ownership_percent')::numeric) THEN RAISE EXCEPTION 'Party records changed; prepare a new amendment'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.investment_profile_relationships r WHERE r.profile_id=a.profile_id AND r.status='active' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(a.before_parties) b WHERE (b->>'id')::uuid=r.id)) THEN RAISE EXCEPTION 'Additional party records require review'; END IF;
 FOR s IN SELECT value FROM jsonb_array_elements(a.signers) LOOP
 IF NOT EXISTS(SELECT 1 FROM public.subscription_party_signatures x WHERE x.amendment_id=a.id AND x.signer_key=s->>'key' AND x.person_id=(s->>'personId')::uuid AND (x.status='signed' OR (x.status='excused' AND s->>'role'='removed'))) THEN RAISE EXCEPTION 'Required signatures or reviewed evidence missing'; END IF;
 IF s->>'role'='fund' AND NOT EXISTS(SELECT 1 FROM public.fund_signatories WHERE offering_id=a.offering_id AND person_id=(s->>'personId')::uuid AND status='active') THEN RAISE EXCEPTION 'Fund signer changed'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.investment_profile_relationships r LEFT JOIN public.persons p ON p.id=r.person_id WHERE r.id=ANY(a.added_ids) AND (r.profile_id<>a.profile_id OR (r.status<>'removed' OR NOT r.amendment_proposed) OR p.kyc_status::text<>'approved' OR p.aml_status::text<>'approved' OR p.kyc_status IS NULL OR p.aml_status IS NULL OR p.reverification_due_at<=now())) OR (SELECT count(*) FROM public.investment_profile_relationships WHERE id=ANY(a.added_ids) AND profile_id=a.profile_id)<>cardinality(a.added_ids) OR EXISTS(SELECT 1 FROM public.related_person_reviews WHERE relationship_id=ANY(a.added_ids) AND status IN ('open','review_later')) THEN RAISE EXCEPTION 'Added parties require approved identity, screening and person resolution'; END IF;
 UPDATE public.subscription_party_amendments SET status='effective',closed_by=_actor WHERE id=a.id;
 UPDATE public.investment_profile_relationships SET status='removed' WHERE id=ANY(a.removed_ids) AND profile_id=a.profile_id;
 UPDATE public.investment_profile_relationships SET status='active', amendment_proposed=false WHERE id=ANY(a.added_ids) AND profile_id=a.profile_id;
 INSERT INTO public.investor_onboarding_events(onboarding_id,offering_id,event,subject_table,subject_id,detail,actor_user_id,actor_role) VALUES(a.onboarding_id,a.offering_id,'subscription_party_amendment_effective','subscription_party_amendments',a.id,jsonb_build_object('added',a.added_ids,'removed',a.removed_ids),_actor,'authorized');
 RETURN a.id; END $$;
