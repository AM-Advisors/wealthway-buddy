CREATE TABLE public.subscription_date_amendments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 offering_id uuid NOT NULL REFERENCES public.offerings(id),
 onboarding_id uuid NOT NULL REFERENCES public.investor_onboardings(id),
 date_approach text NOT NULL CHECK (date_approach IN ('per_agreement','effective_date')),
 effective_date date,
 agreements jsonb NOT NULL CHECK (jsonb_typeof(agreements) = 'array' AND jsonb_array_length(agreements) BETWEEN 2 AND 100),
 reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 1000),
 amendment_text text NOT NULL,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','signed','cancelled')),
 requested_by uuid NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT now(),
 signed_by uuid, signer_name text, signed_at timestamptz, signature jsonb,
 cancelled_by uuid, cancelled_at timestamptz, cancellation_reason text,
 CHECK ((date_approach = 'effective_date') = (effective_date IS NOT NULL)),
 CHECK ((status = 'signed') = (signed_by IS NOT NULL AND signer_name IS NOT NULL AND signed_at IS NOT NULL AND signature IS NOT NULL))
);
CREATE INDEX subscription_date_amendments_offering_idx ON public.subscription_date_amendments(offering_id);
CREATE INDEX subscription_date_amendments_investment_idx ON public.subscription_date_amendments(onboarding_id, requested_at DESC, id);
GRANT SELECT, INSERT, UPDATE ON public.subscription_date_amendments TO service_role;
ALTER TABLE public.subscription_date_amendments ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.guard_subscription_date_amendment() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE ob record;
BEGIN
 IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Amendments are retained'; END IF;
 SELECT * INTO ob FROM public.investor_onboardings WHERE id=NEW.onboarding_id;
 IF ob.id IS NULL OR ob.offering_id <> NEW.offering_id OR ob.removed_at IS NOT NULL OR ob.merged_into_onboarding_id IS NOT NULL THEN RAISE EXCEPTION 'Investment is not available'; END IF;
 IF TG_OP='INSERT' THEN
   IF NEW.status <> 'open' THEN RAISE EXCEPTION 'New amendments wait for investor signature'; END IF;
 ELSE
   IF OLD.status <> 'open' OR NEW.status NOT IN ('signed','cancelled') THEN RAISE EXCEPTION 'Amendment is already closed'; END IF;
   IF (to_jsonb(NEW) - ARRAY['status','signed_by','signer_name','signed_at','signature','cancelled_by','cancelled_at','cancellation_reason']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','signed_by','signer_name','signed_at','signature','cancelled_by','cancelled_at','cancellation_reason']) THEN RAISE EXCEPTION 'Amendment content is immutable'; END IF;
   IF NEW.status='signed' THEN
     IF NEW.signed_by IS DISTINCT FROM ob.investor_user_id AND NOT EXISTS (SELECT 1 FROM public.persons p WHERE p.id=ob.person_id AND p.user_id=NEW.signed_by) THEN RAISE EXCEPTION 'Only the recorded investor can sign'; END IF;
     IF NEW.signature->>'amendmentText' IS DISTINCT FROM OLD.amendment_text OR NEW.signature->>'agreed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Signature must bind the exact amendment'; END IF;
     NEW.signed_at := clock_timestamp();
   ELSE
     NEW.cancelled_at := clock_timestamp();
     IF NEW.cancelled_by IS NULL OR length(trim(coalesce(NEW.cancellation_reason,''))) < 3 THEN RAISE EXCEPTION 'Cancellation needs a reason'; END IF;
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER subscription_date_amendment_guard BEFORE INSERT OR UPDATE OR DELETE ON public.subscription_date_amendments FOR EACH ROW EXECUTE FUNCTION public.guard_subscription_date_amendment();