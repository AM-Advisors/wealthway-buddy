CREATE OR REPLACE FUNCTION public.edit_published_capital_call_details(
  _call uuid, _due_date date, _notice_date date, _title text, _purpose text, _actor uuid, _actor_role text, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE c record; n int;
BEGIN
  SELECT * INTO c FROM capital_calls WHERE id = _call FOR UPDATE;
  IF c IS NULL THEN RAISE EXCEPTION 'capital call not found'; END IF;
  IF c.status NOT IN ('draft','requested','in_review','published') THEN RAISE EXCEPTION 'this capital call can no longer be edited'; END IF;
  IF _due_date IS NULL THEN RAISE EXCEPTION 'a due date is required'; END IF;
  PERFORM set_config('app.capital_call_date_edit', 'on', true);
  UPDATE capital_calls SET due_date = _due_date, notice_date = coalesce(_notice_date, notice_date),
    title = nullif(trim(coalesce(_title, '')), ''), purpose = nullif(trim(coalesce(_purpose, '')), '')
  WHERE id = _call;
  PERFORM set_config('app.capital_call_date_edit', '', true);
  UPDATE capital_call_lines SET due_date = _due_date WHERE capital_call_id = _call;
  UPDATE expected_fundings SET expected_by = _due_date
  WHERE capital_call_line_id IN (SELECT id FROM capital_call_lines WHERE capital_call_id = _call);
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO capital_call_events(offering_id, capital_call_id, event, from_status, to_status, reason, detail, actor_user_id, actor_role)
  VALUES (c.offering_id, _call, 'capital_call_details_edited', c.status, c.status, _reason,
    jsonb_build_object('from', jsonb_build_object('due_date', c.due_date, 'notice_date', c.notice_date, 'title', c.title, 'purpose', c.purpose),
      'to', jsonb_build_object('due_date', _due_date, 'notice_date', coalesce(_notice_date, c.notice_date), 'title', _title, 'purpose', _purpose),
      'expectedFundingsUpdated', n), _actor, _actor_role);
  RETURN jsonb_build_object('edited', true, 'expectedFundingsUpdated', n);
END $$;
REVOKE ALL ON FUNCTION public.edit_published_capital_call_details(uuid,date,date,text,text,uuid,text,text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_published_capital_call_details(uuid,date,date,text,text,uuid,text,text) TO service_role;