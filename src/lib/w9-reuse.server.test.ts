import { describe, expect, it } from 'vitest';
import { taxFormsForProfiles } from './w9-reuse.server';
import { taxRequirementState } from './onboarding-compliance-model';
const profiles = [
  { id: 'original', owner_user_id: 'account', tin_fingerprint: 'full-id', legal_name: 'Gregory Echt', profile_type: 'individual' },
  { id: 'second-fund', owner_user_id: 'account', tin_fingerprint: 'full-id', legal_name: 'Gregory Echt', profile_type: 'individual' },
  { id: 'other-account', owner_user_id: 'other', tin_fingerprint: 'full-id', legal_name: 'Gregory Echt', profile_type: 'individual' },
];
const signed = { id: 'signature', investment_profile_id: 'original', investor_user_id: 'account', form_type: 'w9', classification: 'us_individual', legal_name: 'Gregory Echt', status: 'certified', certified_at: '2026-12-21', tin_fingerprint: 'full-id', document_path: 'private-original.pdf' };
function database() {
  return { from: (table: string) => {
    let rows: any[] = table === 'investment_profiles' ? [...profiles] : [signed];
    const q: any = {
      select: () => q,
      in: (key: string, values: any[]) => { rows = rows.filter(r => values.includes(r[key])); return q; },
      eq: (key: string, value: any) => { rows = rows.filter(r => r[key] === value); return q; },
      is: (key: string, value: any) => { rows = rows.filter(r => (r[key] ?? null) === value); return q; },
      then: (resolve: any) => Promise.resolve({ data: rows, error: null }).then(resolve),
    };
    return q;
  } };
}
describe('shared signed W-9 reader', () => {
  it('uses the existing private copy and satisfies the second fund tax step', async () => {
    const forms = await taxFormsForProfiles(database(), ['second-fund'], '2026-12-21');
    expect(forms).toHaveLength(1);
    expect(forms[0]).toMatchObject({ id: 'signature', document_path: 'private-original.pdf', investment_profile_id: 'second-fund' });
    expect(taxRequirementState({ required: true, profileId: 'second-fund', routing: { status: 'determined', formType: 'w9', classification: 'us_individual' }, forms: forms as any, nowIso: '2026-12-21' }).state).toBe('valid');
  });
  it('never exposes the form to another account with the same tax ID', async () => {
    expect(await taxFormsForProfiles(database(), ['other-account'], '2026-12-21')).toEqual([]);
  });
});
