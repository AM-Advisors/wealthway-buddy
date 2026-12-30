-- Allow authorized Harmonious staff removal of mistakenly uploaded investor documents
-- through a service-role RPC that records the audit entry atomically with the delete
-- and refuses files referenced as evidence on subscription party amendments.

CREATE OR REPLACE FUNCTION public.guard_investor_profile_document()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.investment_profile_id IS NOT NULL THEN
    IF NEW.prepared_for_person_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.investor_onboardings o
        WHERE o.id = NEW.onboarding_id
          AND o.investor_user_id IS NULL
          AND o.person_id = NEW.prepared_for_person_id
          AND o.investment_profile_id = NEW.investment_profile_id
          AND o.offering_id = NEW.offering_id
      ) OR NOT EXISTS (SELECT 1 FROM public.investment_profiles p WHERE p.id = NEW.investment_profile_id) THEN
        RAISE EXCEPTION 'Document must belong to the investor and investing profile';
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM public.investment_profiles p WHERE p.id = NEW.investment_profile_id AND p.owner_user_id = NEW.user_id) OR NOT EXISTS (SELECT 1 FROM public.investor_onboardings o WHERE o.id = NEW.onboarding_id AND o.investor_user_id = NEW.user_id AND o.investment_profile_id = NEW.investment_profile_id AND o.offering_id = NEW.offering_id) THEN
      RAISE EXCEPTION 'Document must belong to the investor and investing profile';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.investment_profile_id IS NOT NULL THEN
    IF ROW(NEW.investment_profile_id,NEW.user_id,NEW.onboarding_id,NEW.offering_id,NEW.storage_path,NEW.doc_kind,NEW.file_name) IS DISTINCT FROM ROW(OLD.investment_profile_id,OLD.user_id,OLD.onboarding_id,OLD.offering_id,OLD.storage_path,OLD.doc_kind,OLD.file_name) THEN
      RAISE EXCEPTION 'Profile document originals cannot be replaced; upload a new version';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' AND OLD.investment_profile_id IS NOT NULL THEN
    IF coalesce(current_setting('app.investor_document_removal', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Profile documents are retained; upload an updated version';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.remove_investor_document(
  _document_id uuid,
  _actor_id uuid,
  _reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  doc public.investor_documents%ROWTYPE;
  clean_reason text := left(trim(coalesce(_reason, '')), 1000);
BEGIN
  IF length(clean_reason) < 8 THEN
    RAISE EXCEPTION 'reason_required';
  END IF;

  SELECT * INTO doc FROM public.investor_documents WHERE id = _document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'document_not_found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.subscription_party_signatures
    WHERE evidence_document_id = _document_id
  ) THEN
    RAISE EXCEPTION 'evidence_on_party_amendment';
  END IF;

  PERFORM set_config('app.investor_document_removal', 'on', true);
  DELETE FROM public.investor_documents WHERE id = _document_id;
  PERFORM set_config('app.investor_document_removal', '', true);

  INSERT INTO public.reviewer_activity (
    actor_id,
    offering_id,
    application_id,
    action,
    area,
    outcome,
    summary,
    note,
    metadata
  ) VALUES (
    _actor_id,
    doc.offering_id,
    doc.application_id,
    'investor_upload_removed',
    doc.doc_kind,
    'removed',
    'Removed uploaded copy ' || doc.file_name,
    clean_reason,
    jsonb_build_object(
      'documentId', doc.id,
      'onboardingId', doc.onboarding_id,
      'fileName', doc.file_name,
      'docKind', doc.doc_kind,
      'reviewStatus', coalesce(doc.review_status, 'new'),
      'uploadedBy', doc.uploaded_by,
      'storagePath', doc.storage_path
    )
  );

  RETURN jsonb_build_object('removed', true, 'storage_path', doc.storage_path);
END;
$$;

REVOKE ALL ON FUNCTION public.remove_investor_document(uuid, uuid, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_investor_document(uuid, uuid, text) TO service_role;