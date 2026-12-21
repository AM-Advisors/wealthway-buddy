import { projectTaxForms, type TaxReuseProfile, type ReusableTaxForm } from './w9-reuse';
const PROFILE = 'id, owner_user_id, tin_fingerprint, legal_name, profile_type';
const FORM = 'id, investment_profile_id, investor_user_id, form_type, irs_revision, classification, status, tin_fingerprint, tin_last4, tin_retained, legal_name, expires_on, certified_at, superseded_by, document_path, form_data';
/** Caller must first authorize every target profile. No writes, merges, or new signatures. */
export async function taxFormsForProfiles(db: any, ids: string[], today = new Date().toISOString().slice(0, 10)): Promise<ReusableTaxForm[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  const out: ReusableTaxForm[] = [];
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const [p, f] = await Promise.all([
      db.from('investment_profiles').select(PROFILE).in('id', chunk),
      db.from('investor_tax_forms').select(FORM).in('investment_profile_id', chunk),
    ]);
    if (p.error || f.error) throw new Error('Signed tax forms could not be loaded. Please try again.');
    const targets = (p.data ?? []) as TaxReuseProfile[];
    const owners = [...new Set(targets.filter(t => t.owner_user_id && t.tin_fingerprint).map(t => t.owner_user_id))];
    if (!owners.length) { out.push(...(f.data ?? [])); continue; }
    const peers = await db.from('investment_profiles').select(PROFILE).in('owner_user_id', owners);
    if (peers.error) throw new Error('Signed tax forms could not be loaded. Please try again.');
    const sources = (peers.data ?? []) as TaxReuseProfile[];
    const candidates: ReusableTaxForm[] = [...(f.data ?? [])];
    const sourceIds = sources.filter(s => !chunk.includes(s.id) && targets.some(t => t.owner_user_id === s.owner_user_id && t.tin_fingerprint && t.tin_fingerprint === s.tin_fingerprint)).map(s => s.id);
    for (let j = 0; j < sourceIds.length; j += 100) {
      const r = await db.from('investor_tax_forms').select(FORM).in('investment_profile_id', sourceIds.slice(j, j + 100)).eq('form_type', 'w9').eq('status', 'certified').is('superseded_by', null);
      if (r.error) throw new Error('Signed tax forms could not be loaded. Please try again.');
      candidates.push(...(r.data ?? []));
    }
    out.push(...projectTaxForms(targets, sources, candidates, today));
  }
  return out;
}
