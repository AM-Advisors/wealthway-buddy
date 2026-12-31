/**
 * Phase 2 vocabulary: the canonical person, the onboarding state machine and
 * the investment-profile model.
 *
 * Everything here is deny-by-default and closed: a value that is not on one of
 * these lists never evaluates as valid, verified or ready.
 */

export const ONBOARDING_STATES = [
  "account_created",
  "profile_required",
  "identity_required",
  "kyc_pending",
  "aml_pending",
  "verified",
  "review_required",
  "failed",
  "reverification_required",
] as const;
export type OnboardingState = (typeof ONBOARDING_STATES)[number];

/** Only these moves are legal. Anything else is refused server-side. */
export const ONBOARDING_TRANSITIONS: Record<OnboardingState, readonly OnboardingState[]> = {
  account_created: ["profile_required", "review_required", "failed"],
  profile_required: ["identity_required", "review_required", "failed"],
  identity_required: ["kyc_pending", "review_required", "failed"],
  kyc_pending: ["aml_pending", "review_required", "failed"],
  aml_pending: ["verified", "review_required", "failed"],
  review_required: ["kyc_pending", "aml_pending", "verified", "failed"],
  verified: ["reverification_required", "review_required", "failed"],
  reverification_required: ["identity_required", "kyc_pending", "review_required", "failed"],
  failed: ["identity_required", "review_required"],
};

export function isOnboardingState(value: unknown): value is OnboardingState {
  return typeof value === "string" && (ONBOARDING_STATES as readonly string[]).includes(value);
}

export function canTransition(from: unknown, to: unknown): boolean {
  if (!isOnboardingState(from) || !isOnboardingState(to)) return false;
  return ONBOARDING_TRANSITIONS[from].includes(to);
}

/** States in which an external person may reach protected investor data. */
export const ONBOARDING_PASS_STATES: ReadonlySet<OnboardingState> = new Set<OnboardingState>([
  "verified",
]);

export const INVESTMENT_PROFILE_TYPES = [
  "individual",
  "joint",
  "llc",
  "corporation",
  "partnership",
  "trust",
  "ira",
  "retirement_plan",
  "family_office",
  "foundation",
  "other_entity",
] as const;
export type InvestmentProfileType = (typeof INVESTMENT_PROFILE_TYPES)[number];

export const INVESTMENT_PROFILE_LABELS: Record<InvestmentProfileType, string> = {
  individual: "Individual",
  joint: "Joint",
  llc: "LLC",
  corporation: "Corporation",
  partnership: "Partnership",
  trust: "Trust",
  ira: "IRA / SDIRA",
  retirement_plan: "Retirement plan",
  family_office: "Family office",
  foundation: "Foundation / nonprofit",
  other_entity: "Other entity",
};

/** Profile types that are a legal entity in their own right and need KYB. */
export const ENTITY_PROFILE_TYPES: ReadonlySet<InvestmentProfileType> = new Set<
  InvestmentProfileType
>(["llc", "corporation", "partnership", "trust", "family_office", "foundation", "other_entity"]);

/**
 * Which related-person roles must be on file (and verified) before a given
 * profile type can invest. Trusts, LLCs and retirement accounts differ; they
 * are never forced through one identical form. Returned groups are "any of":
 * at least one person in each group must hold one of the listed roles.
 */
export const REQUIRED_RELATED_ROLES: Record<InvestmentProfileType, readonly (readonly string[])[]> = {
  individual: [],
  joint: [["joint_owner"]],
  llc: [["beneficial_owner", "owner"], ["control_person", "manager"], ["authorized_signer", "manager"]],
  corporation: [["beneficial_owner", "owner"], ["control_person", "officer", "director"], ["authorized_signer", "officer"]],
  partnership: [["beneficial_owner", "owner"], ["control_person", "manager"], ["authorized_signer", "manager"]],
  trust: [["trustee"], ["authorized_signer", "trustee"]],
  ira: [["authorized_signer", "owner"]],
  retirement_plan: [["trustee", "authorized_signer"]],
  family_office: [["beneficial_owner", "owner"], ["control_person", "manager", "officer"], ["authorized_signer"]],
  foundation: [["control_person", "director", "officer", "trustee"], ["authorized_signer"]],
  other_entity: [["beneficial_owner", "owner"], ["control_person"], ["authorized_signer"]],
};

export function missingRelatedRoles(
  type: unknown,
  roles: readonly string[],
): string[][] {
  if (!isInvestmentProfileType(type)) return [];
  return REQUIRED_RELATED_ROLES[type]
    .filter((group) => !group.some((r) => roles.includes(r)))
    .map((g) => [...g]);
}

/** Roles that make a listed person the one who controls the entity. */
export const CONTROL_PERSON_ROLES: readonly string[] = ["control_person", "trustee", "officer", "manager"];

/**
 * Every role one listed person covers, read from the whole saved entry and not
 * only its role word: the signer mark counts as authorized signer, a saved
 * share of 25% or more counts as beneficial owner, and a trustee, officer or
 * manager counts as the control person. Shared by the entity details card and
 * the status checklist so both give the same answer for the same people.
 */
export function coveredRelatedRoles(p: { role: string; signer?: boolean | null; ownershipPercent?: number | null }): string[] {
  const out = new Set<string>([p.role]);
  if (p.signer) out.add("authorized_signer");
  if (p.ownershipPercent != null && Number(p.ownershipPercent) >= 25) out.add("beneficial_owner");
  if (CONTROL_PERSON_ROLES.includes(p.role)) out.add("control_person");
  return [...out];
}

/** A trust that invests under a trustee's own Social Security number rather than a separate tax number. */
export function trustUsesPersonalSsn(profileType: unknown, taxIdType: unknown): boolean {
  return profileType === "trust" && taxIdType === "ssn";
}

/**
 * Whether the investor goes through the entity checks (business check, owners and signers).
 * A trust on a person's own Social Security number follows the individual path: that person's
 * identity check and screening cover it. A trust on its own separate tax number is an entity.
 * The legal investor stays the trust either way; this decides the checks only.
 */
export function followsEntityPath(profileType: unknown, taxIdType: unknown): boolean {
  return isEntityProfileType(profileType) && !trustUsesPersonalSsn(profileType, taxIdType);
}

export function isEntityProfileType(type: unknown): boolean {
  return (
    typeof type === "string" && ENTITY_PROFILE_TYPES.has(type as InvestmentProfileType)
  );
}

export function isInvestmentProfileType(value: unknown): value is InvestmentProfileType {
  return (
    typeof value === "string" && (INVESTMENT_PROFILE_TYPES as readonly string[]).includes(value)
  );
}

export const PROFILE_RELATIONSHIP_ROLES = [
  "owner",
  "beneficial_owner",
  "control_person",
  "manager",
  "member",
  "officer",
  "director",
  "trustee",
  "grantor",
  "authorized_signer",
  "joint_owner",
  "beneficiary",
] as const;
export type ProfileRelationshipRole = (typeof PROFILE_RELATIONSHIP_ROLES)[number];

export function isProfileRelationshipRole(value: unknown): value is ProfileRelationshipRole {
  return (
    typeof value === "string" &&
    (PROFILE_RELATIONSHIP_ROLES as readonly string[]).includes(value)
  );
}

/**
 * Related people whose own identity must be verified before an entity profile
 * can invest. Passive roles (member, beneficiary) are not gating.
 */
export const GATING_RELATIONSHIP_ROLES: ReadonlySet<ProfileRelationshipRole> = new Set<
  ProfileRelationshipRole
>(["control_person", "trustee", "authorized_signer", "beneficial_owner", "joint_owner"]);

/** Verification states a browser client may never write. */
export const PROVIDER_OWNED_FIELDS = [
  "kyc_status",
  "aml_status",
  "kyb_status",
  "entity_aml_status",
  "verification_status",
  "verified_at",
  "verified_by",
  "reviewer_id",
  "status",
  "tax_id_reference",
] as const;

export type ReadinessCode =
  | "person_kyc_required"
  | "person_kyc_pending"
  | "person_aml_required"
  | "person_aml_pending"
  | "onboarding_incomplete"
  | "kyb_required"
  | "kyb_pending"
  | "entity_aml_pending"
  | "related_person_kyc_required"
  | "accreditation_required"
  | "accreditation_pending"
  | "accreditation_expired"
  | "profile_not_found"
  | "offering_not_found"
  | "not_your_profile";

export interface ReadinessReason {
  code: ReadinessCode;
  message: string;
}

export interface ReadinessResult {
  ready: boolean;
  profileId: string;
  offeringId: string;
  reasons: ReadinessReason[];
}
