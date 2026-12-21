/** Full fingerprints, never last four, establish tax-ID equality. Account ownership is independent. */
export type TaxReuseProfile = { id: string; owner_user_id?: string | null; tin_fingerprint?: string | null; legal_name?: string | null; profile_type?: string | null };
export type ReusableTaxForm = { id?: string; irs_revision?: string | null; tin_last4?: string | null; tin_retained?: boolean; document_path?: string | null; form_data?: { tin_kind?: string | null } | null; investment_profile_id: string; investor_user_id?: string | null; form_type: string; status: string; certified_at?: string | null; expires_on?: string | null; superseded_by?: string | null; tin_fingerprint?: string | null; legal_name?: string | null; [key: string]: unknown };
const name = (v: string | null | undefined) => (v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export function reusableW9(form: ReusableTaxForm, source: TaxReuseProfile, target: TaxReuseProfile, today: string): boolean {
  return form.form_type === 'w9' && form.status === 'certified' && !!form.certified_at && form.certified_at.slice(0, 10) <= today
    && !form.superseded_by && (!form.expires_on || form.expires_on >= today)
    && !!target.owner_user_id && source.owner_user_id === target.owner_user_id && form.investor_user_id === target.owner_user_id
    && !!target.tin_fingerprint && form.tin_fingerprint === target.tin_fingerprint && source.tin_fingerprint === target.tin_fingerprint
    && !!name(target.legal_name) && name(form.legal_name) === name(target.legal_name) && name(source.legal_name) === name(target.legal_name)
    && !!target.profile_type && target.profile_type === source.profile_type;
}
export function projectTaxForms(targets: TaxReuseProfile[], sources: TaxReuseProfile[], forms: ReusableTaxForm[], today: string): ReusableTaxForm[] {
  return targets.flatMap(target => {
    const own = forms.filter(f => f.investment_profile_id === target.id);
    // An explicit review or a current local certification takes priority over reuse.
    if (own.some(f => !f.superseded_by && (f.status === 'needs_review' || f.status === 'certified'))) return own;
    const reusable = forms.filter(f => f.investment_profile_id !== target.id && sources.some(s => s.id === f.investment_profile_id && reusableW9(f, s, target, today)))
      .sort((a, b) => String(b.certified_at).localeCompare(String(a.certified_at)))[0];
    return reusable ? [...own, { ...reusable, investment_profile_id: target.id }] : own;
  });
}
