DROP POLICY "staff, fund managers and the investor read signature updates" ON public.signature_update_requests;
CREATE POLICY "staff, fund managers and the investor read signature updates" ON public.signature_update_requests
  FOR SELECT TO authenticated USING (
    (select public.is_any_staff()) OR private.manages_offering(offering_id)
    OR onboarding_id IN (SELECT o.id FROM public.investor_onboardings o WHERE o.investor_user_id = (select auth.uid()))
  );