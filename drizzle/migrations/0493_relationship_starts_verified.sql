CREATE OR REPLACE FUNCTION public.relationship_starts_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- A listed owner, trustee or signer who already has their own approved identity check and
  -- screening starts as verified. Mirrors sync_relationship_verification_from_person, which only
  -- runs when the person's result changes afterwards.
  IF NEW.person_id IS NOT NULL AND NEW.verification_status IS DISTINCT FROM 'approved'
     AND COALESCE(NEW.status, '') <> 'removed'
     AND EXISTS (
       SELECT 1 FROM public.persons p
       WHERE p.id = NEW.person_id AND p.kyc_status = 'approved' AND p.aml_status = 'approved'
         AND p.merged_into_person_id IS NULL
     ) THEN
    NEW.verification_status := 'approved';
  END IF;
  RETURN NEW;
END $function$;

REVOKE ALL ON FUNCTION public.relationship_starts_verified() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS investment_profile_relationships_starts_verified ON public.investment_profile_relationships;
CREATE TRIGGER investment_profile_relationships_starts_verified
BEFORE INSERT OR UPDATE OF person_id ON public.investment_profile_relationships
FOR EACH ROW EXECUTE FUNCTION public.relationship_starts_verified();