CREATE TABLE public.invitation_recovery_references (
 reference_hash text PRIMARY KEY CHECK (reference_hash ~ '^[a-f0-9]{64}$'),
 invitation_id uuid NOT NULL REFERENCES public.fund_invitations(id) ON DELETE CASCADE,
 email_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invitation_recovery_references_invitation_idx ON public.invitation_recovery_references(invitation_id);
GRANT ALL ON public.invitation_recovery_references TO service_role;
ALTER TABLE public.invitation_recovery_references ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.invitation_email_recoveries (
 invitation_id uuid PRIMARY KEY REFERENCES public.fund_invitations(id) ON DELETE CASCADE,
 token_hash text NOT NULL,
 attempt_id uuid,
 claimed_at timestamptz,
 sent_at timestamptz
);
GRANT ALL ON public.invitation_email_recoveries TO service_role;
ALTER TABLE public.invitation_email_recoveries ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.remember_investor_invitation_reference() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_catalog AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.token IS NOT NULL AND OLD.email IS NOT NULL THEN
  INSERT INTO invitation_recovery_references(reference_hash,invitation_id,email_hash)
  VALUES(encode(sha256(convert_to(OLD.token,'UTF8')),'hex'),OLD.id,encode(sha256(convert_to(lower(trim(OLD.email)),'UTF8')),'hex')) ON CONFLICT DO NOTHING;
 END IF;
 IF NEW.token IS NOT NULL AND NEW.email IS NOT NULL THEN
  INSERT INTO invitation_recovery_references(reference_hash,invitation_id,email_hash)
  VALUES(encode(sha256(convert_to(NEW.token,'UTF8')),'hex'),NEW.id,encode(sha256(convert_to(lower(trim(NEW.email)),'UTF8')),'hex')) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.remember_investor_invitation_reference() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER remember_investor_invitation_reference AFTER INSERT OR UPDATE OF token,email ON public.fund_invitations FOR EACH ROW EXECUTE FUNCTION public.remember_investor_invitation_reference();
INSERT INTO public.invitation_recovery_references(reference_hash,invitation_id,email_hash)
 SELECT encode(sha256(convert_to(token,'UTF8')),'hex'),id,encode(sha256(convert_to(lower(trim(email)),'UTF8')),'hex') FROM public.fund_invitations WHERE token IS NOT NULL AND email IS NOT NULL ON CONFLICT DO NOTHING;
CREATE FUNCTION public.prepare_invitation_email_recovery(p_reference_hash text,p_attempt_id uuid,p_new_token text,p_fund text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_catalog AS $$
DECLARE inv public.fund_invitations%ROWTYPE; ref public.invitation_recovery_references%ROWTYPE; delivery public.invitation_email_recoveries%ROWTYPE; current_hash text; ob_id uuid;
BEGIN
 IF p_reference_hash IS NULL OR p_reference_hash !~ '^[a-f0-9]{64}$' OR p_new_token IS NULL OR p_new_token !~ '^[A-Za-z0-9]{16,64}$' OR p_attempt_id IS NULL THEN RETURN jsonb_build_object('state','unavailable'); END IF;
 SELECT * INTO ref FROM invitation_recovery_references WHERE reference_hash=p_reference_hash;
 IF NOT FOUND THEN RETURN jsonb_build_object('state','unavailable'); END IF;
 SELECT * INTO inv FROM fund_invitations WHERE id=ref.invitation_id FOR UPDATE;
 IF NOT FOUND OR inv.email IS NULL OR trim(inv.email)='' OR inv.status IN ('revoked','disabled','declined','cancelled') OR coalesce(inv.invite_role::text,inv.role::text,'investor') <> 'investor' THEN RETURN jsonb_build_object('state','unavailable'); END IF;
 IF ref.email_hash <> encode(sha256(convert_to(lower(trim(inv.email)),'UTF8')),'hex') THEN RETURN jsonb_build_object('state','unavailable'); END IF;
 IF NOT EXISTS(SELECT 1 FROM offerings o WHERE o.id=inv.offering_id AND (p_fund IS NULL OR o.slug=p_fund OR o.id::text=p_fund)) THEN RETURN jsonb_build_object('state','unavailable'); END IF;
 IF EXISTS(SELECT 1 FROM investor_onboardings WHERE invitation_id=inv.id) AND NOT EXISTS(SELECT 1 FROM investor_onboardings WHERE invitation_id=inv.id AND removed_at IS NULL AND stage NOT IN ('declined','cancelled','merged')) THEN RETURN jsonb_build_object('state','unavailable'); END IF;
 IF inv.accepted_by IS NOT NULL AND EXISTS(SELECT 1 FROM investor_onboardings WHERE invitation_id=inv.id AND removed_at IS NULL AND investor_user_id IS NOT NULL AND investor_user_id<>inv.accepted_by) THEN RETURN jsonb_build_object('state','unavailable'); END IF;
 SELECT id INTO ob_id FROM investor_onboardings WHERE invitation_id=inv.id AND removed_at IS NULL AND stage NOT IN ('declined','cancelled','merged') ORDER BY id LIMIT 1;
 current_hash := encode(sha256(convert_to(inv.token,'UTF8')),'hex');
 SELECT * INTO delivery FROM invitation_email_recoveries WHERE invitation_id=inv.id;
 IF (inv.expires_at IS NULL OR inv.expires_at>now()) AND inv.status <> 'expired' AND current_hash=p_reference_hash AND (delivery.invitation_id IS NULL OR delivery.token_hash<>current_hash OR delivery.sent_at IS NOT NULL) THEN RETURN jsonb_build_object('state','active'); END IF;
 IF inv.expires_at IS NOT NULL AND inv.expires_at<=now() THEN
  UPDATE fund_invitations SET token=p_new_token,expires_at=now()+interval '30 days',status=CASE WHEN inv.accepted_at IS NULL THEN 'pending' WHEN inv.status IN ('expired','pending') THEN 'accepted' ELSE inv.status END WHERE id=inv.id RETURNING * INTO inv;
  current_hash := encode(sha256(convert_to(inv.token,'UTF8')),'hex');
 ELSIF inv.status='expired' THEN RETURN jsonb_build_object('state','unavailable'); END IF;
 IF delivery.token_hash=current_hash AND delivery.sent_at IS NOT NULL THEN RETURN jsonb_build_object('state','sent'); END IF;
 IF delivery.token_hash=current_hash AND delivery.attempt_id IS NOT NULL AND delivery.claimed_at>now()-interval '5 minutes' THEN RETURN jsonb_build_object('state','pending'); END IF;
 INSERT INTO invitation_email_recoveries(invitation_id,token_hash,attempt_id,claimed_at,sent_at) VALUES(inv.id,current_hash,p_attempt_id,now(),NULL) ON CONFLICT(invitation_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,attempt_id=EXCLUDED.attempt_id,claimed_at=EXCLUDED.claimed_at,sent_at=NULL;
 RETURN jsonb_build_object('state','send','invitation',to_jsonb(inv),'onboardingId',ob_id);
END $$;
REVOKE ALL ON FUNCTION public.prepare_invitation_email_recovery(text,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_invitation_email_recovery(text,uuid,text,text) TO service_role;
CREATE FUNCTION public.finish_invitation_email_recovery(p_invitation_id uuid,p_attempt_id uuid,p_token_hash text,p_sent boolean) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_catalog AS $$
DECLARE changed uuid;
BEGIN
 UPDATE invitation_email_recoveries r SET sent_at=CASE WHEN p_sent THEN now() ELSE NULL END,attempt_id=NULL,claimed_at=NULL WHERE r.invitation_id=p_invitation_id AND r.attempt_id=p_attempt_id AND r.token_hash=p_token_hash AND EXISTS(SELECT 1 FROM fund_invitations i WHERE i.id=r.invitation_id AND encode(sha256(convert_to(i.token,'UTF8')),'hex')=p_token_hash AND i.status NOT IN ('revoked','disabled','declined','cancelled')) RETURNING r.invitation_id INTO changed;
 RETURN changed IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION public.finish_invitation_email_recovery(uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_invitation_email_recovery(uuid,uuid,text,boolean) TO service_role;