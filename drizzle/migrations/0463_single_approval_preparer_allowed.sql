CREATE OR REPLACE FUNCTION public.sod_override_active(_ids uuid[])
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.self_approval_overrides o
    WHERE o.record_ids && _ids AND o.created_at > now() - interval '5 minutes'
  )
$function$;

DO $mig$
DECLARE d text;
BEGIN
  SELECT pg_get_functiondef('public.guard_compliance_delivery()'::regprocedure) INTO d;
  d := replace(d, $x$RAISE EXCEPTION 'A different person must approve this report'; END IF;$x$,
    $x$IF NOT public.sod_override_active(ARRAY[NEW.id]::uuid[]) THEN RAISE EXCEPTION 'A different person must approve this report'; END IF; END IF;$x$);
  EXECUTE d;

  SELECT pg_get_functiondef('public.review_journal_period_link_batch(uuid,uuid,text,text)'::regprocedure) INTO d;
  d := replace(d, $x$IF _actor = _b.prepared_by THEN RAISE EXCEPTION$x$,
    $x$IF _actor = _b.prepared_by AND NOT public.sod_override_active(ARRAY[_batch]::uuid[]) THEN RAISE EXCEPTION$x$);
  EXECUTE d;

  SELECT pg_get_functiondef('public.commit_entity_review(uuid,timestamptz,uuid,text,boolean,text)'::regprocedure) INTO d;
  d := replace(d, $x$RAISE EXCEPTION 'A different reviewer must decide this check.';$x$,
    $x$IF NOT public.sod_override_active(ARRAY[p_id]::uuid[]) THEN RAISE EXCEPTION 'A different reviewer must decide this check.'; END IF;$x$);
  EXECUTE d;
END $mig$;