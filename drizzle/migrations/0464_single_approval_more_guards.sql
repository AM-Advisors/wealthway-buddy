DO $mig$
DECLARE d text; f text; msg text;
  pairs text[][] := ARRAY[
    ARRAY['public.foundation_document_review_guard()', 'Someone other than the uploader must review a document'],
    ARRAY['public.foundation_release_event_guard()', 'Someone other than the requester must approve a release'],
    ARRAY['public.foundation_verification_review_guard()', 'Someone other than the uploader must decide on that evidence'],
    ARRAY['public.fund_migration_requests_guard()', 'A different staff member must decide this migration request.'],
    ARRAY['public.guard_synthetic_participant()', 'A synthetic participant must be reviewed by someone other than its preparer.'],
    ARRAY['public.guard_synthetic_policy()', 'A synthetic policy must be approved by someone other than its preparer.'],
    ARRAY['public.guard_synthetic_run()', 'A synthetic allocation must be reviewed by someone other than its preparer.'],
    ARRAY['public.validate_report_card_access_decision()', 'Someone other than the requester must decide.']
  ];
  i int;
BEGIN
  FOR i IN 1..array_length(pairs,1) LOOP
    f := pairs[i][1]; msg := pairs[i][2];
    SELECT pg_get_functiondef(f::regprocedure) INTO d;
    IF position(msg in d) = 0 THEN RAISE EXCEPTION 'message not found in %', f; END IF;
    d := replace(d, 'RAISE EXCEPTION ''' || msg || ''';',
      'IF NOT public.sod_override_active(ARRAY[NEW.id]::uuid[]) THEN RAISE EXCEPTION ''' || msg || '''; END IF;');
    EXECUTE d;
  END LOOP;

  SELECT pg_get_functiondef('public.report_card_decision_guard()'::regprocedure) INTO d;
  d := replace(d, 'JOIN public.user_roles r ON r.user_id = o.user_id AND r.role = ''super_admin'' ', '');
  d := replace(d, ' AND length(trim(o.reason)) >= 10', '');
  EXECUTE d;

  SELECT pg_get_functiondef('public.apply_journal_period_link_batch(uuid,uuid,text)'::regprocedure) INTO d;
  d := replace(d, 'IF _actor = _b.prepared_by THEN RAISE', 'IF _actor = _b.prepared_by AND NOT public.sod_override_active(ARRAY[_batch]::uuid[]) THEN RAISE');
  d := replace(d, 'IF _actor = _b.reviewed_by AND NOT _pol.reviewer_may_apply THEN', 'IF _actor = _b.reviewed_by AND NOT _pol.reviewer_may_apply AND NOT public.sod_override_active(ARRAY[_batch]::uuid[]) THEN');
  d := replace(d, 'IF _b.reviewed_by IS NULL OR _b.reviewed_by = _b.prepared_by THEN', 'IF _b.reviewed_by IS NULL THEN');
  EXECUTE d;
END $mig$;