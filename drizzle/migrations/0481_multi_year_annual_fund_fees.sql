ALTER TABLE public.fund_franchise_fees
  ADD COLUMN fee_year integer,
  ADD COLUMN fee_type text NOT NULL DEFAULT 'other',
  ADD COLUMN paid_on date;

ALTER TABLE public.fund_franchise_fees
  ADD CONSTRAINT fund_franchise_fees_fee_year_check
    CHECK (fee_year IS NULL OR fee_year BETWEEN 2000 AND 2100),
  ADD CONSTRAINT fund_franchise_fees_fee_type_check
    CHECK (fee_type IN ('franchise_tax', 'registered_agent', 'annual_report', 'other'));

COMMENT ON COLUMN public.fund_franchise_fees.fee_year IS 'Year covered by this fee; franchise tax normally uses the year before its due date.';
COMMENT ON COLUMN public.fund_franchise_fees.fee_type IS 'Annual charge category: franchise_tax, registered_agent, annual_report or other.';
COMMENT ON COLUMN public.fund_franchise_fees.paid_on IS 'Recorded payment date for registered-agent and other service fees; never initiates payment.';

CREATE FUNCTION public.save_fund_annual_fees(_offering uuid, _actor uuid, _entries jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _entry jsonb;
  _id uuid;
  _year integer;
  _amount integer;
  _count integer := 0;
  _ids uuid[] := ARRAY[]::uuid[];
BEGIN
  IF _offering IS NULL OR _actor IS NULL THEN
    RAISE EXCEPTION 'Fund and actor are required.';
  END IF;
  IF jsonb_typeof(_entries) <> 'array' OR jsonb_array_length(_entries) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Enter between 1 and 50 annual fees.';
  END IF;

  FOR _entry IN SELECT value FROM jsonb_array_elements(_entries)
  LOOP
    IF jsonb_typeof(_entry) <> 'object' THEN
      RAISE EXCEPTION 'Each annual fee must be an object.';
    END IF;
    IF COALESCE(_entry->>'fee_type', '') NOT IN ('franchise_tax', 'registered_agent', 'annual_report', 'other') THEN
      RAISE EXCEPTION 'Choose a valid fee type.';
    END IF;
    _year := (_entry->>'fee_year')::integer;
    IF _year NOT BETWEEN 2000 AND 2100 THEN
      RAISE EXCEPTION 'Enter a valid fee year.';
    END IF;
    _amount := (_entry->>'amount_cents')::integer;
    IF _amount NOT BETWEEN 0 AND 10000000000 THEN
      RAISE EXCEPTION 'Enter a valid fee amount.';
    END IF;
    IF btrim(COALESCE(_entry->>'state', '')) NOT BETWEEN '' AND '' THEN
      NULL;
    END IF;
    IF char_length(btrim(COALESCE(_entry->>'state', ''))) NOT BETWEEN 2 AND 40 THEN
      RAISE EXCEPTION 'Enter a valid state.';
    END IF;
    IF _entry->>'fee_type' = 'other' AND btrim(COALESCE(_entry->>'description', '')) = '' THEN
      RAISE EXCEPTION 'Describe the other fee.';
    END IF;
    IF COALESCE(_entry->>'link_url', '') <> '' AND _entry->>'link_url' !~* '^https?://' THEN
      RAISE EXCEPTION 'Use a receipt link starting with https://.';
    END IF;

    _id := NULLIF(_entry->>'id', '')::uuid;
    IF _id IS NOT NULL THEN
      IF _id = ANY(_ids) THEN
        RAISE EXCEPTION 'The same fee cannot be saved twice in one batch.';
      END IF;
      _ids := array_append(_ids, _id);
      UPDATE public.fund_franchise_fees SET
        fee_type = _entry->>'fee_type',
        fee_year = _year,
        state = upper(btrim(_entry->>'state')),
        description = NULLIF(btrim(_entry->>'description'), ''),
        amount_cents = _amount,
        due_date = NULLIF(_entry->>'due_date', '')::date,
        filed_on = NULLIF(_entry->>'filed_on', '')::date,
        paid_on = NULLIF(_entry->>'paid_on', '')::date,
        confirmation_number = NULLIF(btrim(_entry->>'confirmation'), ''),
        link_url = NULLIF(btrim(_entry->>'link_url'), '')
      WHERE id = _id AND offering_id = _offering AND removed_at IS NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Annual fee not found for this fund.';
      END IF;
    ELSE
      INSERT INTO public.fund_franchise_fees (
        offering_id, recorded_by, fee_type, fee_year, state, description,
        amount_cents, due_date, filed_on, paid_on, confirmation_number, link_url
      ) VALUES (
        _offering, _actor, _entry->>'fee_type', _year, upper(btrim(_entry->>'state')),
        NULLIF(btrim(_entry->>'description'), ''), _amount,
        NULLIF(_entry->>'due_date', '')::date, NULLIF(_entry->>'filed_on', '')::date,
        NULLIF(_entry->>'paid_on', '')::date, NULLIF(btrim(_entry->>'confirmation'), ''),
        NULLIF(btrim(_entry->>'link_url'), '')
      );
    END IF;
    _count := _count + 1;
  END LOOP;
  RETURN jsonb_build_object('count', _count);
END;
$$;

REVOKE ALL ON FUNCTION public.save_fund_annual_fees(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_fund_annual_fees(uuid, uuid, jsonb) TO service_role;
COMMENT ON FUNCTION public.save_fund_annual_fees(uuid, uuid, jsonb) IS 'Service-role-only atomic annual fee batch write. The calling server function verifies exact-fund authorization first.';