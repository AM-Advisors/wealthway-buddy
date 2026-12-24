CREATE TABLE public.subscription_party_amendments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), offering_id uuid NOT NULL REFERENCES public.offerings(id), onboarding_id uuid NOT NULL REFERENCES public.investor_onboardings(id), profile_id uuid NOT NULL REFERENCES public.investment_profiles(id), agreements jsonb NOT NULL, before_parties jsonb NOT NULL, added_ids uuid[] NOT NULL DEFAULT '{}', removed_ids uuid[] NOT NULL DEFAULT '{}', signers jsonb NOT NULL, amendment_text text NOT NULL, reason text NOT NULL, effective_date date NOT NULL, status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','effective','cancelled')), requested_by uuid NOT NULL, requested_at timestamptz NOT NULL DEFAULT now(), closed_by uuid, closed_at timestamptz, cancellation_reason text);
CREATE UNIQUE INDEX party_amendment_open_idx ON public.subscription_party_amendments(onboarding_id) WHERE status='open';
CREATE INDEX party_amendment_fund_idx ON public.subscription_party_amendments(offering_id,requested_at,id);
CREATE INDEX party_amendment_profile_idx ON public.subscription_party_amendments(profile_id);
GRANT ALL ON public.subscription_party_amendments TO service_role; REVOKE ALL ON public.subscription_party_amendments FROM anon,authenticated; ALTER TABLE public.subscription_party_amendments ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.subscription_party_signatures (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), amendment_id uuid NOT NULL REFERENCES public.subscription_party_amendments(id), signer_key text NOT NULL, person_id uuid NOT NULL REFERENCES public.persons(id), status text NOT NULL CHECK(status IN ('signed','excused')), actor_id uuid NOT NULL, signed_name text, signed_text text, reason text, evidence_document_id uuid REFERENCES public.investor_documents(id), recorded_at timestamptz NOT NULL DEFAULT now(), UNIQUE(amendment_id,signer_key));
CREATE INDEX party_signature_person_idx ON public.subscription_party_signatures(person_id);
CREATE INDEX party_signature_evidence_idx ON public.subscription_party_signatures(evidence_document_id);
GRANT ALL ON public.subscription_party_signatures TO service_role; REVOKE ALL ON public.subscription_party_signatures FROM anon,authenticated; ALTER TABLE public.subscription_party_signatures ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.guard_party_signature() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ DECLARE a public.subscription_party_amendments; s jsonb; BEGIN
 IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Signature evidence is immutable'; END IF;
 SELECT * INTO a FROM public.subscription_party_amendments WHERE id=NEW.amendment_id FOR UPDATE;
 IF a.status <> 'open' THEN RAISE EXCEPTION 'Amendment is closed'; END IF;
 SELECT value INTO s FROM jsonb_array_elements(a.signers) WHERE value->>'key'=NEW.signer_key AND (value->>'personId')::uuid=NEW.person_id;
 IF s IS NULL THEN RAISE EXCEPTION 'Not a designated signer'; END IF;
 IF NEW.status='signed' THEN
  IF NOT EXISTS(SELECT 1 FROM public.persons WHERE id=NEW.person_id AND user_id=NEW.actor_id) OR NEW.signed_text IS DISTINCT FROM a.amendment_text OR length(trim(coalesce(NEW.signed_name,'')))<2 THEN RAISE EXCEPTION 'Exact person and amendment signature required'; END IF;
  IF s->>'role'='fund' AND NOT EXISTS(SELECT 1 FROM public.fund_signatories WHERE offering_id=a.offering_id AND person_id=NEW.person_id AND status='active') THEN RAISE EXCEPTION 'Fund signing authority changed'; END IF;
 ELSE
  IF s->>'role'<>'removed' OR length(trim(coalesce(NEW.reason,'')))<3 OR NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=NEW.actor_id AND role::text IN ('super_admin','admin','executive','operations','legal','compliance')) OR NOT EXISTS(SELECT 1 FROM public.investor_documents WHERE id=NEW.evidence_document_id AND onboarding_id=a.onboarding_id AND offering_id=a.offering_id) THEN RAISE EXCEPTION 'Authorized review and exact-investment evidence required'; END IF;
 END IF;
 NEW.recorded_at=clock_timestamp(); RETURN NEW; END $$;
CREATE TRIGGER party_signature_guard BEFORE INSERT OR UPDATE OR DELETE ON public.subscription_party_signatures FOR EACH ROW EXECUTE FUNCTION public.guard_party_signature();
CREATE FUNCTION public.guard_party_amendment() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Amendments must be retained'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.status<>'open' OR ROW(NEW.offering_id,NEW.onboarding_id,NEW.profile_id,NEW.agreements,NEW.before_parties,NEW.added_ids,NEW.removed_ids,NEW.signers,NEW.amendment_text,NEW.reason,NEW.effective_date,NEW.requested_by,NEW.requested_at) IS DISTINCT FROM ROW(OLD.offering_id,OLD.onboarding_id,OLD.profile_id,OLD.agreements,OLD.before_parties,OLD.added_ids,OLD.removed_ids,OLD.signers,OLD.amendment_text,OLD.reason,OLD.effective_date,OLD.requested_by,OLD.requested_at) THEN RAISE EXCEPTION 'Amendment content cannot change'; END IF;
  IF NEW.status NOT IN ('cancelled','effective') THEN RAISE EXCEPTION 'Invalid amendment transition'; END IF;
  NEW.closed_at=clock_timestamp();
 END IF; RETURN NEW; END $$;
CREATE TRIGGER party_amendment_guard BEFORE UPDATE OR DELETE ON public.subscription_party_amendments FOR EACH ROW EXECUTE FUNCTION public.guard_party_amendment();
CREATE FUNCTION public.complete_party_amendment(_id uuid,_actor uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE a public.subscription_party_amendments; b jsonb; s jsonb; BEGIN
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
 IF EXISTS(SELECT 1 FROM public.investment_profile_relationships r LEFT JOIN public.persons p ON p.id=r.person_id WHERE r.id=ANY(a.added_ids) AND (r.profile_id<>a.profile_id OR r.status<>'pending_amendment' OR p.kyc_status::text<>'approved' OR p.aml_status::text<>'approved' OR p.kyc_status IS NULL OR p.aml_status IS NULL OR p.reverification_due_at<=now())) OR (SELECT count(*) FROM public.investment_profile_relationships WHERE id=ANY(a.added_ids) AND profile_id=a.profile_id)<>cardinality(a.added_ids) OR EXISTS(SELECT 1 FROM public.related_person_reviews WHERE relationship_id=ANY(a.added_ids) AND status IN ('open','review_later')) THEN RAISE EXCEPTION 'Added parties require approved identity, screening and person resolution'; END IF;
 UPDATE public.investment_profile_relationships SET status='removed' WHERE id=ANY(a.removed_ids) AND profile_id=a.profile_id;
 UPDATE public.investment_profile_relationships SET status='active' WHERE id=ANY(a.added_ids) AND profile_id=a.profile_id;
 UPDATE public.subscription_party_amendments SET status='effective',closed_by=_actor WHERE id=a.id;
 INSERT INTO public.investor_onboarding_events(onboarding_id,offering_id,event,subject_table,subject_id,detail,actor_user_id,actor_role) VALUES(a.onboarding_id,a.offering_id,'subscription_party_amendment_effective','subscription_party_amendments',a.id,jsonb_build_object('added',a.added_ids,'removed',a.removed_ids),_actor,'authorized');
 RETURN a.id; END $$;
REVOKE ALL ON FUNCTION public.complete_party_amendment(uuid,uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.complete_party_amendment(uuid,uuid) TO service_role;