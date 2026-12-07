CREATE OR REPLACE FUNCTION public.bank_account_owner_matches(_account_name text, _legal_name text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO public AS $fn$
  SELECT CASE
    WHEN _legal_name IS NULL OR _legal_name = '' THEN true
    WHEN private.norm_name(coalesce(_account_name, '')) = private.norm_name(_legal_name) THEN true
    WHEN coalesce(private.norm_name(_account_name), '') = '' THEN false
    ELSE coalesce(
      private.norm_name(_account_name) = private.norm_name(public.series_master_label(_legal_name))
      OR private.norm_name(_account_name) = private.norm_name(regexp_replace(public.series_master_label(_legal_name), '\s+\([A-Z0-9]{1,12}\)\s*$', '')),
      false)
  END
$fn$;
REVOKE ALL ON FUNCTION public.bank_account_owner_matches(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bank_account_owner_matches(text, text) TO authenticated, service_role;

DO $migration$
DECLARE original text; changed text;
BEGIN
  original := pg_get_functiondef('public.save_wire_instructions(uuid,jsonb)'::regprocedure);
  changed := replace(original,
    $old$CASE WHEN v_legal IS NOT NULL AND private.norm_name(p_details->>'account_name') <> private.norm_name(v_legal)$old$,
    $new$CASE WHEN NOT public.bank_account_owner_matches(p_details->>'account_name', v_legal)$new$);
  IF changed = original THEN RAISE EXCEPTION 'Save ownership rule did not match expected definition'; END IF;
  EXECUTE changed;

  original := pg_get_functiondef('public.list_bank_instruction_versions(uuid)'::regprocedure);
  changed := replace(original,
    $old$SELECT v.version, v.status, v.ownership_review, v.details->>'bank_name'$old$,
    $new$SELECT v.version, v.status,
      CASE WHEN v.status = 'pending_verification' AND v.ownership_review = 'review_required'
        AND public.bank_account_owner_matches(v.details->>'account_name', (SELECT o.legal_entity_name FROM public.offerings o WHERE o.id = p_offering_id))
        THEN 'not_needed' ELSE v.ownership_review END,
      v.details->>'bank_name'$new$);
  IF changed = original THEN RAISE EXCEPTION 'Read ownership rule did not match expected definition'; END IF;
  EXECUTE changed;

  original := pg_get_functiondef('public.review_bank_instruction_version(uuid,integer,text,text,text,uuid)'::regprocedure);
  changed := replace(original,
    $old$IF r.ownership_review = 'review_required' THEN RAISE EXCEPTION 'Resolve the account ownership review first'; END IF;$old$,
    $new$IF r.ownership_review = 'review_required' AND NOT public.bank_account_owner_matches(r.details->>'account_name', (SELECT o.legal_entity_name FROM public.offerings o WHERE o.id = p_offering_id)) THEN RAISE EXCEPTION 'Resolve the account ownership review first'; END IF;$new$);
  IF changed = original THEN RAISE EXCEPTION 'Review ownership rule did not match expected definition'; END IF;
  changed := replace(changed,
    $old$SET status = 'verified', verified_by = auth.uid()$old$,
    $new$SET status = 'verified', ownership_review = CASE WHEN r.ownership_review = 'review_required' AND public.bank_account_owner_matches(r.details->>'account_name', (SELECT o.legal_entity_name FROM public.offerings o WHERE o.id = p_offering_id)) THEN 'not_needed' ELSE r.ownership_review END, verified_by = auth.uid()$new$);
  EXECUTE changed;
END
$migration$;