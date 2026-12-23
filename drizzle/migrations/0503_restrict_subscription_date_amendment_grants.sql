REVOKE ALL ON TABLE public.subscription_date_amendments FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE ON TABLE public.subscription_date_amendments TO service_role;