INSERT INTO public.offerings (
  id, slug, name, reg_type, min_investment_cents, is_open, is_demo, service_level
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'example-signed-paper-fund',
  'Example Signed Paper Fund',
  '506b',
  5000000,
  true,
  true,
  'self_serve'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.persons (
  id, legal_first_name, legal_last_name, preferred_name, email, entry_source, is_test_demo
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  'Casey',
  'Example',
  'Casey Jordan Example',
  'casey.jordan@example.com',
  'investor',
  true
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.investment_profiles (
  id, person_id, profile_type, display_label, legal_name, status, entry_source
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  'individual',
  'Casey Jordan Example',
  'Casey Jordan Example',
  'draft',
  'investor'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.investor_onboardings (
  id, offering_id, person_id, investment_profile_id, stage, entry_source, is_test_investor
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
  'profile_selected',
  'investor',
  true
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.fund_files (
  id, offering_id, title, category, file_name, storage_path, content_type,
  size_bytes, status, uploaded_by
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'Subscription Agreement - Casey Jordan Example',
  'Signed subscription',
  'Subscription Agreement - Casey Jordan Example.pdf',
  'fund-files/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/fictional-signed-package.pdf',
  'application/pdf',
  0,
  'signed',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa0'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.persons (
  id, legal_first_name, legal_last_name, preferred_name, email, entry_source, is_test_demo
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
  'Alex',
  'Example',
  'Alex Morgan Example',
  'alex.morgan@example.com',
  'investor',
  true
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.investment_profiles (
  id, person_id, profile_type, display_label, legal_name, status, entry_source
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
  'individual',
  'Alex Morgan Example',
  'Alex Morgan Example',
  'draft',
  'investor'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.investor_onboardings (
  id, offering_id, person_id, investment_profile_id, stage, entry_source, is_test_investor
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa7',
  'profile_selected',
  'investor',
  true
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.fund_files (
  id, offering_id, title, category, file_name, storage_path, content_type,
  size_bytes, status, uploaded_by
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'Subscription Agreement - Alex Morgan Example',
  'Signed subscription',
  'Subscription Agreement - Alex Morgan Example.pdf',
  'fund-files/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1/fictional-signed-alex.pdf',
  'application/pdf',
  0,
  'signed',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa0'
) ON CONFLICT (id) DO NOTHING;
