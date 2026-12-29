/**
 * Pure rules for syncing a completed identity check onto an owner, control
 * person or signer row and deciding when they can be re-invited.
 *
 * Never merges or links accounts; a cross-record match is allowed only when
 * email and legal name unambiguously belong to the same individual.
 */

export type RelatedPersonIdentity = {
  id?: string | null;
  email?: string | null;
  legal_first_name?: string | null;
  legal_last_name?: string | null;
  date_of_birth?: string | null;
  kyc_status?: string | null;
  aml_status?: string | null;
  hasApprovedAccountCheck?: boolean;
};

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const isoDate = (v: string | null | undefined) => {
  const s = (v ?? "").trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

/** True only when email matches exactly and legal name and date of birth agree. */
export function samePersonIdentity(target: RelatedPersonIdentity, candidate: RelatedPersonIdentity): boolean {
  const tEmail = norm(target.email);
  const cEmail = norm(candidate.email);
  if (!tEmail || !cEmail || tEmail !== cEmail) return false;

  const tFirst = norm(target.legal_first_name);
  const tLast = norm(target.legal_last_name);
  const cFirst = norm(candidate.legal_first_name);
  const cLast = norm(candidate.legal_last_name);
  if (tFirst && cFirst && tFirst !== cFirst) return false;
  if (tLast && cLast && tLast !== cLast) return false;
  if ((tFirst || tLast) && (!cFirst || !cLast)) return false;

  const tDob = isoDate(target.date_of_birth);
  const cDob = isoDate(candidate.date_of_birth);
  if (tDob && cDob && tDob !== cDob) return false;

  return true;
}

/** Picks a single verified candidate that unambiguously belongs to the same person. */
export function pickUniqueVerifiedMatch<T extends RelatedPersonIdentity>(
  target: RelatedPersonIdentity,
  candidates: T[],
): { match: T | null; conflict: boolean } {
  const verified = candidates.filter(
    (c) => (!target.id || c.id !== target.id) && (c.kyc_status === "approved" || c.hasApprovedAccountCheck === true),
  );
  if (!verified.length) return { match: null, conflict: false };
  const matching = verified.filter((c) => samePersonIdentity(target, c));
  if (matching.length === 1 && verified.length === 1) return { match: matching[0]!, conflict: false };
  return { match: null, conflict: true };
}

/** Same guard as main-investor sync: a provider session must match the person's DOB or email. */
export function sessionMatchesRelatedPerson(
  decision: Record<string, any> | null | undefined,
  person: { email?: string | null; date_of_birth?: string | null },
): boolean {
  if (!decision) return false;
  const id = (Array.isArray(decision["id_verifications"]) ? decision["id_verifications"][0] : decision["id_verification"]) ?? {};
  const dob = isoDate(String(id?.date_of_birth ?? ""));
  const pDob = isoDate(person.date_of_birth);
  const dobOk = Boolean(dob && pDob && dob === pDob);
  const pEmail = norm(person.email);
  const emailOk = Boolean(pEmail && JSON.stringify(decision).toLowerCase().includes(pEmail));
  return dobOk || emailOk;
}

/** Whether a related-party row can still pull a completed verification result. */
export function canSyncRelatedParty(r: { kycStatus?: string | null; amlStatus?: string | null }): boolean {
  return r.kycStatus !== "approved" || r.amlStatus !== "approved";
}

/** Whether a related-party row still needs an identity check invitation and has an email. */
export function canReinviteRelatedParty(r: { kycStatus?: string | null; email?: string | null }): boolean {
  return r.kycStatus !== "approved" && Boolean(r.email?.trim());
}

/** Neutral role phrase for the identity verification invitation email. */
export function relatedRoleEmailText(role: string): string {
  switch (role) {
    case "beneficial_owner":
    case "owner":
      return "an owner of 25% or more";
    case "control_person":
      return "a control person";
    case "authorized_signer":
      return "an authorized signer";
    case "trustee":
      return "a trustee";
    case "joint_owner":
      return "a joint owner";
    case "officer":
      return "an officer";
    case "manager":
      return "a manager";
    case "member":
      return "a member";
    default:
      return "a related person";
  }
}