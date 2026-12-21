import { taxFormsForProfiles } from "./w9-reuse.server";
/** Display-safe projection of current signed tax forms. Never reads either identifier vault. */
export async function currentProfileTaxDetails(db: any, profileIds: string[], today = new Date().toISOString().slice(0, 10)) {
  const byProfile = new Map<string, { last4: string | null; type: string | null }>();
  if (!profileIds.length) return byProfile;
  const data = (await taxFormsForProfiles(db, profileIds, today)).filter(f => f.status === "certified" && !f.superseded_by)
    .sort((a, b) => String(b.certified_at ?? "").localeCompare(String(a.certified_at ?? "")));
  for (const form of data ?? []) {
    if (!form.certified_at || (form.expires_on && form.expires_on < today) || byProfile.has(form.investment_profile_id)) continue;
    const kind = form.form_data?.tin_kind;
    byProfile.set(form.investment_profile_id, {
      last4: typeof form["tin_last4"] === "string" && /^\d{4}$/.test(form["tin_last4"]) ? form["tin_last4"] : null,
      type: typeof kind === "string" && ["ssn", "itin", "ein"].includes(kind) ? kind : null,
    });
  }
  return byProfile;
}