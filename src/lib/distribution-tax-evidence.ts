import type { EvidenceState } from "./distributions-model";
import type { TaxUpload } from "./tax-upload-state";

export type DistributionTaxForm = {
  investment_profile_id: string | null;
  status: string;
  certified_at?: string | null;
  expires_on?: string | null;
  superseded_by?: string | null;
};

/**
 * Distributions read the same signed tax evidence as investor onboarding. The older
 * tax-profile row remains a fallback; it is not the only place a completed W-9/W-8 lives.
 * A current certified form or an exact-investment completed-outside copy clears the
 * documentation check. Expired evidence still requires renewal.
 */
export function taxDocumentEvidence(input: {
  profileState: EvidenceState;
  profileId: string | null;
  forms: DistributionTaxForm[];
  completedOutside: TaxUpload | null;
  today: string;
}): EvidenceState {
  if (input.profileState === "blocked") return "blocked";
  const certified = input.profileId
    ? input.forms.filter((form) =>
        form.investment_profile_id === input.profileId
        && form.status === "certified"
        && !form.superseded_by
        && !!form.certified_at
        && form.certified_at.slice(0, 10) <= input.today)
    : [];
  if (certified.some((form) => !form.expires_on || form.expires_on >= input.today) || input.completedOutside) return "clear";
  if (input.profileState === "clear") return input.profileState;
  if (input.profileState === "expired" || certified.some((form) => !!form.expires_on && form.expires_on < input.today)) return "expired";
  return input.profileState;
}
