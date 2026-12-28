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

-- Example login for testing sign-in and second-step verification in drafts.
INSERT INTO auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new
) VALUES (
  '00000000-0000-0000-0000-000000000000', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  'authenticated', 'authenticated', 'demo@example.com',
  extensions.crypt('DraftDemo2026!', extensions.gen_salt('bf')), '2020-01-01T00:00:00Z',
  '{"provider":"email","providers":["email"]}', '{"full_name":"Demo Tester"}',
  '2020-01-01T00:00:00Z', '2020-01-01T00:00:00Z', '', '', '', ''
) ON CONFLICT (id) DO NOTHING;

INSERT INTO auth.identities (id, user_id, provider, provider_id, identity_data, created_at, updated_at)
VALUES (
  gen_random_uuid(), 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'email', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1","email":"demo@example.com","email_verified":true}',
  '2020-01-01T00:00:00Z', '2020-01-01T00:00:00Z'
) ON CONFLICT DO NOTHING;

-- Fictional entries so account entry for people listed on someone else's
-- investment can be tested in every draft: a control person and an active signer.
INSERT INTO public.persons (
  id, legal_first_name, legal_last_name, preferred_name, email, entry_source, is_test_demo
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0b',
  'Riley', 'Example', 'Riley Control Example', 'riley.control@example.com', 'investor', true
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.investment_profile_relationships (
  id, profile_id, person_id, role, ownership_percent, is_authorized_signer,
  status, verification_status, added_by, created_at, amendment_contract_only
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0c',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0b',
  'control_person', 0, false,
  'active', 'not_started', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa0', now(), false
) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.onboarding_participants (
  id, onboarding_id, offering_id, role, full_name, email, title, token,
  status, assigned_by, assigned_by_role, created_at, updated_at
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0e',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'signer', 'Sam Signer Example', 'sam.signer@example.com', 'Authorized signer',
  'fictional-signer-token', 'invited', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa0',
  'staff', now(), now()
) ON CONFLICT (id) DO NOTHING;
