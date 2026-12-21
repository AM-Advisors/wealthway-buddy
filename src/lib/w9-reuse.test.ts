import { describe, expect, it } from 'vitest';
import { projectTaxForms, reusableW9, type TaxReuseProfile, type ReusableTaxForm } from './w9-reuse';
const source: TaxReuseProfile = { id: 'one', owner_user_id: 'account', tin_fingerprint: 'full-id', legal_name: 'Gregory Echt', profile_type: 'individual' };
const target = { ...source, id: 'two' };
const form: ReusableTaxForm = { id: 'signed-original', investment_profile_id: 'one', investor_user_id: 'account', form_type: 'w9', status: 'certified', certified_at: '2026-12-21', tin_fingerprint: 'full-id', legal_name: 'Gregory Echt', document_path: 'original.pdf' };
describe('W-9 across funds', () => {
  it('reuses the original for another profile with the same account and exact tax ID', () => {
    const rows = projectTaxForms([target], [source], [form], '2026-12-21');
    expect(rows).toEqual([{ ...form, investment_profile_id: 'two' }]);
    expect(form.investment_profile_id).toBe('one');
  });
  it.each([
    { owner_user_id: 'other' }, { owner_user_id: null }, { tin_fingerprint: 'different-full-id' }, { tin_fingerprint: null }, { legal_name: 'Other party' }, { profile_type: 'trust' },
  ])('refuses a different or unconfirmed account/party/tax ID: %j', change => {
    expect(reusableW9(form, source, { ...target, ...change }, '2026-12-21')).toBe(false);
  });
  it.each([{ status: 'superseded' }, { superseded_by: 'new' }, { certified_at: null }, { expires_on: '2026-12-20' }, { form_type: 'w8ben' }, { investor_user_id: 'other' }, { tin_fingerprint: null }])('refuses invalid evidence: %j', change => {
    expect(reusableW9({ ...form, ...change }, source, target, '2026-12-21')).toBe(false);
  });
  it('does not bypass a local tax review', () => {
    const review = { ...form, investment_profile_id: 'two', status: 'needs_review' };
    expect(projectTaxForms([target], [source], [form, review], '2026-12-21')).toEqual([review]);
  });
  it('keeps a current local signed form', () => {
    const local = { ...form, investment_profile_id: 'two', id: 'local' };
    expect(projectTaxForms([target], [source], [form, local], '2026-12-21')).toEqual([local]);
  });
});
