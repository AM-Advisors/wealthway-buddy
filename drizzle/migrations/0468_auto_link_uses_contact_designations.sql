CREATE OR REPLACE FUNCTION public.contact_client_role(_is_primary boolean, _d text[])
RETURNS TABLE(client_role text, can_approve boolean)
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE
    WHEN coalesce(_is_primary,false) OR 'Primary' = ANY(coalesce(_d,'{}')) OR 'Fund Manager' = ANY(coalesce(_d,'{}')) THEN 'client_gp'
    WHEN 'Authorized Signatory' = ANY(coalesce(_d,'{}')) THEN 'client_signatory'
    WHEN 'Billing' = ANY(coalesce(_d,'{}')) THEN 'client_finance'
    WHEN 'Legal' = ANY(coalesce(_d,'{}')) THEN 'client_legal'
    ELSE 'client_readonly' END,
  (coalesce(_is_primary,false) OR coalesce(_d,'{}') && ARRAY['Primary','Fund Manager','Authorized Signatory']);
$$;

CREATE OR REPLACE FUNCTION public.connect_listed_entries(_uid uuid)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _email text; _n integer := 0; r record; _role text; _appr boolean;
BEGIN
  SELECT lower(email) INTO _email FROM auth.users WHERE id = _uid AND email_confirmed_at IS NOT NULL;
  IF _email IS NULL OR _email = '' THEN RETURN 0; END IF;
  FOR r IN SELECT id, client_id, added_for_offering_id, is_primary, designations FROM public.client_contacts
           WHERE lower(email) = _email AND status = 'active' AND invite_cancelled_at IS NULL
             AND (user_id IS NULL OR user_id = _uid) LOOP
    UPDATE public.client_contacts SET user_id = _uid WHERE id = r.id AND user_id IS NULL;
    -- Contacts created from one fund's screen never open the whole company.
    IF r.added_for_offering_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.client_users WHERE client_id = r.client_id AND user_id = _uid) THEN
      -- Access follows the designations staff recorded on the contact card.
      SELECT c.client_role, c.can_approve INTO _role, _appr FROM public.contact_client_role(r.is_primary, r.designations) c;
      INSERT INTO public.client_users (client_id, user_id, client_role, can_approve) VALUES (r.client_id, _uid, _role, _appr);
      INSERT INTO public.account_auto_links (user_id,email,kind,source_id,scope_id) VALUES (_uid,_email,'client_contact',r.id,r.client_id) ON CONFLICT DO NOTHING;
      _n := _n + 1;
    END IF;
  END LOOP;
  FOR r IN SELECT id, offering_id FROM public.fund_team_members
           WHERE lower(email) = _email AND user_id IS NULL AND removed_at IS NULL LOOP
    UPDATE public.fund_team_members SET user_id = _uid WHERE id = r.id;
    INSERT INTO public.account_auto_links (user_id,email,kind,source_id,scope_id) VALUES (_uid,_email,'fund_team_member',r.id,r.offering_id) ON CONFLICT DO NOTHING;
    _n := _n + 1;
  END LOOP;
  RETURN _n;
END $function$;

-- Backfill: automatically linked view-only memberships take their contact card's role.
UPDATE public.client_users cu SET client_role = x.client_role, can_approve = x.can_approve
FROM public.account_auto_links al
JOIN public.client_contacts cc ON cc.id = al.source_id
CROSS JOIN LATERAL public.contact_client_role(cc.is_primary, cc.designations) x
WHERE al.kind = 'client_contact' AND al.user_id = cu.user_id AND al.scope_id = cu.client_id
  AND cu.revoked_at IS NULL AND cu.client_role = 'client_readonly' AND x.client_role <> 'client_readonly';