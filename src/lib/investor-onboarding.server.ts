import { signatureHoldRequirements, transferVerificationProblem } from "@/lib/investor-changes-model";
import { onboardingChecklist } from "@/lib/onboarding-checklist";
import { investorSideSigned } from "@/lib/document-signing";
import { ownersApply, validateOwners, type OwnerInput } from "@/lib/entity-owners";
import { managerComplianceLabel, managerTaxLabel } from "@/lib/onboarding-compliance-model";
import { queueInvestorLabel } from "@/lib/review-queue-label";
import { investmentAmountCents, isLiveInvestment } from "@/lib/investment-amounts";
import { closingLedgerEntries } from "@/lib/closing-ledger";
import { currentFundMinimum } from "@/lib/fund-minimum";
import { questionnaireCompletion } from "@/lib/questionnaire-completion";
import { outsideSignedRequirements, subscriptionReadyForReview } from "./subscription-review-readiness";
import { managerFundingLabel } from "@/lib/fund-onboarding-model";
import { profileDocumentRequirements, reusableProfileAccreditation } from "./profile-document-requirements";
import { selectProfileDocumentEvidence } from "./profile-document-evidence.server";
/**
 * Fund Administration Phase B - server-only investor onboarding engine.
 *
 * This is an ORCHESTRATION layer. It owns no compliance truth of its own: it
 * reads the authoritative records already in the platform -
 *
 *   persons                          identity, KYC, AML
 *   investment_profiles              who is investing (individual / LLC / trust / ...)
 *   investment_profile_relationships owners, control persons, trustees, signers
 *   entity_verifications             KYB and entity screening
 *   accreditation_records            accreditation and its verification method
 *   investor_tax_profiles            W-9 / W-8 status and expiry
 *   offerings, offering_requirements,
 *   fund_setups, fund_eligibility_configs, fund_banking_setups
 *   offering_documents, document_signatures
 *   bank_transactions, bank_reconciliations
 *   investor_positions, commitment_events
 *
 * Authority is always re-resolved here from user_roles and fund_managers.
 * Nothing trusts a role, fund id, profile id or amount supplied by a browser.
 */
import {
  applyExemption,
  invitationRecipientError,
  isAuthoritativeSignature,
  investorHomeSummary,
  journeyFromReadiness,
  managerInvestorStatus,
  nextJourneyStep,
  verificationSummary,
} from "@/lib/investor-journey-model";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  amountError,
  canCloseInvestment,
  canConfirmAdmission,
  canInvestorFund,
  signingRequirementSatisfied,
  verificationAllowsSigning,
  deriveFundingStatus,
  fundingCatchUp,
  manualReceiptStageUpdate,
  determineOnboardingRequirements,
  invitationStatusForStage,
  invitationUsableError,
  isExceptionType,
  managerSafeView,
  matchBankActivity,
  outstandingRequirements,
  progressChecklist,
  queueBucket,
  signatureAttribution,
  stageTransitionError,
  validateQuestionnaire,
  type ExceptionType,
  type FundingStatus,
  type OfferingRequirements,
  type OnboardingStage,
  type Question,
  type RequirementResult,
  relatedPersonKycStatus,
} from "@/lib/investor-onboarding-model";
import {
  ENTITY_PROFILE_TYPES,
  GATING_RELATIONSHIP_ROLES,
  isInvestmentProfileType,
  type InvestmentProfileType,
} from "@/lib/identity-model";
import { isReconciledFunding } from "@/lib/funding-status";

import standardQuestions from "@/lib/standard-investor-questionnaire.json";
const STANDARD_QUESTIONNAIRE = { version: 1, status: "published", standard: true, questions: standardQuestions as Question[] };
const db = () => supabaseAdmin as any;
const nowIso = () => new Date().toISOString();

export function forbid(message: string): never {
  throw new Error(`Forbidden: ${message}`);
}
function fail(message: string): never {
  throw new Error(message);
}

// ------------------------------------------------------------------ actor

export type OnboardingActor = {
  userId: string;
  isStaff: boolean;
  managedOfferingIds: string[];
};

export async function onboardingActor(userId: string | null | undefined): Promise<OnboardingActor> {
  if (!userId) forbid("you are not signed in.");
  const { exactManagerFundIds, fundAccessDb } = await import("@/lib/fund-access.server");
  const [{ data: roles }, managedOfferingIds] = await Promise.all([
    db().from("user_roles").select("role").eq("user_id", userId),
    exactManagerFundIds(await fundAccessDb(), String(userId)),
  ]);
  const list = ((roles ?? []) as { role: string }[]).map((r) => String(r.role));
  return {
    userId: String(userId),
    isStaff: list.includes("admin"),
    managedOfferingIds,
  };
}

/**
 * Read access to one fund's investor roster. Managing stays with staff and exact-fund
 * managers; live exact-fund team access or active membership of the owning client
 * gives a read-only view. Every write keeps onboardingActor/canManageFundRecords.
 */
export async function fundRosterViewer(userId: string, offeringId: string): Promise<{ actor: OnboardingActor; readOnly: boolean; canAddInvestors: boolean }> {
  const actor = await onboardingActor(userId);
  const { fundRosterAccess } = await import("@/lib/investor-record-model");
  const managesFund = actor.managedOfferingIds.includes(offeringId);
  if (fundRosterAccess({ isStaff: actor.isStaff, managesFund, teamRosterView: false, activeClientMember: false }) === "manage") return { actor, readOnly: false, canAddInvestors: true };
  // "Manage investors" on the fund team: view the roster, add and invite; never edit or remove.
  const desk = await investorDeskActor(userId, offeringId).catch(() => null);
  if (desk?.viaTeam) return { actor, readOnly: true, canAddInvestors: true };
  const [{ liveGrants }, { hasFundTeamPermission }] = await Promise.all([import("@/lib/fund-team-access.functions"), import("@/lib/fund-team-access")]);
  const grants = (await liveGrants(db(), actor.userId)) as { offering_id: string; role: any }[];
  const teamRosterView = grants.some((g) => g.offering_id === offeringId && hasFundTeamPermission(g.role, "fund.roster.view"));
  let activeClientMember = false;
  if (!teamRosterView) {
    const { data: off } = await db().from("offerings").select("client_id").eq("id", offeringId).maybeSingle();
    if (off?.client_id) {
      const { data: cu } = await db().from("client_users").select("id").eq("user_id", actor.userId).eq("client_id", off.client_id).is("revoked_at", null).limit(1).maybeSingle();
      activeClientMember = Boolean(cu);
    }
  }
  const access = fundRosterAccess({ isStaff: false, managesFund: false, teamRosterView, activeClientMember });
  if (!access) forbid("you do not have access to this fund's investors.");
  return { actor, readOnly: true, canAddInvestors: false };
}

/**
 * Adding and inviting investors on one fund: staff, that fund's managers, or a listed
 * fund team member whose own login-linked entry has "Manage investors". The team path
 * never widens managedOfferingIds, so edits, removals, approvals, signing and money
 * keep their manager-only checks.
 */
export type InvestorDeskActor = OnboardingActor & { viaTeam: boolean };
export async function investorDeskActor(userId: string, offeringId: string): Promise<InvestorDeskActor> {
  const actor = await onboardingActor(userId);
  if (actor.isStaff || actor.managedOfferingIds.includes(offeringId)) return { ...actor, viaTeam: false };
  const { listedTeamManagesInvestors } = await import("@/lib/fund-team-access");
  const { data } = await db().from("fund_team_members").select("user_id, removed_at, team_role, permissions")
    .eq("offering_id", offeringId).eq("user_id", actor.userId).is("removed_at", null);
  if (((data ?? []) as any[]).some((r) => listedTeamManagesInvestors(r, actor.userId))) return { ...actor, viaTeam: true };
  forbid("you do not manage that fund.");
}

/** Accept & admit: Harmonious staff or a manager of this exact fund, never on their own investment. */
export async function assertAdmitter(userId: string, onboardingId: string): Promise<OnboardingActor & { role: "harmonious" | "fund_manager" }> {
  const actor = await onboardingActor(userId);
  const row = await onboardingRow(onboardingId);
  if (!actor.isStaff && !actor.managedOfferingIds.includes(row.offering_id)) forbid("Only Harmonious or this fund's manager may accept and admit investors.");
  if (row.investor_user_id && row.investor_user_id === actor.userId) forbid("Another authorized reviewer must accept your own investment.");
  return { ...actor, role: actor.isStaff ? "harmonious" : "fund_manager" };
}

export async function assertStaff(userId: string): Promise<OnboardingActor> {
  const actor = await onboardingActor(userId);
  if (!actor.isStaff) forbid("Harmonious investor operations authority is required.");
  return actor;
}

async function onboardingRow(onboardingId: string) {
  const { data } = await db()
    .from("investor_onboardings")
    .select("*")
    .eq("id", onboardingId)
    .maybeSingle();
  if (!data) fail("That investment was not found.");
  return data;
}

export type Access = { actor: OnboardingActor; row: any; role: "staff" | "investor" | "manager" };

/** Resolve actor → relationship → fund → investor → record, for every call. */
export async function assertOnboardingAccess(userId: string, onboardingId: string): Promise<Access> {
  const actor = await onboardingActor(userId);
  const row = await onboardingRow(onboardingId);
  if (actor.isStaff) return { actor, row, role: "staff" };
  if (row.investor_user_id === actor.userId) return { actor, row, role: "investor" };
  if (actor.managedOfferingIds.includes(row.offering_id)) return { actor, row, role: "manager" };
  forbid("this investment is not yours.");
}

async function assertInvestorOwns(userId: string, onboardingId: string) {
  const access = await assertOnboardingAccess(userId, onboardingId);
  // Staff access takes precedence in read views, but does not erase ownership
  // when that same person completes their own investment as an investor.
  if (access.row.investor_user_id !== access.actor.userId) forbid("only the investor can complete their own onboarding.");
  if (["closed", "declined", "cancelled"].includes(String(access.row.stage))) {
    fail("This investment can no longer be changed.");
  }
  return { ...access, role: "investor" as const };
}

async function recordEvent(input: {
  onboardingId: string | null;
  offeringId?: string | null;
  event: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  subjectTable?: string | null;
  subjectId?: string | null;
  detail?: Record<string, unknown>;
  actorUserId: string | null;
  actorRole?: string;
}) {
  const SLACK_EVENTS = ["questionnaire_submitted", "signature_completed", "investor_reports_funds_sent", "amount_requested", "verification_completed"];
  if (SLACK_EVENTS.includes(input.event)) {
    const automatic = input.actorRole === "system" || !input.actorUserId || input.detail?.["automatic"] === true;
    void (async () => {
      const slack = await import("@/lib/ops-slack-notify.server");
      // Name the investing party (never the login account), from the exact investment's profile.
      let party: string | null = null;
      if (input.onboardingId) {
        const { data: ob } = await db().from("investor_onboardings").select("investment_profile_id").eq("id", input.onboardingId).maybeSingle();
        if (ob?.investment_profile_id) {
          const { data: prof } = await db().from("investment_profiles").select("legal_name, display_label").eq("id", ob.investment_profile_id).maybeSingle();
          party = prof?.legal_name || prof?.display_label || null;
        }
      }
      const title = slack.investorEventTitle(input.event, party, automatic)!;
      await slack.notifySubmission({ kind: `investor_${input.event}`, title, offeringId: input.offeringId ?? null, submittedBy: automatic ? null : input.actorUserId, ref: input.onboardingId, path: input.offeringId ? `/ops/fund-setup/${input.offeringId}` : null, completed: ["questionnaire_submitted", "signature_completed", "tax_form_uploaded", "w9_uploaded"].includes(input.event), automatic });
    })().catch(() => null);
  }
  await db().from("investor_onboarding_events").insert({
    onboarding_id: input.onboardingId,
    offering_id: input.offeringId ?? null,
    event: input.event,
    from_status: input.fromStatus ?? null,
    to_status: input.toStatus ?? null,
    subject_table: input.subjectTable ?? null,
    subject_id: input.subjectId ?? null,
    detail: input.detail ?? {},
    actor_user_id: input.actorUserId,
    actor_role: input.actorRole ?? null,
  });
}

async function touch(onboardingId: string, patch: Record<string, unknown>) {
  const { error } = await db()
    .from("investor_onboardings")
    .update({ ...patch, last_activity_at: nowIso() })
    .eq("id", onboardingId);
  if (error) fail(error.message);
}

// ------------------------------------------------------------ the offering

/** A fund may only take investors once Phase A has launched it. */
export async function launchedOffering(offeringIdOrSlug: string) {
  const byId = await db()
    .from("offerings")
    .select("*")
    .or(`id.eq.${offeringIdOrSlug},slug.eq.${offeringIdOrSlug}`)
    .maybeSingle();
  const offering = byId.data;
  if (!offering) fail("That fund was not found.");
  const { data: setup } = await db()
    .from("fund_setups")
    .select("*")
    .eq("offering_id", offering.id)
    .maybeSingle();
  if (!setup || (setup.launch_state !== "ready" && !setup.launched_at)) {
    fail("This fund is not open for investor onboarding yet.");
  }
  return { offering, setup };
}

// Short-lived cache: fund requirements rarely change, and readiness views re-read them per investor.
const REQ_CACHE = new Map<string, { at: number; v: OfferingRequirements }>();
const REQ_TTL = 60_000;

export async function offeringRequirements(offeringId: string): Promise<OfferingRequirements> {
  const hit = REQ_CACHE.get(offeringId);
  if (hit && Date.now() - hit.at < REQ_TTL) return hit.v;
  const { requirements: v } = await currentOfferingRequirements(offeringId);
  REQ_CACHE.set(offeringId, { at: Date.now(), v });
  return v;
}

export async function currentOfferingRequirements(offeringId: string) {
  const [{ data: offering, error: offeringError }, { data: req, error: reqError }, { data: setup, error: setupError }] = await Promise.all([
    db().from("offerings").select("*").eq("id", offeringId).maybeSingle(),
    db().from("offering_requirements").select("*").eq("offering_id", offeringId).maybeSingle(),
    db().from("fund_setups").select("*").eq("offering_id", offeringId).maybeSingle(),
  ]);
  if (offeringError || reqError || setupError || !offering) fail("Fund requirements could not be verified.");
  let rules: Record<string, any> = {};
  if (setup?.id) {
    const { data: configs, error } = await db()
      .from("fund_eligibility_configs")
      .select("*")
      .eq("setup_id", setup.id)
      .eq("status", "approved")
      .order("version", { ascending: false })
      .limit(1);
    if (error) fail("Fund eligibility settings could not be verified.");
    rules = ((configs ?? [])[0]?.rules ?? {}) as Record<string, any>;
  }
  return { regType: offering.reg_type, requirements: requirementsFrom(offering, req, setup, rules) };
}

/** Pure: offering requirements from already-read rows. Shared by single and batch readiness. */
function requirementsFrom(offering: any, req: any, setup: any, rules: Record<string, any>): OfferingRequirements {
  return applyExemption({
    accreditationRequired: Boolean(req?.accreditation_required ?? rules['accreditationRequired'] ?? false),
    accreditationMethod: (req?.accreditation_verification ?? rules['accreditationMethod'] ?? null) as string | null,
    qualifiedPurchaserRequired: Boolean(rules['qualifiedPurchaserRequired'] ?? false),
    kycRequired: Boolean(req?.requires_person_kyc ?? true),
    kybRequired: Boolean(req?.requires_entity_kyb ?? true),
    amlRequired: Boolean(req?.requires_person_aml ?? true),
    taxDocumentRequired: Boolean(rules['taxDocumentRequired'] ?? true),
    // Platform rule: every investor on every fund completes the investor questionnaire.
    subscriptionQuestionnaireRequired: true,
    minInvestmentCents: currentFundMinimum(offering?.min_investment_cents, setup?.min_investment_cents) || null,
    maxInvestmentCents: (rules['maxInvestmentCents'] as number | undefined) ?? null,
    remainingCapacityCents: null,
    permittedJurisdictions: (rules['permittedJurisdictions'] as string[] | undefined) ?? null,
    permittedProfileTypes: (rules['permittedProfileTypes'] as string[] | undefined) ?? null,
    foreignInvestorsPermitted: rules['foreignInvestorsPermitted'] !== false,
  }, (offering as any)?.reg_type ?? null);
}

// Short-lived cache: a fund's document list is the same for every investor on it.
const DOCS_CACHE = new Map<string, { at: number; v: any[] }>();
const DOCS_TTL = 60_000;

async function offeringDocsCached(offeringId: string): Promise<any[]> {
  const hit = DOCS_CACHE.get(offeringId);
  if (hit && Date.now() - hit.at < DOCS_TTL) return hit.v;
  const { data } = await db()
    .from("offering_documents")
    .select("id, title, doc_type, document_category, sort_order, requires_signature, applies_to, usage, applicability, active_version")
    .eq("offering_id", offeringId);
  const v = (data ?? []) as any[];
  DOCS_CACHE.set(offeringId, { at: Date.now(), v });
  return v;
}

// ------------------------------------------------------------ facts

const onlyOne = (list: any[] | undefined) => (list && list.length === 1 ? list[0] : null); // maybeSingle semantics

/**
 * Every read readiness needs, for many onboardings at once: one request per table (IDs chunked
 * 100 at a time, at most 4 in flight). Throws on any failed read — never returns empty facts.
 * Single-investor readiness calls this with one row, so both paths share one implementation.
 */
async function loadSignatureHolds(d: any, ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)]; const held = new Set<string>();
  for (let i = 0; i < unique.length; i += 100) {
    let offset = 0;
    for (;;) {
      const { data, error } = await d.from("signature_update_requests").select("id, onboarding_id")
        .in("onboarding_id", unique.slice(i, i + 100)).eq("status", "open").order("id").range(offset, offset + 999);
      if (error) fail("Updated signature requests could not be checked. Please try again.");
      if (!data?.length) break;
      for (const r of data) held.add(String(r.onboarding_id));
      offset += data.length;
    }
  }
  return held;
}

/** Canonical exact-investment verification, reused by transfer displays and approval. */
export async function transferRecipientVerification(row: any, inputs?: ReadinessInputs): Promise<string | null> {
  const I = inputs ?? await loadReadinessInputs([row]);
  // This transfer requirement applies even if the fund ordinarily makes personal checks optional.
  const requirements = new Map(I.requirements);
  const existing = requirements.get(String(row.offering_id)) ?? [{}];
  requirements.set(String(row.offering_id), existing.map((r: any) => ({ ...r, requires_person_kyc: true, requires_person_aml: true })));
  const facts = await gatherFacts(row, { ...I, requirements });
  return transferVerificationProblem(facts.requirements);
}

export async function loadReadinessInputs(rows: any[]) {
  const { readIn, groupBy, loadStage2Inputs } = await import("@/lib/onboarding-compliance.server");
  const { loadProvenanceMany } = await import("@/lib/prepared-investor.server");
  const { latestPriors } = await import("@/lib/prior-subscription.server");
  const d = db();
  const offIds = rows.map((r) => r.offering_id);
  const profIds = rows.map((r) => r.investment_profile_id);
  const appIds = rows.map((r) => r.application_id);
  const obIds = rows.map((r) => r.id);
  const [offs, reqs, setups, pById, pByUser, profiles, evs, rels, accs, taxes, sigsA, sigsP, docs, acks, snaps, excs, prov, priors, stage2, resignOpen, ownVersions, signatureHolds] = await Promise.all([
    readIn(offIds, (c) => d.from("offerings").select("*").in("id", c)),
    readIn(offIds, (c) => d.from("offering_requirements").select("*").in("offering_id", c)),
    readIn(offIds, (c) => d.from("fund_setups").select("*").in("offering_id", c)),
    readIn(rows.map((r) => r.person_id), (c) => d.from("persons").select("*").in("id", c)),
    readIn(rows.filter((r) => !r.person_id).map((r) => r.investor_user_id), (c) => d.from("persons").select("*").in("user_id", c)),
    readIn(profIds, (c) => d.from("investment_profiles").select("*").in("id", c)),
    readIn(profIds, (c) => d.from("entity_verifications").select("*").in("profile_id", c)),
    readIn(profIds, (c) => d.from("investment_profile_relationships").select("*").in("profile_id", c)),
    readIn(appIds, (c) => d.from("accreditation_records").select("*").in("application_id", c)),
    readIn(profIds, (c) => d.from("investor_tax_profiles").select("*").in("investment_profile_id", c)),
    readIn(appIds, (c) => d.from("document_signatures").select("*").in("application_id", c)),
    readIn(profIds, (c) => d.from("document_signatures").select("*").in("investment_profile_id", c)),
    readIn(offIds, (c) => d.from("offering_documents").select("id, offering_id, title, doc_type, document_category, sort_order, requires_signature, applies_to, usage, applicability, active_version, current_version, removed_at").in("offering_id", c)),
    readIn(obIds, (c) => d.from("investment_document_acknowledgments").select("onboarding_id, offering_document_id, version").in("onboarding_id", c)),
    readIn(obIds, (c) => d.from("investor_document_snapshots").select("id, onboarding_id, status").in("onboarding_id", c)),
    readIn(obIds, (c) => d.from("investor_onboarding_exceptions").select("*").in("onboarding_id", c).eq("status", "open")),
    loadProvenanceMany(d, rows),
    latestPriors([...new Set(obIds)]),
    loadStage2Inputs(rows.filter((r) => r.investment_profile_id)),
    readIn(obIds, (c) => d.from("offering_document_resign_items").select("onboarding_id, offering_document_id").in("onboarding_id", c).eq("status", "open")),
    readIn(obIds, (c) => d.from("offering_document_versions").select("offering_document_id, target_onboarding_id").eq("rollout_scope", "single").in("target_onboarding_id", c)),
    loadSignatureHolds(d, obIds),
  ]);
  // Profile accreditations and uploaded profile documents, read once for every row.
  const DOC_COLS = "id, file_name, doc_kind, uploaded_at, review_status, review_note, investment_profile_id, onboarding_id, user_id, prepared_for_person_id";
  const personIds = [...new Set([...pById, ...pByUser].map((p: any) => String(p.id)))];
  const [relPersons, profAccs, accProofs, docsByProfile, legacyDocs, kycRows, completionQuestions, signers, timingChanges, firstSigned] = await Promise.all([
    // A listed owner or trustee who already passed their own check counts, even when listed afterwards.
    readIn(rels.map((r: any) => r.person_id), (c) => d.from("persons").select("id, kyc_status, aml_status, merged_into_person_id").in("id", c)),
    readIn(profIds, (c) => d.from("profile_accreditations").select("profile_id, status, verification_method, verified_at, expires_at, offering_id").in("profile_id", c)),
    // Legacy accreditation evidence, read once for the whole batch rather than once per investor.
    readIn(appIds, (c) => d.from("accreditation_documents").select("id, application_id").in("application_id", c)),
    readIn(profIds, (c) => d.from("investor_documents").select(DOC_COLS).in("investment_profile_id", c)),
    readIn(rows.filter((r) => r.investment_profile_id && r.investor_user_id).map((r) => r.id), (c) => d.from("investor_documents").select(DOC_COLS).is("investment_profile_id", null).in("onboarding_id", c)),
    readIn(personIds, (c) => d.from("kyc_verifications").select("person_id, provider_decision, liveness_status, face_match_status, verified_full_name, completed_at, harmonious_decision_reason").in("person_id", c)),
    (await import("@/lib/questionnaire-completion.server")).loadCompletionQuestions(d, offIds),
    // Read once for every row: these three were read again for each investor, which made fund and
    // Operations pages send thousands of requests and slowed every other page while they ran.
    readIn(appIds, (c) => d.from("document_signature_signers").select("application_id, signature_id, role_key, required, status").in("application_id", c)),
    readIn(offIds, (c) => d.from("offering_countersign_timing_events").select("offering_id, changed_at").in("offering_id", c).order("changed_at", { ascending: false })),
    readIn(rows.filter((r) => !r.approved_to_fund_at).map((r) => r.id), (c) => d.from("investor_onboarding_events").select("onboarding_id, created_at").in("onboarding_id", c).eq("event", "signature_completed").order("created_at", { ascending: true })),
  ]);
  const timingChangedAt = new Map<string, string>();
  for (const e of timingChanges) { const k = String(e.offering_id); if (!timingChangedAt.has(k) || String(e.changed_at) > timingChangedAt.get(k)!) timingChangedAt.set(k, String(e.changed_at)); }
  const firstSignedAt = new Map<string, string>();
  for (const e of firstSigned) { const k = String(e.onboarding_id); if (!firstSignedAt.has(k) || String(e.created_at) < firstSignedAt.get(k)!) firstSignedAt.set(k, String(e.created_at)); }
  const configs = await readIn(setups.map((s) => s.id), (c) => d.from("fund_eligibility_configs").select("*").in("setup_id", c).eq("status", "approved").order("version", { ascending: false }));
  const sigs = new Map<string, any>();
  for (const s of [...sigsA, ...sigsP]) if (!sigs.has(s.id)) sigs.set(s.id, s);
  const strip = (list: any[] | undefined, key: string) => (list ?? []).map((x) => { const y = { ...x }; delete y[key]; return y; });
  return {
    offerings: new Map(offs.map((o) => [String(o.id), o])),
    requirements: groupBy(reqs, "offering_id"),
    setups: groupBy(setups, "offering_id"),
    configs: groupBy(configs, "setup_id"),
    personsById: new Map(pById.map((p) => [String(p.id), p])),
    // Merged-away duplicates are not real people; ignoring them matches the manager and Operations reader.
    personsByUser: groupBy(pByUser.filter((p: any) => !p.merged_into_person_id), "user_id"),
    profiles: new Map(profiles.map((p) => [String(p.id), p])),
    entities: groupBy(evs, "profile_id"),
    related: groupBy(rels, "profile_id"),
    relatedPersons: new Map(relPersons.map((p: any) => [String(p.id), p])),
    accreditations: groupBy(accs, "application_id"),
    taxProfiles: groupBy(taxes, "investment_profile_id"),
    signatures: [...sigs.values()],
    docs: groupBy(docs, "offering_id"),
    acks: groupBy(acks, "onboarding_id"),
    snaps: groupBy(snaps, "onboarding_id"),
    signers: groupBy(signers, "application_id"),
    timingChangedAt,
    firstSignedAt,
    signatureHolds,
    resignOpen: groupBy(resignOpen, "onboarding_id"),
    ownVersions: groupBy(ownVersions, "target_onboarding_id"),
    exceptions: groupBy(excs, "onboarding_id"),
    provenance: prov,
    priors,
    outside: await (await import("@/lib/prior-signed-documents.server")).outsideSubscriptionStates(d, obIds),
    stage2,
    profileAccreditations: groupBy(profAccs, "profile_id"),
    accreditationDocuments: groupBy(accProofs, "application_id"),
    profileDocuments: [...docsByProfile, ...legacyDocs],
    completionQuestions,
    kycByPerson: groupBy(kycRows, "person_id"),
    // Signed couple consents, read only for couples where one person acts for both.
    jointConsents: new Set((await readIn(profiles.filter((p: any) => p.couple_mode === "one_acts").map((p: any) => p.id), (c) =>
      d.from("joint_account_consents").select("profile_id").in("profile_id", c).not("signed_at", "is", null).is("withdrawn_at", null))).map((r: any) => String(r.profile_id))),
    // Login identity check is the person's one identity check: same source as the review screen.
    loginChecks: groupBy(
      await readIn([...new Set(rows.map((r) => r.investor_user_id).filter(Boolean))], (c) =>
        d.from("account_identity_checks").select("user_id, status, created_at").in("user_id", c).order("created_at", { ascending: false })),
      "user_id",
    ),
    strip,
  };
}

/** Identity status every screen agrees on: the latest login check's real result, else the person record. */
export function effectiveKycStatus(personKyc: string | null | undefined, loginChecks: { status: string | null }[] | undefined): string | null {
  const latest = (loginChecks ?? [])[0];
  const s = String(latest?.status ?? "").toLowerCase();
  if (["approved", "review", "declined", "expired", "sent_back"].includes(s)) {
    if (s === "approved") return "approved";
    if (s === "review") return personKyc === "approved" ? "approved" : "review";
  }
  return personKyc ?? null;
}
export type ReadinessInputs = Awaited<ReturnType<typeof loadReadinessInputs>>;

/**
 * True only when identity sessions exist for the person and none was ever
 * submitted to the provider (no decision, no liveness, no face match, no name).
 * Such a check has nothing for compliance to review, so the investor must be
 * able to start again instead of waiting forever.
 */
export function kycNeverSubmitted(list: any[] | undefined): boolean {
  // Investment copies replaced by the person's login identity check are not unfinished work.
  list = (list ?? []).filter((k) => !/^Replaced by the person's identity check/i.test(String(k?.harmonious_decision_reason ?? "")));
  if (list.length === 0) return false;
  const touched = (v: unknown) => v != null && !["", "not_started", "none"].includes(String(v).toLowerCase());
  return list.every((k) => !touched(k.provider_decision) && !touched(k.liveness_status) && !touched(k.face_match_status) && !k.verified_full_name && !k.completed_at);
}

async function gatherFacts(row: any, inputs?: ReadinessInputs) {
  const I = inputs ?? (await loadReadinessInputs([row]));
  const off = I.offerings.get(String(row.offering_id)) ?? null;
  const setup = onlyOne(I.setups.get(String(row.offering_id)));
  const offering = requirementsFrom(
    off,
    onlyOne(I.requirements.get(String(row.offering_id))),
    setup,
    (setup?.id ? (I.configs.get(String(setup.id))?.[0]?.rules ?? {}) : {}) as Record<string, any>,
  );

  const person = row.person_id ? (I.personsById.get(String(row.person_id)) ?? null) : onlyOne(I.personsByUser.get(String(row.investor_user_id)));

  let profile: any = null;
  let entity: any = null;
  let related: any[] = [];
  if (row.investment_profile_id) {
    profile = I.profiles.get(String(row.investment_profile_id)) ?? null;
    entity = onlyOne(I.entities.get(String(row.investment_profile_id)));
    related = I.related.get(String(row.investment_profile_id)) ?? [];
  }

  const accreditations = row.application_id ? (I.accreditations.get(String(row.application_id)) ?? []) : [];
  const taxProfiles = row.investment_profile_id ? (I.taxProfiles.get(String(row.investment_profile_id)) ?? []) : [];
  const signatures = row.application_id || row.investment_profile_id
    ? I.signatures.filter((s) => (row.application_id && s.application_id === row.application_id) || (row.investment_profile_id && s.investment_profile_id === row.investment_profile_id))
    : [];
  const offeringDocs = I.strip(I.docs.get(String(row.offering_id)), "offering_id");

  // Investor-confirmed facts outrank prepared values; unreviewed prepared values never drive requirements.
  // A failed provenance read now throws in the loader instead of silently dropping confirmed facts.
  const { effectiveResolverFacts, docApplies, confirmedFacts } = await import("@/lib/prepared-investor-workflow");
  const prov = I.provenance.get(String(row.id))?.prov ?? {};
  const confirmed = confirmedFacts(prov);
  const eff = effectiveResolverFacts(
    { profileType: profile?.profile_type ?? null, requestedAmountCents: investmentAmountCents(row), country: person?.residence_country ?? null, typeConfirmedAt: (profile as any)?.type_confirmed_at ?? null },
    confirmed,
    { profileTypeReviewedAt: prov["profile_type"]?.reviewedAt ?? null },
  );
  const { documentApplies, documentObligations, retainedDocumentCompletion, investorVisibleDocument } = await import("@/lib/offering-document-model");
  // Legacy profile rule plus Fund Setup applicability (profile type and class).
  // Only documents in use reach an investor; what they already acknowledged, signed or were sent keeps showing.
  const keptDocIds = new Set<string>([
    ...((I.acks.get(String(row.id)) ?? []) as any[]).map((a) => String(a.offering_document_id)),
    ...((signatures ?? []) as any[]).filter((s) => s.offering_document_id && !s.cancelled_at).map((s) => String(s.offering_document_id)),
    ...(((I as any).ownVersions?.get(String(row.id)) ?? []) as any[]).map((v) => String(v.offering_document_id)),
  ]);
  const applicableDocs = ((offeringDocs ?? []) as any[]).filter(
    (d) =>
      investorVisibleDocument(d, keptDocIds.has(String(d.id))) &&
      docApplies(d.applies_to, eff.profileType) &&
      documentApplies(d.applicability, { profileType: eff.profileType ?? null, classKey: row.offering_class_key ?? null }),
  );
  const obligations = documentObligations(
    applicableDocs.map((d) => ({ id: String(d.id), usage: d.usage ?? null, legacyRequiresSignature: Boolean(d.requires_signature), activeVersion: d.active_version ?? null })),
  );
  // The fund chooses how the Subscription Agreement is signed. Through the questionnaire and final
  // step, the agreement needs no signing window; every other signature document still does.
  const qsub = await import("./questionnaire-subscription");
  // An investor divided between classes signs one agreement per class when the fund chose that.
  const classSigning = await (await import("./class-agreements.server")).classSigningFacts(db(), row, off);
  const questionnaireSigning = !classSigning.applies && qsub.subscriptionSignedByQuestionnaire(
    row.executed_snapshot,
    applicableDocs.map((d) => ({ id: String(d.id), category: d.document_category ?? d.doc_type, requiresSignature: obligations.needsSignature.some((x) => x.id === String(d.id)) })),
    off?.subscription_signing_method ?? null,
  );
  obligations.needsSignature = qsub.withoutQuestionnaireSignedAgreement(obligations.needsSignature, applicableDocs.map((d) => ({ id: String(d.id), category: d.document_category ?? d.doc_type })), questionnaireSigning || classSigning.applies);
  const ackList = (I.strip(I.acks.get(String(row.id)), "onboarding_id") as any[]).map((a) => ({ documentId: String(a.offering_document_id), version: Number(a.version) }));

  const profileAccreditations = row.investment_profile_id ? I.strip(I.profileAccreditations.get(String(row.investment_profile_id)), "profile_id") : [];
  const reusableAccreditation = reusableProfileAccreditation(profileAccreditations ?? [], row.offering_id);
  const accreditation = reusableAccreditation
    ? { ...reusableAccreditation, method: reusableAccreditation.verification_method }
    : ((accreditations ?? []) as any[])[0] ?? null;
  const tax = ((taxProfiles ?? []) as any[])[0] ?? null;
  // Only completion evidence written by the verified signing webhook counts.
  const docScope = {
    offeringDocumentIds: applicableDocs.map((d) => String(d.id)),
    investmentProfileId: (row.investment_profile_id ?? null) as string | null,
    applicationId: (row.application_id ?? null) as string | null,
  };
  // A completion only counts for the document version that is still current.
  const snapRows = I.snaps.get(String(row.id)) ?? [];
  const deadSnaps = new Set(((snapRows ?? []) as any[]).filter((x) => x.status === "stale" || x.status === "superseded").map((x) => x.id));
  const completedSignatures = ((signatures ?? []) as any[]).filter(
    (sig) => isAuthoritativeSignature(sig, docScope) && !(sig.snapshot_id && deadSnaps.has(sig.snapshot_id)),
  );
  // Reference-only and acknowledgment documents never require a signature.
  const signIds = new Set(obligations.needsSignature.map((d) => d.id));
  const signedIds = new Set(completedSignatures.map((sig) => sig.offering_document_id).filter(Boolean));
  // "New investors only" replacements never reopen what an investor already completed for this investment.
  const retained = retainedDocumentCompletion({
    needsAck: obligations.needsAck,
    needsSignature: obligations.needsSignature,
    acks: ackList,
    signedDocumentIds: new Set([...signedIds].map(String)),
    hasSigned: completedSignatures.length > 0,
    openResignDocumentIds: new Set(((I as any).resignOpen?.get(String(row.id)) ?? []).map((x: any) => String(x.offering_document_id))),
  });
  const acksDone = obligations.needsAck.length === 0 || retained.acksDone;
  const allSigned = completedSignatures.length > 0 && retained.signaturesDone;
  const signedCount = allSigned ? completedSignatures.length : 0;

  const profileType = String(eff.profileType ?? "");
  const isEntity = ENTITY_PROFILE_TYPES.has(profileType as InvestmentProfileType);

  const gatingPeople = related
    .filter((r) => GATING_RELATIONSHIP_ROLES.has(r.role))
    .map((r) => ({
      role: String(r.role),
      personId: r.person_id as string | null,
      kycStatus: relatedPersonKycStatus(r.verification_status, r.person_id ? I.relatedPersons.get(String(r.person_id)) : null),
      signer: Boolean(r.is_authorized_signer),
      ownershipPercent: r.ownership_percent == null ? null : Number(r.ownership_percent),
    }));

  const { resolveStage2 } = await import("@/lib/onboarding-compliance.server");
  const stage2 = row.investment_profile_id
    ? await resolveStage2({
        onboarding: row,
        profileType: eff.profileType,
        tax,
        person,
        nowIso: nowIso(),
        taxRequired: offering.taxDocumentRequired,
      }, I.stage2)
    : null;

  const scopedUploads = selectProfileDocumentEvidence(I.profileDocuments, row);
  const proofUploads = scopedUploads.filter((u: any) => u.doc_kind === "accreditation_proof");
  const submittedProof = proofUploads.some((u: any) => !["rejected", "needs_followup"].includes(String(u.review_status ?? "new")));
  const acceptedProof = proofUploads.some((u: any) => ["accepted", "approved"].includes(String(u.review_status ?? "")));
  const legacyProof = row.application_id && ((I as any).accreditationDocuments?.get(String(row.application_id)) ?? []).length > 0;
  const accreditationApproved = ["approved", "verified", "valid"].includes(String(accreditation?.status ?? "").toLowerCase());
  // Approved profile evidence must be reviewed; a pending submission may permit signing only.
  const accreditationProofProvided = Boolean(legacyProof || acceptedProof || (!accreditationApproved && submittedProof));

  const requirements = outsideSignedRequirements(determineOnboardingRequirements({
    compliance: stage2
      ? {
          tax: stage2.taxState,
          taxClassification: stage2.taxClassificationState,
          bsaAml: stage2.amlState,
          badActor: stage2.badActorState,
          offeringEligibility: stage2.eligibilityState,
          certifications: stage2.certificationState,
        }
      : undefined,
    offering,
    person: {
      personId: person?.id ?? null,
      kycStatus: effectiveKycStatus(person?.kyc_status ?? null, row.investor_user_id ? (I as any).loginChecks?.get(String(row.investor_user_id)) : undefined),
      kycExpiresAt: person?.reverification_due_at ?? null,
      amlStatus: person?.aml_status ?? null,
      amlCompletedAt: person?.aml_screened_at ?? null,
      countryOfResidence: eff.country,
      kycUnfinished: kycNeverSubmitted(person?.id ? I.kycByPerson?.get(String(person.id)) : undefined),
    },
    profile: profile
      ? {
          profileId: profile.id,
          profileType: eff.profileType,
          kybStatus: entity?.kyb_status ?? null,
          taxIdType: (profile as any).tax_id_type ?? null,
          entityAmlStatus: entity?.entity_aml_status ?? null,
          entityVerificationExpiresAt: entity?.expires_at ?? null,
          relatedPeople: gatingPeople,
          noOwnersOver25: (profile as any).details?.kyc?.no_owners_over_25 === true,
          coupleMode: (profile as any).couple_mode ?? null,
          jointConsentSigned: Boolean((I as any).jointConsents?.has(String(profile.id))),
          trustRegistered: (profile as any).trust_registered ?? null,
          // An uploaded proof not yet reviewed waits on staff, not the investor.
          accreditationStatus: accreditation?.status
            ?? (proofUploads.some((u: any) => ["new", "pending", "submitted", "in_review", null, undefined].includes(u.review_status))
              ? "pending_review" : null),
          accreditationExpiresAt: accreditation?.expires_at ?? null,
          accreditationMethod: accreditation?.method ?? null,
          accreditationProofProvided,
          taxFormStatus: tax?.documentation_status ?? null,
          taxFormExpiresOn: tax?.documentation_expires_on ?? null,
          taxClassification: tax?.classification ?? null,
          isForeign: String(tax?.classification ?? "") === "foreign",
          jurisdiction: entity?.formation_jurisdiction ?? person?.residence_country ?? null,
        }
      : null,
    subscription: {
      requestedAmountCents: eff.requestedAmountCents,
      questionnaireVersion: row.questionnaire_version,
      questionnaireComplete: questionnaireCompletion({ submittedAt: row.questionnaire_submitted_at, version: row.questionnaire_version, questions: I.completionQuestions.get(String(row.offering_id)) ?? null, answers: row.questionnaire_responses, profileType: eff.profileType, startedAt: row.created_at ?? null }).complete,
      documentsPrepared: Boolean(row.document_template_version) && acksDone,
      signatureStatus: signedCount > 0 ? "completed" : null,
      fundingStatus: row.funding_status,
    },
    nowIso: nowIso(),
  }), I.outside?.get(String(row.id)));

  const { investorDocumentRank } = await import("@/lib/offering-document-model");
  const uploads = scopedUploads;
  const { businessDocumentEvidence, withBusinessDocuments } = await import("@/lib/business-documents");
  // Business/trust papers: same combined reader as the verification page (profile Documents + verification uploads).
  const bizEntity = row.investment_profile_id ? (I.entities.get(String(row.investment_profile_id)) ?? [])[0] : null;
  const evidence = withBusinessDocuments(uploads.map((u) => ({ kind: u.doc_kind, status: u.review_status })),
    businessDocumentEvidence(uploads, bizEntity?.formation_documents, eff.profileType ?? null));
  const profileDocs = profileDocumentRequirements(eff.profileType ?? null, requirements, evidence, offering.accreditationMethod);
  const missingEntityDocs = profileDocs.filter((r) => r.kind !== "accreditation_proof" && !r.received);
  if (missingEntityDocs.length) {
    const entityRequirement = requirements.find((r) => r.key === "entity_verification");
    if (entityRequirement && entityRequirement.state !== "valid") {
      entityRequirement.state = "missing";
      entityRequirement.reason = `Upload: ${missingEntityDocs.map((r) => r.label).join(", ")}.`;
    }
  }
  // Investor signed every required document and only the fund's countersignature is left:
  // say so and hand the step to the fund. The step itself stays open until the fund signs.
  const sigReqRow = requirements.find((r) => r.key === "signature");
  const { questionnaireAnswersHash, finalQuestionnaireSubscriptionConfirmed } = qsub;
  if (sigReqRow && questionnaireSigning) {
    // Signing another document never stands in for the agreement: only the investor's final confirmation does.
    const confirmed = retained.signaturesDone && Boolean(row.executed_snapshot) && finalQuestionnaireSubscriptionConfirmed(row.executed_snapshot, row.investor_user_id, await questionnaireAnswersHash(row.questionnaire_responses ?? {}));
    sigReqRow.state = confirmed ? "valid" : "missing";
    sigReqRow.reason = confirmed ? "Questionnaire and final subscription confirmation signed by the investor." : "The Subscription Agreement is signed with the questionnaire and at the final Submit subscription step.";
  }
  if (sigReqRow && classSigning.applies) {
    // Each class has its own agreement; one signed class never stands in for another, nor does any other document.
    const done = retained.signaturesDone && classSigning.complete;
    sigReqRow.state = done ? "valid" : "missing";
    sigReqRow.reason = done ? "The investor signed the agreement for each class." : "Each class has its own agreement. Sign the agreement for each class on the investment page.";
  }
  if (sigReqRow && sigReqRow.state === "missing" && row.application_id && obligations.needsSignature.length) {
    const investorSide = investorSideSignedFrom(
      I.signatures.filter((s) => s.application_id === row.application_id),
      I.signers.get(String(row.application_id)) ?? [],
      I.snaps.get(String(row.id)) ?? [],
    );
    const waitingFund = obligations.needsSignature.filter((d) => !signedIds.has(d.id));
    if (waitingFund.length && waitingFund.every((d) => investorSide.has(String(d.id)))) {
      sigReqRow.awaitingCountersign = true;
      sigReqRow.reason = "Investor signed: awaiting fund countersignature.";
    }
  }
  const ackedIds = new Set((obligations.needsAck.length || retained.retainedIds.length ? ackList : []).map((a) => a.documentId));
  const ackIds = new Set(obligations.needsAck.map((x) => x.id));
  const documents = applicableDocs
    .map((d) => ({
      id: String(d.id),
      title: String(d.title ?? d.doc_type ?? "Document"),
      category: (d.document_category ?? d.doc_type ?? null) as string | null,
      requiresSignature: signIds.has(String(d.id)),
      requiresAcknowledgment: ackIds.has(String(d.id)),
      acknowledged: ackedIds.has(String(d.id)),
      signed: signedIds.has(d.id),
      rank: investorDocumentRank(d.document_category, d.doc_type),
      sort: Number(d.sort_order ?? 0),
    }))
    .sort((a, b) => a.rank - b.rank || a.sort - b.sort);
  let countersignTiming = (await import("@/lib/countersign-timing")).parseCountersignTiming(off?.countersign_timing);
  if (countersignTiming !== "pause" && !row.approved_to_fund_at) {
    // A timing change only applies to investors who hadn't signed yet when it changed.
    const changedAt = I.timingChangedAt.get(String(row.offering_id));
    const signedAt = I.firstSignedAt.get(String(row.id));
    if (changedAt && signedAt && signedAt < changedAt) countersignTiming = "pause";
  }
  return { offering, person, profile, entity, related, accreditation, tax, requirements: signatureHoldRequirements(requirements, I.signatureHolds.has(String(row.id))), isEntity, documents, completedSignatures, countersignTiming, questionnaireSigning, classSigning, otherSignaturesDone: retained.signaturesDone };
}

async function openExceptions(onboardingId: string) {
  const { data } = await db()
    .from("investor_onboarding_exceptions")
    .select("*")
    .eq("onboarding_id", onboardingId)
    .eq("status", "open");
  return (data ?? []) as any[];
}

// ----------------------------------------------------- investor journey

/** Public landing information. Approved, investor-facing fields only. */
export async function offeringLanding(slugOrId: string) {
  const { offering, setup } = await launchedOffering(slugOrId);
  return {
    offeringId: offering.id as string,
    slug: offering.slug as string,
    name: (setup.display_name ?? offering.name) as string,
    legalName: (offering.legal_entity_name ?? null) as string | null,
    description: (offering.description ?? setup.investment_strategy ?? null) as string | null,
    minInvestmentCents: currentFundMinimum(offering.min_investment_cents, setup.min_investment_cents),
    structure: setup.structure as string,
    targetClose: setup.target_close as string | null,
    onboardingUrl: setup.investor_onboarding_url as string | null,
  };
}

export async function startOnboarding(
  userId: string,
  input: { slugOrId: string; invitationToken?: string | null | undefined },
) {
  const actor = await onboardingActor(userId);
  const { offering } = await launchedOffering(input.slugOrId);

  let invitation: any = null;
  if (input.invitationToken) {
    const { data } = await db()
      .from("fund_invitations")
      .select("*")
      .eq("token", input.invitationToken)
      .maybeSingle();
    const problem = invitationUsableError(data, nowIso());
    if (problem) fail(problem);
    if (data.offering_id !== offering.id) fail("That invitation is for a different fund.");
    const { data: me } = await db().auth.admin.getUserById(actor.userId);
    const wrongPerson = invitationRecipientError(data.email, me?.user?.email ?? null);
    if (wrongPerson) fail(wrongPerson);
    invitation = data;
    // An invitation never grants access on its own: it only carries the
    // intended amount forward once the caller is authenticated.
  }

  // Continue records Harmonious or a Fund Manager prepared before sign-in.
  let claim: { review?: boolean; reviewOfferingIds?: string[] } = {};
  try {
    const { claimPreparedRecords } = await import("@/lib/investor-record.server");
    claim = await claimPreparedRecords(actor.userId);
  } catch (e) {
    console.error("[onboard] prepared-record claim skipped", (e as Error).message);
  }

  // An invitation that already produced this person's closed investment opens
  // that investment again; it never starts a second one in the same Fund.
  if (invitation) {
    const { data: done } = await db()
      .from("investor_onboardings")
      .select("id")
      .eq("offering_id", offering.id)
      .eq("investor_user_id", actor.userId)
      .eq("invitation_id", invitation.id)
      .eq("stage", "closed")
      .is("removed_at", null)
      .order("created_at", { ascending: false })
      .limit(1);
    const closed = ((done ?? []) as any[])[0];
    if (closed) return { onboardingId: closed.id as string, resumed: true, pendingReview: false, completed: true };
  }

  const { data: existing } = await db()
    .from("investor_onboardings")
    .select("*")
    .eq("offering_id", offering.id)
    .eq("investor_user_id", actor.userId)
    .not("stage", "in", "(closed,declined,cancelled)")
    .order("created_at", { ascending: false })
    .limit(1);
  const open = ((existing ?? []) as any[])[0];
  if (open) {
    if (!open.person_id) { try { await linkPersonIfMissing(open); } catch (e) { console.error("[onboard] person link skipped", (e as Error).message); } }
    return { onboardingId: open.id as string, resumed: true, pendingReview: false };
  }
  // A prepared investment in this Fund may be theirs but can't be linked safely:
  // wait for Harmonious instead of creating a duplicate.
  if (claim.review && claim.reviewOfferingIds?.includes(offering.id)) {
    return { onboardingId: null as string | null, resumed: false, pendingReview: true };
  }

  const { data: person } = await db()
    .from("persons")
    .select("id")
    .eq("user_id", actor.userId)
    .maybeSingle();
  // Someone who set up their own account from the fund's link has no record yet: create it
  // now so the investment, identity check and screening all attach to the same person.
  let personId = (person?.id ?? null) as string | null;
  if (!personId && !claim.review) {
    try { personId = await ensureInvestorLoginPerson(actor.userId); } catch (e) { console.error("[onboard] person create skipped", (e as Error).message); }
  }

  const { data: created, error } = await db()
    .from("investor_onboardings")
    .insert({
      offering_id: offering.id,
      investor_user_id: actor.userId,
      person_id: personId,
      invitation_id: invitation?.id ?? null,
      requested_amount_cents: invitation?.intended_amount_cents ?? null,
      stage: "started",
    })
    .select("*")
    .single();
  if (error) {
    // A concurrent retry already opened it: return that one (idempotent).
    if ((error as any).code === "23505") {
      const { data: again } = await db().from("investor_onboardings").select("id").eq("offering_id", offering.id).eq("investor_user_id", actor.userId).not("stage", "in", "(closed,declined,cancelled)").order("created_at", { ascending: false }).limit(1);
      const row = ((again ?? []) as any[])[0];
      if (row) return { onboardingId: row.id as string, resumed: true, pendingReview: false };
    }
    fail(error.message);
  }

  if (invitation) {
    await db()
      .from("fund_invitations")
      .update({ onboarding_status: "account_created" })
      .eq("id", invitation.id);
  }
  await recordEvent({
    onboardingId: created.id,
    offeringId: offering.id,
    event: "onboarding_started",
    toStatus: "started",
    actorUserId: actor.userId,
    actorRole: "investor",
    detail: { invitationId: invitation?.id ?? null },
  });
  return { onboardingId: created.id as string, resumed: false, pendingReview: false };
}

/** The profiles this person may invest through, plus what they may create. */
export async function eligibleProfiles(userId: string) {
  const actor = await onboardingActor(userId);
  const { data } = await db()
    .from("investment_profiles")
    .select("id, display_label, profile_type, legal_name, status")
    .eq("owner_user_id", actor.userId)
    .order("created_at", { ascending: true });
  // Facts already on file start a new personal profile; the investor confirms them. Never tax ID numbers.
  const { ownKnownFacts } = await import("@/lib/known-person-facts.server");
  const known = await ownKnownFacts(actor.userId).catch(() => null);
  return { profiles: (data ?? []) as any[], known };
}

export async function chooseProfile(
  userId: string,
  input: {
    onboardingId: string;
    profileId?: string | null | undefined;
    create?: { profileType: string; displayLabel: string; legalName?: string | null; kyc?: Record<string, string> | undefined; owners?: OwnerInput[] | undefined; noOwnersOver25?: boolean | undefined } | undefined;
  },
) {
  const { actor, row } = await assertInvestorOwns(userId, input.onboardingId);
  let newOwners: OwnerInput[] = [];

  let profileId = input.profileId ?? null;
  if (profileId) {
    // An investor can never substitute another person's profile id.
    const { data: profile } = await db()
      .from("investment_profiles")
      .select("id, owner_user_id")
      .eq("id", profileId)
      .maybeSingle();
    if (!profile || profile.owner_user_id !== actor.userId) forbid("that investment profile is not yours.");
  } else if (input.create) {
    if (!isInvestmentProfileType(input.create.profileType)) fail("Choose a supported kind of investor.");
    if (input.create.profileType === "other_entity") fail("Choose what kind of investor this is: a company, a partnership, a trust, a couple or one person.");
    const { sanitizeKycInput } = await import("@/lib/kyc-fields");
    const kyc = sanitizeKycInput(input.create.profileType, input.create.kyc ?? {});
    if (kyc.missing.length) fail(`Please add: ${kyc.missing.join(", ")}.`);
    // Companies list each owner of 25% or more as a person, who is then asked to verify.
    const noOwners = Boolean(input.create.noOwnersOver25);
    if (ownersApply(input.create.profileType)) {
      const ownerProblem = validateOwners(input.create.owners ?? [], noOwners);
      if (ownerProblem) fail(ownerProblem);
      newOwners = input.create.owners ?? [];
      if (noOwners) (kyc.details as Record<string, unknown>)["no_owners_over_25"] = true;
    }
    const { data: person } = await db()
      .from("persons")
      .select("id")
      .eq("user_id", actor.userId)
      .maybeSingle();
    const { data: created, error } = await db()
      .from("investment_profiles")
      .insert({
        owner_user_id: actor.userId,
        person_id: person?.id ?? (await ensureInvestorLoginPerson(actor.userId).catch(() => null)),
        profile_type: input.create.profileType,
        display_label: input.create.displayLabel,
        legal_name: input.create.legalName ?? null,
        ...kyc.columns,
        tax_id_last4: kyc.taxLast4,
        details: { kyc: kyc.details },
        status: "active",
      } as any)
      .select("id")
      .single();
    if (error) fail(error.message);
    profileId = created.id as string;
    // Keep the full tax ID only in the encrypted vault, so the W-9 later reuses it instead of asking again.
    const rawTin = String(input.create.kyc?.["tax_id"] ?? "").replace(/\D/g, "");
    if (rawTin.length === 9) {
      try {
        const { encryptTin } = await import("@/lib/irs-forms.server");
        const enc = await encryptTin(rawTin);
        const { error: vaultErr } = await db().rpc("store_profile_tax_id", { _profile: profileId, _ciphertext: enc.ciphertext, _iv: enc.iv, _key_version: enc.keyVersion, _actor: actor.userId });
        if (!vaultErr) await (await import("@/lib/account-connect.server")).recordProfileTin(profileId, rawTin).catch(() => null);
      } catch (e) {
        console.error("[onboarding] tax ID not secured; the W-9 will ask for it", (e as Error).message);
      }
    }
  } else {
    fail("Tell us who is making this investment.");
  }

  const problem = stageTransitionError(row.stage, "profile_selected");
  await touch(row.id, {
    investment_profile_id: profileId,
    ...(problem ? {} : { stage: "profile_selected" }),
  });
  if (!row.person_id && row.investor_user_id === actor.userId) {
    try { await linkPersonIfMissing(row); } catch (e) { console.error("[onboard] person link skipped", (e as Error).message); }
  }
  let ownerOutcome: { sent: number; notSent: number; failed: string[] } | null = null;
  if (newOwners.length && profileId) {
    const { saveOwners } = await import("@/lib/entity-owners.server");
    const res = await saveOwners({ onboardingId: row.id, offeringId: row.offering_id, profileId, userId: actor.userId }, newOwners);
    const others = res.saved.filter((o) => !o.isSelf);
    ownerOutcome = { sent: others.filter((o) => o.emailed).length, notSent: others.filter((o) => !o.emailed).length, failed: res.failed };
    await recordEvent({
      onboardingId: row.id, offeringId: row.offering_id, event: "entity_owners_added", subjectTable: "investment_profiles", subjectId: profileId,
      detail: { added: res.saved.length, identityChecksSent: ownerOutcome.sent, notSaved: res.failed.length },
      actorUserId: actor.userId, actorRole: "investor",
    });
  }
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "profile_selected",
    subjectTable: "investment_profiles",
    subjectId: profileId,
    actorUserId: actor.userId,
    actorRole: "investor",
  });
  return { profileId, owners: ownerOutcome };
}

/** The investing company's profile on the investor's own investment, for owner changes. */
async function ownerContext(userId: string, onboardingId: string) {
  const { actor, row } = await assertInvestorOwns(userId, onboardingId);
  if (!row.investment_profile_id) fail("Choose how you are investing first.");
  const { data: prof } = await db().from("investment_profiles").select("id, owner_user_id, profile_type").eq("id", row.investment_profile_id).maybeSingle();
  if (!prof || prof.owner_user_id !== actor.userId) forbid("that investment profile is not yours.");
  if (!ownersApply(prof.profile_type)) fail("Owners are only listed for companies and other entities.");
  return { row, ctx: { onboardingId: row.id as string, offeringId: row.offering_id as string, profileId: prof.id as string, userId: actor.userId } };
}

async function assertOwnerEditWindow(row: any) {
  const { investorEditWindow } = await import("@/lib/manager-edit-window.server");
  if (!(await investorEditWindow(row))) forbid("signing or funding has started; ask Harmonious to change the owners.");
}

export async function listEntityOwners(userId: string, onboardingId: string) {
  const { actor, row } = await assertInvestorOwns(userId, onboardingId);
  if (!row.investment_profile_id) return { applies: false, owners: [], noOwnersOver25: false, totalPercent: 0 };
  const { data: prof } = await db().from("investment_profiles").select("id, owner_user_id, profile_type").eq("id", row.investment_profile_id).maybeSingle();
  if (!prof || prof.owner_user_id !== actor.userId || !ownersApply(prof.profile_type)) return { applies: false, owners: [], noOwnersOver25: false, totalPercent: 0 };
  const { listOwners } = await import("@/lib/entity-owners.server");
  return { applies: true, ...(await listOwners(prof.id, actor.userId)) };
}

export async function addEntityOwner(userId: string, input: { onboardingId: string; owner: OwnerInput }) {
  const { row, ctx } = await ownerContext(userId, input.onboardingId);
  await assertOwnerEditWindow(row);
  const { addOwner, confirmNoOwners } = await import("@/lib/entity-owners.server");
  const res = await addOwner(ctx, input.owner);
  await confirmNoOwners(ctx.profileId, false).catch(() => null);
  await recordEvent({
    onboardingId: row.id, offeringId: row.offering_id, event: "entity_owners_added", subjectTable: "investment_profile_relationships", subjectId: res.relationshipId,
    detail: { added: 1, identityChecksSent: res.emailed ? 1 : 0, self: res.isSelf },
    actorUserId: ctx.userId, actorRole: "investor",
  });
  return { emailed: res.emailed, isSelf: res.isSelf, alreadyVerified: res.alreadyVerified };
}

export async function resendEntityOwnerCheck(userId: string, input: { onboardingId: string; relationshipId: string }) {
  const { row, ctx } = await ownerContext(userId, input.onboardingId);
  const { resendOwnerCheck } = await import("@/lib/entity-owners.server");
  const res = await resendOwnerCheck(ctx, input.relationshipId);
  await recordEvent({
    onboardingId: row.id, offeringId: row.offering_id, event: "entity_owner_check_resent", subjectTable: "investment_profile_relationships", subjectId: input.relationshipId,
    actorUserId: ctx.userId, actorRole: "investor",
  });
  return res;
}

export async function confirmNoEntityOwners(userId: string, input: { onboardingId: string; none: boolean }) {
  const { row, ctx } = await ownerContext(userId, input.onboardingId);
  await assertOwnerEditWindow(row);
  const { confirmNoOwners } = await import("@/lib/entity-owners.server");
  await confirmNoOwners(ctx.profileId, input.none);
  await recordEvent({
    onboardingId: row.id, offeringId: row.offering_id, event: "entity_no_owners_over_25", subjectTable: "investment_profiles", subjectId: ctx.profileId,
    detail: { none: input.none }, actorUserId: ctx.userId, actorRole: "investor",
  });
  return { ok: true };
}

export async function setInvestmentAmount(
  userId: string,
  input: { onboardingId: string; amountCents: number },
) {
  const { actor, row } = await assertInvestorOwns(userId, input.onboardingId);
  const offering = await offeringRequirements(row.offering_id);
  // Below the minimum is accepted with a side letter; the maximum and basic checks still apply.
  const { sideLetterRequired } = await import("@/lib/investor-onboarding-model");
  const problem = amountError(input.amountCents, { ...offering, minInvestmentCents: null } as any);
  if (problem) fail(problem);
  await touch(row.id, { requested_amount_cents: input.amountCents });
  if (sideLetterRequired(input.amountCents, offering.minInvestmentCents ?? null)) {
    const usd = (c: number) => `$${(c / 100).toLocaleString("en-US")}`;
    const { notifySideLetterRequired } = await import("@/lib/investor-blocked-notify.server");
    await notifySideLetterRequired({ onboardingId: row.id, offeringId: row.offering_id, investorUserId: row.investor_user_id ?? null, commitment: usd(input.amountCents), minimum: usd(Number(offering.minInvestmentCents)) });
    const { ensureMinimumSideLetter } = await import("@/lib/side-letter-fee.server");
    await ensureMinimumSideLetter(row.id, null).catch((e) => console.error("[amount] side letter", (e as Error).message));
  }
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "amount_requested",
    detail: { amountCents: input.amountCents },
    actorUserId: actor.userId,
    actorRole: "investor",
  });
  return { requestedAmountCents: input.amountCents };
}

/** The fund's own published questionnaire, else the Harmonious standard questionnaire. */
export async function publishedQuestionnaire(offeringId: string, startedAt?: string | null) {
  const { data } = await db()
    .from("offering_questionnaires")
    .select("*")
    .eq("offering_id", offeringId)
    .eq("status", "published")
    .order("version", { ascending: false })
    .limit(1);
  const base = ((data ?? []) as any[])[0] ?? STANDARD_QUESTIONNAIRE;
  // The fund's approved additional section, minus anything the base already asks.
  const { data: sec } = await db().from("fund_questionnaire_sections").select("title, version, questions, approved_at, new_investments_only").eq("offering_id", offeringId).eq("status", "approved").order("version", { ascending: false }).limit(1);
  const row = ((sec ?? []) as any[])[0] ?? null;
  const section = row ? { ...row, approvedAt: row.approved_at, newInvestmentsOnly: row.new_investments_only } : null;
  const { mergeSection } = await import("@/lib/fund-questionnaire-section");
  // startedAt is the investment's start; "new investors only" questions skip earlier investments.
  return mergeSection(base, section, startedAt);
}

/** The person's most recent Didit session: their own verification, else a staff-confirmed link. */
export async function latestDiditSessionFor(personId: string | null): Promise<string | null> {
  if (!personId) return null;
  const [{ data: k }, { data: d }] = await Promise.all([
    db().from("kyc_verifications").select("session_id, updated_at").eq("person_id", personId).not("session_id", "is", null).order("updated_at", { ascending: false }).limit(1),
    db().from("source_reconciliation_decisions").select("source_ref, created_at").eq("source", "didit").eq("decision", "confirm_match").eq("proposed_person_id", personId).order("created_at", { ascending: false }).limit(1),
  ]);
  return ((k ?? []) as any[])[0]?.session_id ?? (((d ?? []) as any[])[0]?.source_ref as string | undefined)?.replace(/^session:/, "") ?? null;
}


/** Answers fixed by verified records, plus Verification-satisfied document questions. */
export async function subscriptionLocks(row: any, questions: Question[]) {
  const { lockedAnswers, suppliedInvestorAnswers, subscriberNameFor, IDENTITY_DOCS_KEY } = await import("@/lib/subscription-prefill");
  const { resolveTaxForm } = await import("@/lib/onboarding-compliance-model");
  const { usPersonFrom } = await import("@/lib/onboarding-compliance.server");
  const [{ data: person }, { data: acct }, { data: profile }, { data: tax }] = await Promise.all([
    row.person_id ? db().from("persons").select("id, kyc_status, email, phone, date_of_birth, address_line1, address_line2, city, region, postal_code, country, mailing_address, tax_residency_country, residence_country, citizenship_country").eq("id", row.person_id).maybeSingle() : Promise.resolve({ data: null }),
    db().from("profiles").select("email, phone").eq("user_id", row.investor_user_id).maybeSingle(),
    row.investment_profile_id ? db().from("investment_profiles").select("profile_type, legal_name, country, address_line1, address_line2, city, region, postal_code, phone, details").eq("id", row.investment_profile_id).maybeSingle() : Promise.resolve({ data: null }),
    row.investment_profile_id ? db().from("investor_tax_profiles").select("*").eq("investment_profile_id", row.investment_profile_id).order("created_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
  ]) as any[];
  // One identity result per person: approved investment check, else the approved login check.
  const { personPrefillFacts } = await import("@/lib/person-identity.server");
  const pv = await personPrefillFacts(person?.id ?? null);
  let k: { verified_full_name: string | null; document_issuing_country: string | null } | null = pv ? { verified_full_name: pv.fullName, document_issuing_country: pv.documentCountry } : null;
  // Login checks not yet linked to the person: fall back to the account's approved check.
  if (!k && row.investor_user_id) {
    const { data: acc } = await db().from("account_identity_checks").select("review_details, decision_summary")
      .eq("user_id", row.investor_user_id).eq("status", "approved").order("created_at", { ascending: false }).limit(1);
    const a = ((acc ?? []) as any[])[0];
    if (a) {
      const idDoc = a.review_details?.idDocument ?? {};
      k = { verified_full_name: idDoc.fullName ?? null, document_issuing_country: a.decision_summary?.document?.country ?? idDoc.country ?? null };
    }
  }
  const profileType = (profile?.profile_type ?? null) as string | null;
  const isIndividual = profileType === "individual" || profileType === "joint";
  const verifiedName = subscriberNameFor({
    profileType,
    profileLegalName: profile?.legal_name ?? null,
    verifiedName: k?.verified_full_name ?? null,
    personKycStatus: person?.kyc_status ?? null,
    hasVerification: Boolean(k),
  });
  const { usPersonFromVerification } = await import("@/lib/subscription-prefill");
  const usPerson = k ? (usPersonFromVerification({ isIndividual, citizenshipCountry: person?.citizenship_country, documentCountry: k.document_issuing_country, entityCountry: profile?.country }) ?? usPersonFrom(tax, person)) : null;
  const routing = resolveTaxForm({ profileType, usPerson });
  let loginEmail: string | null = acct?.email ?? null;
  if (!person?.email && !loginEmail && row.investor_user_id) {
    const { accountContactFor } = await import("@/lib/account-contact.server");
    loginEmail = (await accountContactFor(db() as any, row.investor_user_id).catch(() => null))?.email ?? null;
  }
  const locked = lockedAnswers({
    verifiedName,
    commitmentCents: (row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? null) as number | null,
    email: person?.email ?? loginEmail,
    phone: person?.phone ?? acct?.phone ?? (isIndividual ? profile?.phone : null) ?? null,
    profileType,
    taxFormType: routing.status === "determined" ? routing.formType : null,
  });
  const decorated = questions.map((q) =>
    q.key in locked
      ? { ...q, locked: true }
      : q.key === IDENTITY_DOCS_KEY && isIndividual && k
        ? { ...q, satisfiedBy: "Your completed Verification already includes your ID and date of birth." }
        : q,
  );
  const { mappedQuestionFacts } = await import("./fund-question-ai-model");
  // Same investing profile, other funds, newest first: reuse factual answers only.
  const { priorFactAnswers, wireBankFacts } = await import("@/lib/subscription-prefill");
  const { data: priorRows } = row.investment_profile_id
    ? await db().from("investor_onboardings").select("questionnaire_responses").eq("investment_profile_id", row.investment_profile_id).neq("id", row.id).is("removed_at", null).not("questionnaire_submitted_at", "is", null).order("questionnaire_submitted_at", { ascending: false }).limit(5)
    : { data: [] as any[] };
  const prior = priorFactAnswers(((priorRows ?? []) as any[]).map((r) => (r.questionnaire_responses ?? {}) as Record<string, unknown>));
  let wireFacts: Record<string, string> = {};
  if (row.investment_profile_id) {
    const wire = await lastWireReportForProfile(row.investment_profile_id as string, row.id as string);
    wireFacts = wireBankFacts(wire, questions.map((q) => q.key));
  }
  return { locked, supplied: { ...wireFacts, ...prior, ...mappedQuestionFacts(questions, suppliedInvestorAnswers(person, profile)) }, questions: decorated, profileType };
}

export async function saveQuestionnaire(
  userId: string,
  input: { onboardingId: string; answers: Record<string, unknown>; submit?: boolean; signature?: { signerName: string; agreed: boolean; disclosureVersion: number } },
) {
  const { actor, row } = await assertInvestorOwns(userId, input.onboardingId);
  const questionnaire = await publishedQuestionnaire(row.offering_id, row.created_at ?? null);
  const { applyLocked, fillMissingInvestorAnswers } = await import("@/lib/subscription-prefill");
  const locks = await subscriptionLocks(row, (questionnaire?.questions ?? []) as Question[]);
  const questions = locks.questions;
  const { stripHiddenAnswers, highRiskYes } = await import("@/lib/investor-onboarding-model");
  const keys = questions.map((q) => q.key);
  const answers = stripHiddenAnswers(questions, applyLocked(fillMissingInvestorAnswers(input.answers, locks.supplied, keys), locks.locked, keys), locks.profileType);

  if (input.submit) {
    const waiting = questions.find((q) => q.locked && q.required && locks.locked[q.key] == null);
    if (waiting) fail(`${waiting.label} fills in after Verification is complete.`);
    const result = validateQuestionnaire(questions, answers, locks.profileType);
    if (!result.valid) fail(result.errors[0]!.message);
  }
  // Every submission is signed: the investor agrees to the disclosures and types their name.
  // The record names the fund's Subscription Agreement and is copied into the executed record.
  let signature: Record<string, unknown> | null = null;
  if (input.submit) {
    const sig = await import("@/lib/questionnaire-signature");
    const problem = sig.questionnaireSignatureProblem(input.signature);
    if (problem) fail(problem);
    let agreement: { documentId: string; title: string } | null = null;
    try {
      const doc = (await gatherFacts(row)).documents.find((d: any) => String(d.category ?? "").includes("subscription"));
      if (doc) agreement = { documentId: String(doc.id), title: String(doc.title) };
    } catch (e) { console.error("[questionnaire-signature]", (e as Error).message); }
    // Hashed here rather than through account-security.server: that module reads the request, which the client build refuses.
    const sha256 = async (text: string) =>
      Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    signature = sig.buildQuestionnaireSignature({
      signerName: input.signature!.signerName,
      signedAt: nowIso(),
      userId: actor.userId,
      questionnaireVersion: questionnaire?.version ?? 1,
      answersHash: await sha256(sig.stableAnswersText(answers)),
      subscriptionAgreement: agreement,
    });
  }
  await touch(row.id, {
    questionnaire_responses: answers,
    questionnaire_source: "harmonious",
    questionnaire_didit_session_id: await latestDiditSessionFor(row.person_id ?? null),
    ...(input.submit ? { questionnaire_version: questionnaire?.version ?? 1, questionnaire_section_version: (questionnaire as any)?.sectionVersion ?? null, questionnaire_submitted_at: nowIso(), questionnaire_signature: signature } : {}),
  });
  try {
    const { autoApplyDiditForOnboarding } = await import("@/lib/didit-auto-apply.server");
    await autoApplyDiditForOnboarding(row.id, actor.userId);
  } catch (e) { console.error("[didit-auto]", (e as Error).message); }
  // A citizenship the investor confirmed in the questionnaire fills a blank profile citizenship.
  const citizenshipQ = input.submit ? questions.find((q: any) => q.prefillKey === "citizenship_country" || q.key === "citizenship_country" || q.key === "citizenship") : null;
  if (citizenshipQ && row.person_id) {
    try {
      const { data: person } = await db().from("persons").select("id, citizenship_country").eq("id", row.person_id).maybeSingle();
      const { recordCertifiedCitizenship } = await import("@/lib/onboarding-compliance.server");
      await recordCertifiedCitizenship(db(), row, person, locks.profileType, answers[citizenshipQ.key], actor.userId);
    } catch (e) { console.error("[citizenship-sync]", (e as Error).message); }
  }
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: input.submit ? "questionnaire_submitted" : "questionnaire_saved",
    ...(signature ? { detail: { signed: true, signerName: signature["signerName"], disclosureVersion: signature["disclosureVersion"], answersHash: signature["answersHash"], subscriptionAgreement: signature["subscriptionAgreement"] } } : {}),
    actorUserId: actor.userId,
    actorRole: "investor",
  });
  const flagged = input.submit ? highRiskYes(questions, answers) : [];
  if (flagged.length) await holdForHighRiskDisclosure(row, actor.userId, flagged);
  const prepared = input.submit && !flagged.length ? await autoPrepareSubscriptionDocuments(actor.userId, row.id) : false;
  return { saved: true, underReview: flagged.length > 0, documentsPrepared: prepared };
}

/**
 * Once every earlier step is done, snapshot the fund documents for signing automatically,
 * so nobody has to press Prepare documents. Uses the same checks as the manual action;
 * never signs. Returns false (no error) when something is still outstanding.
 */
export async function autoPrepareSubscriptionDocuments(userId: string, onboardingId: string): Promise<boolean> {
  try {
    const { assertFeesAccepted } = await import("@/lib/investor-extras.server");
    await assertFeesAccepted(userId, onboardingId);
    const r: any = await prepareSubscriptionDocuments(userId, onboardingId);
    // Newly ready: email the investor the signing link automatically (once per investment).
    if (r?.templateVersion && !r?.alreadyPrepared) {
      const { autoSendSubscriptionReady } = await import("@/lib/subscription-sign-notice.server");
      await autoSendSubscriptionReady(db(), onboardingId, userId).catch(() => null);
    }
    return Boolean(r?.alreadyPrepared || r?.templateVersion);
  } catch {
    return false;
  }
}

/** Manager, fund team or Harmonious may fill in the investor's answers before signing. */
async function assertTeamPreparer(userId: string, onboardingId: string) {
  const actor = await onboardingActor(userId);
  const row = await onboardingRow(onboardingId);
  let role: "harmonious" | "manager" | "fund_team";
  if (actor.isStaff) role = "harmonious";
  else if (actor.managedOfferingIds.includes(row.offering_id)) role = "manager";
  else {
    const { routineReviewer } = await import("@/lib/fund-routine-access.server");
    if (!(await routineReviewer(db(), actor.userId, row.offering_id))) forbid("you are not on this fund's team.");
    role = "fund_team";
  }
  if (row.removed_at || ["closed", "declined", "cancelled"].includes(String(row.stage))) fail("This investment can no longer be changed.");
  const { investorEditWindow } = await import("@/lib/manager-edit-window.server");
  // Money already received does not block preparing paperwork; only an investor signature does.
  if (!(await investorEditWindow(row, { allowAfterFunding: true }))) fail("This investor has already signed, so answers can't be filled in for them.");
  return { actor, row, role };
}

/** What the team sees when filling in for the investor. */
export async function teamPrepareContext(userId: string, onboardingId: string) {
  const { row } = await assertTeamPreparer(userId, onboardingId);
  const questionnaire = await publishedQuestionnaire(row.offering_id, row.created_at ?? null);
  const locks = await subscriptionLocks(row, (questionnaire?.questions ?? []) as Question[]);
  const { fillMissingInvestorAnswers } = await import("@/lib/subscription-prefill");
  const { isAccreditationQuestion } = await import("@/lib/accreditation-step");
  const { questionAppliesToProfile } = await import("@/lib/investor-onboarding-model");
  const questions = locks.questions.filter((q: any) => !isAccreditationQuestion(q.key) && q.type !== "document" && questionAppliesToProfile(q, locks.profileType));
  const keys = questions.map((q) => q.key);
  const raw: Record<string, unknown> = { ...fillMissingInvestorAnswers((row.questionnaire_responses ?? {}) as Record<string, unknown>, locks.supplied, keys), ...Object.fromEntries(Object.entries(locks.locked).filter(([, v]) => v != null)) };
  return {
    questions: JSON.parse(JSON.stringify(questions)) as Array<Record<string, any>>,
    answers: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v == null ? "" : String(v)])) as Record<string, string>,
    locked: locks.locked,
    confirmedByInvestor: Boolean(row.questionnaire_submitted_at),
    hasAccount: Boolean(row.investor_user_id),
  };
}

/**
 * Saves answers as a draft for the investor. Never submits: the investor
 * reviews and confirms every statement themselves before signing.
 */
export async function teamSaveInvestorAnswers(userId: string, input: { onboardingId: string; answers: Record<string, unknown> }) {
  const { actor, row, role } = await assertTeamPreparer(userId, input.onboardingId);
  if (row.questionnaire_submitted_at) fail("The investor already confirmed their answers. Ask them to update the answers themselves.");
  const questionnaire = await publishedQuestionnaire(row.offering_id, row.created_at ?? null);
  const locks = await subscriptionLocks(row, (questionnaire?.questions ?? []) as Question[]);
  const { applyLocked } = await import("@/lib/subscription-prefill");
  const { isAccreditationQuestion } = await import("@/lib/accreditation-step");
  const { stripHiddenAnswers } = await import("@/lib/investor-onboarding-model");
  const questions = locks.questions;
  const keys = questions.map((q) => q.key);
  const editable = new Set(questions.filter((q: any) => !q.locked && q.type !== "document" && !isAccreditationQuestion(q.key)).map((q) => q.key));
  const existing = (row.questionnaire_responses ?? {}) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...existing };
  for (const [k, v] of Object.entries(input.answers)) if (editable.has(k)) merged[k] = typeof v === "string" ? v.slice(0, 2000) : v;
  const answers = stripHiddenAnswers(questions, applyLocked(merged, locks.locked, keys), locks.profileType);
  await touch(row.id, { questionnaire_responses: answers, questionnaire_source: "fund_team" });
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "questionnaire_prepared_by_team",
    detail: { answered: Object.keys(input.answers).filter((k) => editable.has(k)).length },
    actorUserId: actor.userId,
    actorRole: role,
  });
  return { saved: true };
}

export const HIGH_RISK_DETAIL_PREFIX = "Investor answered Yes to high-risk question";

/** A bad-actor "Yes" opens one blocking compliance issue and tells Harmonious and the fund team. */
async function holdForHighRiskDisclosure(row: any, actorUserId: string, flagged: { number: number }[]) {
  const nums = flagged.map((f) => f.number).join(", ");
  const { data: open } = await db()
    .from("investor_onboarding_exceptions")
    .select("id, detail")
    .eq("onboarding_id", row.id)
    .eq("status", "open")
    .eq("exception_type", "aml_review");
  if (((open ?? []) as any[]).some((e) => String(e.detail ?? "").startsWith(HIGH_RISK_DETAIL_PREFIX))) return;
  const detail = `${HIGH_RISK_DETAIL_PREFIX}${flagged.length > 1 ? "s" : ""} ${nums}. May not be eligible to invest; Harmonious must review before signing or funding.`;
  const { data: ex, error } = await db()
    .from("investor_onboarding_exceptions")
    .insert({ onboarding_id: row.id, exception_type: "aml_review", severity: "blocking", owner: "harmonious", detail, raised_by: actorUserId })
    .select("id")
    .single();
  if (error) { console.error("[high-risk hold]", error.message); return; }
  await recordEvent({ onboardingId: row.id, offeringId: row.offering_id, event: "exception_raised", toStatus: "aml_review", subjectTable: "investor_onboarding_exceptions", subjectId: ex.id, detail: { reason: "high_risk_disclosure", questions: nums }, actorUserId, actorRole: "investor" });
  try {
    const { notifyHighRiskDisclosure } = await import("@/lib/investor-blocked-notify.server");
    await notifyHighRiskDisclosure({ onboardingId: row.id, offeringId: row.offering_id, investorUserId: row.investor_user_id ?? null, questions: nums, ref: ex.id });
  } catch (e) { console.error("[high-risk notify]", (e as Error).message); }
}

/**
 * Freeze the exact subscription package the investor will sign. A later
 * template change can never alter an already prepared or executed package.
 */
/** Signing callers must re-read the exact investing party, not the login account's identity. */
export async function assertApplicationSigningVerification(userId: string, applicationId: string) {
  const { data: row, error } = await db().from("investor_onboardings").select("*")
    .eq("application_id", applicationId).eq("investor_user_id", userId).is("removed_at", null).maybeSingle();
  if (error) fail("We couldn't check verification. Please try again.");
  if (!row) fail("Your investment record is not ready for signing.");
  const { row: owned } = await assertInvestorOwns(userId, row.id);
  const facts = await gatherFacts(owned);
  if (!verificationAllowsSigning(facts.requirements)) fail("Identity and required verification must be approved before signing. Only pending compliance screening may continue.");
  if ((await openExceptions(owned.id)).some((e: any) => e.severity === "blocking")) {
    fail("Your investment is under review. We'll notify you about next steps.");
  }
}

/** What still blocks signing for this investment, in plain words (empty when it may sign). Staff/manager callers only. */
export async function onboardingSigningBlockers(onboardingId: string): Promise<string[]> {
  const { data: row } = await db().from("investor_onboardings").select("*").eq("id", onboardingId).is("removed_at", null).maybeSingle();
  if (!row) return ["This investment is not ready for signing."];
  const facts = await gatherFacts(row);
  const { signingBlockerReasons } = await import("@/lib/investor-onboarding-model");
  const out = signingBlockerReasons(facts.requirements);
  if ((await openExceptions(row.id)).some((e: any) => e.severity === "blocking")) out.push("An open review on this investment");
  return out;
}

/** Same signing gate for sign-without-sign-in links: the recorded investment, not an account. */
export async function assertOnboardingSigningVerification(onboardingId: string) {
  const { data: row, error } = await db().from("investor_onboardings").select("*").eq("id", onboardingId).is("removed_at", null).maybeSingle();
  if (error) fail("We couldn't check verification. Please try again.");
  if (!row) fail("This investment is not ready for signing.");
  const facts = await gatherFacts(row);
  if (!verificationAllowsSigning(facts.requirements)) fail("Identity and required verification must be approved before signing. Only pending compliance screening may continue.");
  if ((await openExceptions(row.id)).some((e: any) => e.severity === "blocking")) {
    fail("This investment is under review. Harmonious will follow up about next steps.");
  }
}

export async function prepareSubscriptionDocuments(userId: string, onboardingId: string) {
  // Preparation only snapshots the documents for signing; the investor, staff or this fund's managers may trigger it. Signing stays investor-only.
  const access = await assertOnboardingAccess(userId, onboardingId);
  if (["closed", "declined", "cancelled"].includes(String(access.row.stage))) fail("This investment can no longer be changed.");
  const { actor, row } = access;
  const prepRole = access.role === "staff" ? "harmonious" : access.role;
  if (row.executed_snapshot) return { alreadyPrepared: true };
  if (row.removed_at) fail("This investment is no longer available.");
  if (row.document_template_version) return { alreadyPrepared: true };

  const facts = await gatherFacts(row);
  const missing = outstandingRequirements(facts.requirements).filter(
    (r) => !["subscription_documents", "signature", "funding"].includes(r.key) && !signingRequirementSatisfied(r),
  );
  if (missing.length > 0) fail(`${missing[0]!.label} must be completed first.`);
  if ((await openExceptions(row.id)).some((e: any) => e.severity === "blocking")) {
    fail("Your investment is under review. We'll notify you about next steps.");
  }

  const { data: documents } = await db()
    .from("offering_documents")
    .select("id, doc_type, title, current_version, requires_signature")
    .eq("offering_id", row.offering_id)
    .order("sort_order");
  const docs = (documents ?? []) as any[];
  if (docs.length === 0) fail("This fund has no subscription documents yet.");

  const version = Math.max(...docs.map((d) => Number(d.current_version ?? 1)));
  await touch(row.id, { document_template_version: version, stage: "signature" });
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "documents_generated",
    detail: { templateVersion: version, documents: docs.map((d) => ({ id: d.id, v: d.current_version })) },
    actorUserId: actor.userId,
    actorRole: prepRole,
  });
  return { templateVersion: version, documents: docs };
}

export async function recordSubscriptionSignature(
  userId: string,
  input: { onboardingId: string; signerName: string; capacity?: string | null; agreed?: boolean | undefined; disclosureVersion?: number | undefined },
) {
  let { actor, row } = await assertInvestorOwns(userId, input.onboardingId);
  if (["closed", "funded", "cancelled", "declined"].includes(String(row.stage)) || row.removed_at) fail("This investment can no longer be changed.");
  // Documents signed straight from the Documents page skip the prepare click;
  // record the document versions now instead of refusing the submission.
  if (!row.document_template_version && !row.executed_snapshot) {
    await prepareSubscriptionDocuments(userId, input.onboardingId);
    ({ actor, row } = await assertInvestorOwns(userId, input.onboardingId));
  }
  if (!row.document_template_version) fail("Your documents have not been prepared yet.");
  if (row.executed_snapshot) fail("This subscription has already been executed.");

  const facts = await gatherFacts(row);
  const { questionnaireAnswersHash, currentQuestionnaireSignature } = await import("./questionnaire-subscription");
  const questionnaireSigning = facts.questionnaireSigning;
  const qs = await import("./questionnaire-signature");
  let questionnaireRecord = row.questionnaire_signature;
  let finalConfirmation: { signedByUserId: string; answersHash: string; agreed: boolean; disclosureVersion: number; disclosures: string[] } | null = null;
  if (questionnaireSigning) {
    const problem = qs.questionnaireSignatureProblem({ signerName: input.signerName, agreed: input.agreed === true, disclosureVersion: input.disclosureVersion ?? 0 });
    if (problem) fail(problem);
    const outstanding = facts.requirements.filter((r: RequirementResult) => !["signature", "funding"].includes(r.key) && r.state !== "valid" && r.state !== "not_applicable");
    if (outstanding.length) fail(`${outstanding[0]!.label} must be completed first.`);
    // Documents other than the Subscription Agreement keep their own signing window.
    if (!facts.otherSignaturesDone) fail("Sign the other documents in your list first. Your Subscription Agreement is signed here at the final step.");
    if ((await openExceptions(row.id)).some((e: any) => e.severity === "blocking")) fail("This investment is under review. Harmonious will follow up about next steps.");
    const hash = await questionnaireAnswersHash(row.questionnaire_responses ?? {});
    if (questionnaireRecord && !currentQuestionnaireSignature(questionnaireRecord, actor.userId, hash, row.questionnaire_version)) fail("Your questionnaire answers changed. Sign and save them again before submitting.");
    const agreement = facts.documents.find((d: any) => String(d.category ?? "").includes("subscription"));
    if (!agreement) fail("The Subscription Agreement is not available. Please refresh.");
    // Earlier unsigned questionnaires sign explicitly now, never with an invented earlier date.
    if (!questionnaireRecord) questionnaireRecord = qs.buildQuestionnaireSignature({ signerName: input.signerName, signedAt: nowIso(), userId: actor.userId, questionnaireVersion: row.questionnaire_version, answersHash: hash, subscriptionAgreement: { documentId: agreement.id, title: agreement.title } });
    finalConfirmation = { signedByUserId: actor.userId, answersHash: hash, agreed: true, disclosureVersion: qs.QUESTIONNAIRE_DISCLOSURE_VERSION, disclosures: qs.questionnaireDisclosures(agreement.title) };
  }
  // Separate signature documents still require the signing service's confirmation.
  // The acknowledgment-only agreement instead records the investor's explicit final signature.
  const sigReq = facts.requirements.find((r: RequirementResult) => r.key === "signature");
  if (!questionnaireSigning && (!sigReq || sigReq.state !== "valid")) {
    fail("We haven't received confirmation that signing is complete yet. This updates automatically once it finishes.");
  }
  const entityName = facts.isEntity
    ? (facts.profile?.legal_name ?? facts.profile?.display_label ?? null)
    : null;

  // The executed snapshot is written once and never rewritten: later profile
  // edits cannot change what the investor actually signed.
  const snapshot = {
    signedAt: nowIso(),
    signerName: input.signerName,
    capacity: input.capacity ?? null,
    attribution: signatureAttribution({
      signerName: input.signerName,
      capacity: input.capacity ?? null,
      entityName,
    }),
    investmentProfileId: row.investment_profile_id,
    profileType: facts.profile?.profile_type ?? null,
    profileLegalName: facts.profile?.legal_name ?? null,
    offeringId: row.offering_id,
    requestedAmountCents: investmentAmountCents(row),
    documentTemplateVersion: row.document_template_version,
    questionnaireVersion: row.questionnaire_version,
    // Links the investor's questionnaire signature to this executed subscription.
    questionnaireSignature: qs.questionnaireSignatureForSnapshot(questionnaireRecord),
    ...(questionnaireSigning ? { signingMethod: "questionnaire_and_final_confirmation", finalConfirmation, questionnaireSignatureRecord: questionnaireRecord, subscriptionAgreement: (() => { const a = facts.documents.find((d: any) => String(d.category ?? "").includes("subscription")); return a ? { documentId: a.id, title: a.title } : null; })() } : {}),
    // Signed class by class: the record keeps that, so a later change of the fund's choice never reopens it.
    ...(facts.classSigning?.applies ? { signingMethod: "class_agreements" } : {}),
  };

  // Production preflight: never reach Harmonious review with an unresolved dependency.
  const { onboardingPreflight } = await import("@/lib/onboarding-compliance.server");
  const blockers = await onboardingPreflight(row.id);
  if (blockers.length) {
    await recordEvent({
      onboardingId: row.id, offeringId: row.offering_id, event: "preflight_blocked",
      detail: { blockers }, actorUserId: actor.userId, actorRole: "investor",
    });
    fail("Harmonious needs to complete part of the setup before you can continue.");
  }
  const { data: saved, error: saveError } = await db().from("investor_onboardings").update({ executed_snapshot: snapshot, stage: "harmonious_review", updated_at: nowIso(), ...(questionnaireSigning ? { questionnaire_signature: questionnaireRecord } : {}) })
    .eq("id", row.id).eq("updated_at", row.updated_at).is("executed_snapshot", null).is("removed_at", null).select("id").maybeSingle();
  if (saveError || !saved) fail("This investment changed. Refresh before submitting again.");
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "signature_completed",
    toStatus: "harmonious_review",
    detail: { attribution: snapshot.attribution },
    actorUserId: actor.userId,
    actorRole: "investor",
  });
  await syncInvitation(row);
  const { notifyInvestorApproval } = await import('@/lib/investor-approval-notify.server');
  await notifyInvestorApproval({ onboardingId: row.id, action: 'review', ref: `submitted:${row.id}` });
  return { executed: snapshot };
}

async function syncInvitation(row: any) {
  if (!row.invitation_id) return;
  const { data } = await db()
    .from("investor_onboardings")
    .select("stage")
    .eq("id", row.id)
    .maybeSingle();
  await db()
    .from("fund_invitations")
    .update({ onboarding_status: invitationStatusForStage(String(data?.stage ?? row.stage) as OnboardingStage) })
    .eq("id", row.invitation_id);
}

/** Sending bank and account name from the investor's most recent wire report for
 *  this investing profile, so later wires and later funds prefill it instead of
 *  asking again. Factual only: never bank numbers or certifications. */
export async function lastWireReportForProfile(profileId: string, excludeOnboardingId?: string) {
  const { data: rows } = await db().from("investor_onboardings").select("id").eq("investment_profile_id", profileId).is("removed_at", null);
  const ids = ((rows ?? []) as any[]).map((r) => r.id as string).filter((id) => id !== excludeOnboardingId);
  if (!ids.length) return null;
  const { data: ev } = await db()
    .from("investor_onboarding_events")
    .select("detail, created_at")
    .eq("event", "investor_reports_funds_sent")
    .in("onboarding_id", ids)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!ev) return null;
  const d = (ev.detail ?? {}) as Record<string, unknown>;
  const sendingBank = typeof d["sendingBank"] === "string" && d["sendingBank"].trim() ? d["sendingBank"].trim() : null;
  const senderName = typeof d["senderName"] === "string" && d["senderName"].trim() ? d["senderName"].trim() : null;
  return sendingBank || senderName ? { sendingBank, senderName } : null;
}

/** "I sent my funds" - informational only; it never makes an investment funded. */
export type WireSentDetails = {
  sentOn?: string | null | undefined;
  amountCents?: number | null | undefined;
  sendingBank?: string | null | undefined;
  reference?: string | null | undefined;
  /** Name on the sending account, so a wire from a spouse or entity matches this notice instead of looking unexpected. */
  senderName?: string | null | undefined;
};

/** Investor's own notice that they sent a wire. Never moves money and never
 *  marks the investment funded - only a matched bank receipt does that. */
export async function investorReportsFundsSent(userId: string, onboardingId: string, details: WireSentDetails = {}) {
  const { actor, row } = await assertInvestorOwns(userId, onboardingId);
  if (!row.approved_to_fund_at) {
    const facts = await gatherFacts(row);
    const exceptions = await openExceptions(row.id);
    const gate = canInvestorFund({ stage: row.stage, requirements: facts.requirements, approvedToFundAt: null, countersignTiming: facts.countersignTiming, openBlockingExceptions: exceptions.filter((e) => e.severity === "blocking").length });
    if (!gate.allowed) forbid("funding has not been unlocked for this investment.");
  }
  const amount = details.amountCents == null ? null : Math.round(Number(details.amountCents));
  if (amount != null && (!Number.isFinite(amount) || amount <= 0)) fail("Enter the amount you sent.");
  const sentOn = details.sentOn && /^\d{4}-\d{2}-\d{2}$/.test(details.sentOn) ? details.sentOn : null;
  // Free text is trimmed and long digit runs are masked so account numbers are never stored.
  const clean = (v?: string | null) => (v ? v.trim().slice(0, 120).replace(/\d{5,}/g, (m) => `••••${m.slice(-4)}`) : null);
  await touch(row.id, {
    investor_reports_sent_at: row.investor_reports_sent_at ?? nowIso(),
    funding_status: row.funding_status === "not_funded" ? "investor_reports_sent" : row.funding_status,
  });
  await requestCountersignIfDue(row.id, "on_funding_step", actor.userId).catch(() => null);
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "investor_reports_funds_sent",
    detail: { sentOn, amountCents: amount, sendingBank: clean(details.sendingBank), reference: clean(details.reference), senderName: clean(details.senderName) },
    actorUserId: actor.userId,
    actorRole: "investor",
  });
  return { acknowledged: true };
}

/** Read-only funding ledger for the investor: expected amount, their wire notices
 *  and Harmonious-confirmed receipts, with a running received balance. */
export async function investorFundingLedger(userId: string, onboardingId: string) {
  const { row } = await assertInvestorOwns(userId, onboardingId);
  const { data } = await db()
    .from("investor_onboarding_events")
    .select("id, event, detail, created_at")
    .eq("onboarding_id", row.id)
    .in("event", ["approved_to_fund", "investor_reports_funds_sent", "bank_transaction_matched"])
    .order("created_at", { ascending: true });
  let received = 0;
  const entries = ((data ?? []) as any[]).map((e) => {
    const d = (e.detail ?? {}) as any;
    if (e.event === "bank_transaction_matched") {
      received += Number(d.amountCents ?? 0);
      return { id: e.id, at: e.created_at, kind: "received", label: "Wire received and confirmed", amountCents: Number(d.amountCents ?? 0), balanceCents: received };
    }
    if (e.event === "investor_reports_funds_sent") {
      return { id: e.id, at: e.created_at, kind: "reported", label: "You reported a wire sent", amountCents: d.amountCents ?? null, sentOn: d.sentOn ?? null, sendingBank: d.sendingBank ?? null, reference: d.reference ?? null, senderName: d.senderName ?? null, balanceCents: received };
    }
    return { id: e.id, at: e.created_at, kind: "opened", label: "Funding opened", amountCents: null, balanceCents: received };
  });
  const expected = Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
  return {
    expectedCents: expected,
    receivedCents: Number(row.funded_amount_cents ?? received),
    remainingCents: Math.max(0, expected - Number(row.funded_amount_cents ?? received)),
    fundingStatus: row.funding_status as string,
    entries: entries.reverse(),
  };
}

// ------------------------------------------------------ investor views

export async function myInvestments(userId: string) {
  const actor = await onboardingActor(userId);
  const { data } = await db()
    .from("investor_onboardings")
    .select("*")
    .eq("investor_user_id", actor.userId)
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as any[];
  const offeringIds = [...new Set(rows.map((r) => r.offering_id))];
  const { data: offerings } = offeringIds.length
    ? await db().from("offerings").select("id, name, slug").in("id", offeringIds)
    : { data: [] as any[] };
  const byId = new Map(((offerings ?? []) as any[]).map((o) => [o.id, o]));
  return {
    investments: rows.map((r) => ({
      id: r.id as string,
      offeringId: r.offering_id as string,
      offeringName: (byId.get(r.offering_id)?.name ?? "Fund") as string,
      stage: r.stage as OnboardingStage,
      fundingStatus: r.funding_status as FundingStatus,
      requestedAmountCents: investmentAmountCents(r),
      acceptedAmountCents: r.accepted_amount_cents as number | null,
      investmentProfileId: r.investment_profile_id as string | null,
    })),
  };
}

/**
 * The investor's fund page status for one offering: journey steps plus the
 * application used for private messaging, derived from the single
 * authoritative onboarding row. No writes here — page views never change
 * operational state.
 */
export async function investorFundStatus(userId: string, offeringId: string) {
  const { data } = await db()
    .from("investor_onboardings")
    .select("*")
    .eq("investor_user_id", userId)
    .eq("offering_id", offeringId)
    .is("removed_at", null)
    .order("created_at", { ascending: false })
    .limit(20);
  // A newer cancelled, declined or merged record never replaces the investor's real investment.
  const all = (data ?? []) as any[];
  const row = all.find((r) => r.stage !== "cancelled" && r.stage !== "declined" && !r.merged_into_onboarding_id) ?? all[0];
  if (!row) return null;

  const { result: readiness, facts } = await computeReadinessFor(row);
  const earlyFunding = !row.approved_to_fund_at && facts.countersignTiming !== "pause"
    && canInvestorFund({ stage: row.stage, requirements: facts.requirements, approvedToFundAt: null, countersignTiming: facts.countersignTiming, openBlockingExceptions: (await openExceptions(row.id)).filter((e) => e.severity === "blocking").length }).allowed;
  const fundingUnlocked = canInvestorFund({ stage: row.stage, requirements: facts.requirements, approvedToFundAt: row.approved_to_fund_at, countersignTiming: facts.countersignTiming, openBlockingExceptions: (await openExceptions(row.id)).filter((e) => e.severity === "blocking").length }).allowed || earlyFunding;
  const steps = journeyFromReadiness(readiness, facts.requirements, {
    stage: row.stage,
    approvedToFund: Boolean(row.approved_to_fund_at),
    fundingUnlocked,
    fundingStatus: row.funding_status,
    investorReportsSent: Boolean(row.investor_reports_sent_at),
  });
  const summary = investorHomeSummary(steps);

  let applicationId: string | null = (row.application_id as string | null) ?? null;
  if (!applicationId) {
    const { data: apps } = await db()
      .from("investor_applications")
      .select("id")
      .eq("user_id", userId)
      .eq("offering_id", offeringId)
      .order("created_at", { ascending: true })
      .limit(1);
    applicationId = ((apps ?? []) as any[])[0]?.id ?? null;
  }

  return {
    onboardingId: row.id as string,
    applicationId,
    fundingStatus: (row.funding_status as string | null) ?? null,
    steps,
    summary,
  };
}

/** Documents whose investor-side signers have all signed on the current request (display only). */
export async function investorSideSignedDocuments(row: any): Promise<Set<string>> {
  const out = new Set<string>();
  if (!row.application_id) return out;
  const [{ data: sigs }, { data: signers }, { data: snaps }] = await Promise.all([
    db().from("document_signatures").select("id, offering_document_id, provider_status, snapshot_id").eq("application_id", row.application_id),
    db().from("document_signature_signers").select("signature_id, role_key, required, status").eq("application_id", row.application_id),
    db().from("investor_document_snapshots").select("id, status").eq("onboarding_id", row.id),
  ]);
  return investorSideSignedFrom((sigs ?? []) as any[], (signers ?? []) as any[], (snaps ?? []) as any[]);
}

/** Same rule as investorSideSignedDocuments, over rows that were already read. */
export function investorSideSignedFrom(sigs: any[], signers: any[], snaps: any[]): Set<string> {
  const out = new Set<string>();
  const dead = new Set(snaps.filter((x) => x.status === "stale" || x.status === "superseded").map((x) => String(x.id)));
  for (const sig of sigs) {
    if (sig.snapshot_id && dead.has(String(sig.snapshot_id))) continue;
    const rows = signers.filter((s) => s.signature_id === sig.id)
      .map((s) => ({ roleKey: s.role_key, required: s.required, status: s.status }));
    if (investorSideSigned({ providerStatus: sig.provider_status, signers: rows })) out.add(String(sig.offering_document_id));
  }
  return out;
}

export async function onboardingDetail(userId: string, onboardingId: string): Promise<any> {
  const { actor, row, role } = await assertOnboardingAccess(userId, onboardingId);
  const { result: readiness, facts } = await computeReadinessFor(row);
  const exceptions = await openExceptions(row.id);
  const fundingGate = canInvestorFund({
    stage: row.stage,
    requirements: facts.requirements,
    approvedToFundAt: row.approved_to_fund_at,
    countersignTiming: facts.countersignTiming,
    openBlockingExceptions: exceptions.filter((e) => e.severity === "blocking").length,
  });

  const [{ data: offering }, { data: profiles }] = await Promise.all([
    db().from("offerings").select("id, name, slug, min_investment_cents").eq("id", row.offering_id).maybeSingle(),
    db()
      .from("investment_profiles")
      .select("id, display_label, profile_type")
      .eq("owner_user_id", row.investor_user_id),
  ]);

  const questionnaire = await publishedQuestionnaire(row.offering_id, row.created_at ?? null);
  const locks = questionnaire ? await subscriptionLocks(row, (questionnaire.questions ?? []) as Question[]) : null;
  const { fillMissingInvestorAnswers } = await import("@/lib/subscription-prefill");
  const journey = journeyFromReadiness(readiness, facts.requirements, {
    stage: row.stage,
    approvedToFund: Boolean(row.approved_to_fund_at),
    fundingUnlocked: fundingGate.allowed,
    fundingStatus: row.funding_status,
    investorReportsSent: Boolean(row.investor_reports_sent_at),
  });

  const investorSignedDocIds = await investorSideSignedDocuments(row);

  const base = {
    id: row.id as string,
    offering: {
      id: offering?.id,
      name: offering?.name,
      slug: offering?.slug,
      minInvestmentCents: offering?.min_investment_cents ?? 0,
    },
    stage: row.stage as OnboardingStage,
    fundingStatus: row.funding_status as FundingStatus,
    requestedAmountCents: investmentAmountCents(row),
    acceptedAmountCents: row.accepted_amount_cents as number | null,
    fundedAmountCents: row.funded_amount_cents as number,
    closedAmountCents: row.closed_amount_cents as number | null,
    investmentProfileId: row.investment_profile_id as string | null,
    profileLabel: (facts.profile?.display_label ?? null) as string | null,
    profileType: (facts.profile?.profile_type ?? null) as string | null,
    requirements: facts.requirements,
    checklist: progressChecklist(facts.requirements, Boolean(row.approved_to_fund_at)),
    readinessNextAction: readiness.nextAction ? { label: readiness.nextAction.label, owner: readiness.nextAction.owner } : null,
    readinessItems: readiness.items.map((i) => ({ key: i.key, label: i.label, status: i.status })),
    approvedToFund: Boolean(row.approved_to_fund_at),
    fundingUnlocked: fundingGate.allowed,
    fundingBlockedReasons: fundingGate.reasons,
    countersignTiming: facts.countersignTiming,
    awaitingCountersign: !row.approved_to_fund_at && fundingGate.allowed,
    questionnaire: questionnaire ? { version: questionnaire.version, questions: locks?.questions ?? questionnaire.questions, sectionTitle: (questionnaire as any).sectionTitle ?? null, sectionStartKey: (questionnaire as any).sectionStartKey ?? null } : null,
    questionnaireResponses: { ...fillMissingInvestorAnswers((row.questionnaire_responses ?? {}) as Record<string, unknown>, locks?.supplied ?? {}, (questionnaire?.questions ?? []).map((q: Question) => q.key)), ...Object.fromEntries(Object.entries(locks?.locked ?? {}).filter(([, v]) => v != null)) },
    questionnaireLocked: locks?.locked ?? {},
    questionnairePreparedByTeam: row.questionnaire_source === "fund_team" && !row.questionnaire_submitted_at,
    questionnaireSignature: (await import("@/lib/questionnaire-signature")).questionnaireSignatureView(row.questionnaire_signature),
    questionnaireSubscription: facts.questionnaireSigning,
    documentTemplateVersion: row.document_template_version as number | null,
    executedSnapshot: row.executed_snapshot,
    availableProfiles: (profiles ?? []) as any[],
    exceptions: exceptions.map((e) => ({
      id: e.id,
      type: e.exception_type,
      severity: e.severity,
      owner: e.owner,
      detail: e.detail,
    })),
    acceptedAt: row.accepted_at as string | null,
    closedAt: row.closed_at as string | null,
    exemption: (facts.offering as any).exemption ?? null,
    // Display only: investor-side signature recorded while a countersignature is pending.
    documents: facts.documents.map((d: any) => ({ ...d, investorSigned: !d.signed && investorSignedDocIds.has(String(d.id)) })),
    verification: verificationSummary(facts.requirements),
    journey,
    nextStep: nextJourneyStep(journey),
    investorReportsSent: Boolean(row.investor_reports_sent_at),
  };

  if (role === "manager") {
    // Managers see progress, never compliance material or the executed snapshot.
    return managerSafeView({
      ...base,
      requirements: facts.requirements.map((r) => ({ key: r.key, label: r.label, state: r.state })),
      questionnaireResponses: {},
      actorRole: role,
    });
  }
  return { ...base, actorRole: role, actorUserId: actor.userId };
}

// --------------------------------------------------------- funding

/** Approved, versioned banking instructions - released only by Harmonious. */
export async function fundingInstructions(userId: string, onboardingId: string) {
  const { row, role } = await assertOnboardingAccess(userId, onboardingId);
  if (role === "manager") forbid("fund managers do not receive investor funding instructions.");
  const facts = await gatherFacts(row);
  const exceptions = await openExceptions(row.id);
  const gate = canInvestorFund({
    stage: row.stage,
    requirements: facts.requirements,
    approvedToFundAt: row.approved_to_fund_at,
    countersignTiming: facts.countersignTiming,
    openBlockingExceptions: exceptions.filter((e) => e.severity === "blocking").length,
  });
  if (!gate.allowed) return { unlocked: false, reasons: gate.reasons, instructions: null };

  // Server read of the released version only (investor access already checked above).
  const { data: wire, error: wireError } = await db().rpc("released_wire_details", { p_offering_id: row.offering_id });
  if (wireError) fail("We couldn't load the fund's released bank details. Please try again.");
  const rawDetails = (wire as Record<string, unknown> | null) ?? null;
  // Show only the instructions that apply: USA-only, international-only, or (for "both") by where the investor is located.
  const { instructionsForInvestor, DOMESTIC_WIRE_FIELDS, INTL_WIRE_FIELDS } = await import("@/lib/wire-scope");
  const { data: prof } = row.investment_profile_id ? await db().from("investment_profiles").select("country").eq("id", row.investment_profile_id).maybeSingle() : { data: null };
  const { data: per } = row.person_id ? await db().from("persons").select("residence_country, country").eq("id", row.person_id).maybeSingle() : { data: null };
  const investorCountry = (prof as any)?.country || (per as any)?.residence_country || (per as any)?.country || null;
  const shown = instructionsForInvestor(rawDetails, investorCountry);
  const keep = new Set<string>([...(shown.domestic ? DOMESTIC_WIRE_FIELDS : []), ...(shown.international ? INTL_WIRE_FIELDS : [])]);
  const details = rawDetails ? Object.fromEntries(Object.entries(rawDetails as Record<string, unknown>).filter(([k, v]) => keep.has(k) && String(v ?? "").trim()).map(([k, v]) => [k, String(v)])) as Record<string, string> : null;
  const { data: setup } = await db()
    .from("fund_setups")
    .select("id")
    .eq("offering_id", row.offering_id)
    .maybeSingle();
  const { data: banking } = setup?.id
    ? await db().from("fund_banking_setups").select("*").eq("setup_id", setup.id).maybeSingle()
    : { data: null };

  const { wireReleaseState } = await import("@/lib/wire-release.server");
  const { wireReleaseBlocker } = await import("@/lib/wire-release");
  const release = await wireReleaseState(row.offering_id);
  if (!banking || !release.available || !details || Object.keys(details).length === 0) {
    return {
      unlocked: false,
      reasons: [wireReleaseBlocker(release) ?? "The fund's banking instructions have not been released yet."],
      instructions: null,
    };
  }
  const { normalizePaymentMethods, PAYMENT_METHOD_TIMELINE } = await import("@/lib/payment-methods");
  const { data: pm } = await db().from("offerings").select("payment_methods, check_payable_to, check_mail_address").eq("id", row.offering_id).maybeSingle();
  const methods = normalizePaymentMethods((pm as any)?.payment_methods).filter((m) => m !== "ach" || !!shown.domestic);
  // Sending bank and account name the investor already reported on an earlier
  // wire (this fund or a prior one) so they never retype their wire details.
  let savedWire: { sendingBank: string | null; senderName: string | null } | null = null;
  const profileRows = row.investment_profile_id
    ? db().from("investor_onboardings").select("id").eq("investment_profile_id", row.investment_profile_id)
    : db().from("investor_onboardings").select("id").eq("investor_user_id", row.investor_user_id);
  const { data: sameInvestorRows } = await profileRows;
  const sameIds = ((sameInvestorRows ?? []) as any[]).map((r) => r.id as string);
  if (sameIds.length) {
    const { data: lastReport } = await db()
      .from("investor_onboarding_events")
      .select("detail, created_at")
      .eq("event", "investor_reports_funds_sent")
      .in("onboarding_id", sameIds)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (lastReport) {
      const rd = (lastReport.detail ?? {}) as Record<string, unknown>;
      savedWire = {
        sendingBank: typeof rd["sendingBank"] === "string" && rd["sendingBank"].trim() ? rd["sendingBank"] : null,
        senderName: typeof rd["senderName"] === "string" && rd["senderName"].trim() ? rd["senderName"] : null,
      };
    }
  }
  return {
    unlocked: true,
    reasons: [] as string[],
    saved: savedWire,
    instructions: {
      methods: methods.map((m) => ({ method: m, timeline: PAYMENT_METHOD_TIMELINE[m] })),
      check: methods.includes("check") ? { payableTo: (pm as any)?.check_payable_to ?? null, mailTo: (pm as any)?.check_mail_address ?? null } : null,
      bankName: banking.bank_name as string | null,
      details,
      expectedAmountCents: row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents,
      reference: `${String(row.id).slice(0, 8).toUpperCase()}`,
      warning:
        "Always confirm funding instructions inside this portal. Harmonious will never send changed bank details by email.",
    },
  };
}

// ---------------------------------------------- Harmonious operations

export async function reviewQueue(
  userId: string,
  filters: {
    offeringId?: string | null;
    bucket?: string | null;
    investorUserId?: string | null;
    assignedTo?: string | null;
  } = {},
) {
  await assertStaff(userId);
  let query = db().from("investor_onboardings").select("*").order("last_activity_at", { ascending: true });
  if (filters.offeringId) query = query.eq("offering_id", filters.offeringId);
  if (filters.investorUserId) query = query.eq("investor_user_id", filters.investorUserId);
  if (filters.assignedTo) query = query.eq("assigned_to", filters.assignedTo);
  const { data } = await query;
  const rows = (data ?? []) as any[];

  // Investor corrections of prepared material facts get surfaced for Harmonious review.
  const { data: corr } = rows.length
    ? await db().from("investor_prep_field_reviews").select("onboarding_id").eq("action", "corrected").eq("material", true)
        .in("onboarding_id", rows.map((r) => r.id))
    : { data: [] as any[] };
  const correctionCount = new Map<string, number>();
  for (const c of (corr ?? []) as any[]) correctionCount.set(c.onboarding_id, (correctionCount.get(c.onboarding_id) ?? 0) + 1);

  // Read related records once per batch instead of per onboarding (was N+1 and timed out).
  const items = [] as any[];
  const BATCH = 60;
  const batches: any[][] = [];
  for (let i = 0; i < rows.length; i += BATCH) batches.push(rows.slice(i, i + BATCH));
  const loaded = await Promise.all(batches.map((b) => loadReadinessInputs(b)));
  const pairs: Array<[any, ReadinessInputs]> = [];
  batches.forEach((b, i) => b.forEach((row) => pairs.push([row, loaded[i]!])));
  const resolved = await Promise.all(pairs.map(async ([row, I]) => [row, await gatherFacts(row, I), I.exceptions.get(String(row.id)) ?? []] as const));
  for (const [row, facts, exceptions] of resolved) {
    const bucket = queueBucket({
      stage: row.stage,
      fundingStatus: row.funding_status,
      requirements: facts.requirements,
      exceptionTypes: exceptions.map((e) => e.exception_type as ExceptionType),
      acceptedAt: row.accepted_at,
    });
    items.push({
      id: row.id,
      offeringId: row.offering_id,
      investorUserId: row.investor_user_id,
      investmentProfileId: row.investment_profile_id,
      profileLabel: facts.profile?.display_label ?? null,
      person: facts.person ?? null,
      profile: facts.profile ?? null,
      stage: row.stage,
      bucket,
      fundingStatus: row.funding_status,
      requestedAmountCents: investmentAmountCents(row),
      acceptedAmountCents: row.accepted_amount_cents,
      exceptions: exceptions.length,
      materialCorrections: correctionCount.get(row.id) ?? 0,
      assignedTo: row.assigned_to,
      ageDays: Math.floor(
        (Date.now() - new Date(row.last_activity_at ?? row.created_at).getTime()) / 86_400_000,
      ),
    });
  }
  const filtered = filters.bucket ? items.filter((i) => i.bucket === filters.bucket) : items;

  const offeringIds = [...new Set(filtered.map((i) => i.offeringId))];
  const investorIds = [...new Set(filtered.map((i) => i.investorUserId).filter(Boolean))];
  const [{ data: offerings }, { data: people }] = await Promise.all([
    offeringIds.length
      ? db().from("offerings").select("id, name").in("id", offeringIds)
      : Promise.resolve({ data: [] as any[] }),
    investorIds.length
      ? db().from("profiles").select("user_id, legal_name, email").in("user_id", investorIds)
      : Promise.resolve({ data: [] as any[] }),
  ]);
  const offeringName = new Map(((offerings ?? []) as any[]).map((o) => [o.id, o.name]));
  const investor = new Map(((people ?? []) as any[]).map((p) => [p.user_id, p]));

  return {
    items: filtered.map(({ person, profile, ...i }) => {
      // Investors added before sign-in have no account: name them from the investment's own records.
      const label = queueInvestorLabel({ person, profile, account: i.investorUserId ? investor.get(i.investorUserId) : null });
      return {
        ...i,
        offeringName: offeringName.get(i.offeringId) ?? "Fund",
        investorName: label.investorName,
        contactName: label.contactName,
        investorEmail: label.investorEmail,
        isEntity: label.isEntity,
      };
    }),
  };
}

/** One consolidated page: everything Harmonious needs to decide. */
export async function reviewDetail(userId: string, onboardingId: string) {
  await assertAdmitter(userId, onboardingId);
  const row = await onboardingRow(onboardingId);
  const facts = await gatherFacts(row);
  const exceptions = await openExceptions(row.id);
  const [{ data: allExceptions }, { data: events }, { data: investorProfile }] = await Promise.all([
    db()
      .from("investor_onboarding_exceptions")
      .select("*")
      .eq("onboarding_id", row.id)
      .order("created_at", { ascending: false }),
    db()
      .from("investor_onboarding_events")
      .select("*")
      .eq("onboarding_id", row.id)
      .order("created_at", { ascending: false })
      .limit(100),
    db().from("profiles").select("user_id, legal_name, email").eq("user_id", row.investor_user_id).maybeSingle(),
  ]);

  const blocking = exceptions.filter((e) => e.severity === "blocking").length;
  const fundingGate = canInvestorFund({
    stage: row.stage,
    requirements: facts.requirements,
    approvedToFundAt: row.approved_to_fund_at,
    countersignTiming: facts.countersignTiming,
    openBlockingExceptions: blocking,
  });
  const minimumMissing = await minimumSideLetterMissing(row, facts.offering);
  const closingGate = canCloseInvestment({
    stage: row.stage,
    requirements: facts.requirements,
    approvedToFundAt: row.approved_to_fund_at,
    countersignTiming: facts.countersignTiming,
    openBlockingExceptions: blocking,
    fundingStatus: row.funding_status,
    fundingReconciled: isReconciledFunding(row.funding_status),
    acceptedAt: row.accepted_at,
    acceptedAmountCents: row.accepted_amount_cents,
    minimumSideLetterMissing: minimumMissing,
  });
  const admissionGate = canConfirmAdmission({
    stage: row.stage,
    requirements: facts.requirements,
    approvedToFundAt: row.approved_to_fund_at,
    openBlockingExceptions: blocking,
    fundingStatus: row.funding_status,
    fundingReconciled: isReconciledFunding(row.funding_status),
    acceptedAt: row.accepted_at,
    acceptedAmountCents: Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0),
    minimumSideLetterMissing: minimumMissing,
  });

  return {
    onboarding: row,
    investor: investorProfile ?? null,
    profile: facts.profile,
    entity: facts.entity,
    relatedPeople: facts.related.map((r) => ({
      role: r.role,
      personId: r.person_id,
      ownershipPercent: r.ownership_percent,
      isAuthorizedSigner: r.is_authorized_signer,
      verificationStatus: r.verification_status,
    })),
    person: facts.person
      ? {
          id: facts.person.id,
          kycStatus: facts.person.kyc_status,
          amlStatus: facts.person.aml_status,
          // Never the reference or full identifier - last four only.
          taxIdLast4: facts.person.tax_id_last4,
        }
      : null,
    accreditation: facts.accreditation,
    tax: facts.tax,
    requirements: facts.requirements,
    exceptions: (allExceptions ?? []) as any[],
    events: (events ?? []) as any[],
    canApproveToFund: outstandingRequirements(facts.requirements).length === 0 && blocking === 0,
    fundingGate,
    closingGate,
    canAdmit: !row.removed_at && admissionGate.allowed,
  };
}

/** Open requirements and blocking issues for one investment (server-only helper). */
export async function readinessBlockers(onboardingId: string) {
  const row = await onboardingRow(onboardingId);
  const facts = await gatherFacts(row);
  const exceptions = await openExceptions(row.id);
  return { outstanding: outstandingRequirements(facts.requirements).length, blocking: exceptions.filter((e) => e.severity === "blocking").length };
}

async function admitIfCountersigned(onboardingId: string, status: string) {
  if (status !== "funded") return;
  const { acceptAfterCountersign } = await import("@/lib/fund-countersign-complete.server");
  await acceptAfterCountersign(db(), onboardingId).catch((e) => console.error("[countersign] admit after funding failed", e));
}

export async function approveToFund(userId: string, input: { onboardingId: string; acceptedAmountCents?: number }) {
  const row = await onboardingRow(input.onboardingId);
  const actor = await onboardingActor(userId);
  if (!actor.isStaff && !actor.managedOfferingIds.includes(row.offering_id)) forbid("Only authorized Harmonious staff or a fund manager assigned to this fund may approve the subscription.");
  if (row.investor_user_id === userId) forbid("Another authorized reviewer must approve your own subscription.");
  const facts = await gatherFacts(row);
  const exceptions = await openExceptions(row.id);
  const blocking = exceptions.filter((e) => e.severity === "blocking").length;
  const outstanding = outstandingRequirements(facts.requirements);
  const firstOutstanding = outstanding[0];
  if (firstOutstanding) fail(`${firstOutstanding.label} is not complete.`);
  if (blocking > 0) fail("Resolve the open issues on this investment first.");

  const accepted = Number(input.acceptedAmountCents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
  if (accepted <= 0) fail("Record the accepted subscription amount.");

  if (!subscriptionReadyForReview(row.stage, facts.requirements, Boolean(row.removed_at), Boolean(row.approved_to_fund_at), blocking)) fail("This investment is not available for subscription approval.");
  await advanceSubscriptionToReview(row, facts.requirements, blocking, { actorUserId: userId, trigger: "approveToFund" });
  const problem = stageTransitionError(row.stage, "approved_to_fund");
  if (problem) fail(problem);

  await touch(row.id, {
    stage: "approved_to_fund",
    accepted_amount_cents: accepted,
    approved_to_fund_by: actor.userId,
    approved_to_fund_at: nowIso(),
    funding_released_at: nowIso(),
  });
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "approved_to_fund",
    fromStatus: row.stage,
    toStatus: "approved_to_fund",
    detail: { acceptedAmountCents: accepted },
    actorUserId: actor.userId,
    actorRole: actor.isStaff ? "harmonious" : "fund_manager",
  });
  await touch(row.id, { stage: "awaiting_funds" });
  await syncInvitation(row);
  const { notifyInvestorApproval } = await import('@/lib/investor-approval-notify.server');
  await notifyInvestorApproval({ onboardingId: row.id, action: 'fund', ref: `approved:${row.id}` });
  return { approved: true, acceptedAmountCents: accepted };
}

/** Canonical facts, not an import's stale stage, determine review eligibility. Never approves. */
async function advanceSubscriptionToReview(row: any, requirements: RequirementResult[], blocking: number, ctx: { actorUserId: string | null; trigger: string }) {
  if (row.stage === "harmonious_review" || !subscriptionReadyForReview(row.stage, requirements, Boolean(row.removed_at), Boolean(row.approved_to_fund_at), blocking)) return;
  const from = row.stage;
  const { data: advanced, error } = await db().from("investor_onboardings")
    .update({ stage: "harmonious_review", updated_at: nowIso() }).eq("id", row.id).eq("stage", from).is("removed_at", null).is("approved_to_fund_at", null).select("id").maybeSingle();
  if (error) fail("The completed subscription could not be sent for review.");
  if (!advanced) fail("This investment changed. Refresh before approving.");
  row.stage = "harmonious_review";
  await recordEvent({ onboardingId: row.id, offeringId: row.offering_id, event: "subscription_ready_for_review", fromStatus: from, toStatus: row.stage, actorUserId: ctx.actorUserId, actorRole: "system", detail: { trigger: ctx.trigger } });
  const { notifyInvestorApproval } = await import("./investor-approval-notify.server");
  await notifyInvestorApproval({ onboardingId: row.id, action: "review", ref: `subscription-ready:${row.id}` });
}

/** Submit subscription on its own once the signing service confirms every investor signature.
 *  Same executed record as the investor's Submit click (written once, never rewritten), marked automatic. */
async function autoSubmitSignedSubscription(row: any, facts: any, blocking: number, ctx: { actorUserId: string | null; trigger: string }) {
  const { shouldAutoSubmitSubscription, autoSubmitSigner, lastSignedAt } = await import("./subscription-auto-submit");
  // Questionnaire signing needs the investor's own final confirmation; it is never submitted for them.
  if (facts.questionnaireSigning) return false;
  // The investor's own confirmed signatures (from the signing service's per-signer record), also before the fund countersigns.
  const { data: mine } = row.application_id
    ? await db().from("document_signature_signers").select("signer_name, signed_at, role_key, status").eq("application_id", row.application_id).in("role_key", ["investor", "named_signer"]).eq("status", "signed")
    : { data: [] };
  const investorSigs = [...((mine ?? []) as any[]).map((r) => ({ signer_name: r.signer_name, signed_at: r.signed_at })), ...(facts.completedSignatures ?? []), ...(facts.classSigning?.applies ? facts.classSigning.signatures : [])];
  if (!shouldAutoSubmitSubscription({ stage: String(row.stage), removed: Boolean(row.removed_at), executed: Boolean(row.executed_snapshot), blockingExceptions: blocking, requirements: facts.requirements, confirmedSignatures: investorSigs.length })) return false;
  const signer = autoSubmitSigner({
    signatures: investorSigs, isEntity: Boolean(facts.isEntity),
    profileLegalName: facts.profile?.legal_name ?? null, personName: [facts.person?.legal_first_name, facts.person?.legal_middle_name, facts.person?.legal_last_name].filter(Boolean).join(" ") || null,
  });
  if (!signer) return false;
  const { onboardingPreflight } = await import("@/lib/onboarding-compliance.server");
  if ((await onboardingPreflight(row.id)).length) return false;
  let version = row.document_template_version as number | null;
  if (!version) {
    const { data: docs } = await db().from("offering_documents").select("current_version").eq("offering_id", row.offering_id);
    version = ((docs ?? []) as any[]).length ? Math.max(...((docs ?? []) as any[]).map((d) => Number(d.current_version ?? 1))) : null;
  }
  if (!version) return false;
  const entityName = facts.isEntity ? (facts.profile?.legal_name ?? facts.profile?.display_label ?? null) : null;
  const snapshot = {
    signedAt: lastSignedAt(((mine ?? []) as any[]).length ? (mine as any[]) : investorSigs) ?? nowIso(), signerName: signer.signerName, capacity: signer.capacity,
    attribution: signatureAttribution({ signerName: signer.signerName, capacity: signer.capacity, entityName }),
    investmentProfileId: row.investment_profile_id, profileType: facts.profile?.profile_type ?? null, profileLegalName: facts.profile?.legal_name ?? null,
    offeringId: row.offering_id, requestedAmountCents: investmentAmountCents(row), documentTemplateVersion: version,
    questionnaireVersion: row.questionnaire_version, submittedAutomatically: true,
    ...(facts.classSigning?.applies ? { signingMethod: "class_agreements" } : {}),
    questionnaireSignature: (await import("./questionnaire-signature")).questionnaireSignatureForSnapshot(row.questionnaire_signature),
  };
  const { data: done, error } = await db().from("investor_onboardings")
    .update({ executed_snapshot: snapshot, document_template_version: version, updated_at: nowIso() })
    .eq("id", row.id).is("executed_snapshot", null).is("removed_at", null).select("id").maybeSingle();
  if (error || !done) return false;
  row.executed_snapshot = snapshot; row.document_template_version = version;
  await recordEvent({ onboardingId: row.id, offeringId: row.offering_id, event: "signature_completed", toStatus: row.stage, actorUserId: ctx.actorUserId, actorRole: "system",
    detail: { attribution: snapshot.attribution, automatic: true, trigger: ctx.trigger } });
  await syncInvitation(row);
  return true;
}

/** Read-only eligibility for the existing exact-investment approval button. */
export async function subscriptionApprovalAvailable(userId: string, onboardingId: string) {
  const row = await onboardingRow(onboardingId);
  const actor = await onboardingActor(userId);
  if ((!actor.isStaff && !actor.managedOfferingIds.includes(row.offering_id)) || row.investor_user_id === userId) return false;
  const facts = await gatherFacts(row);
  const blocking = (await openExceptions(row.id)).filter(e => e.severity === "blocking").length;
  return subscriptionReadyForReview(row.stage, facts.requirements, Boolean(row.removed_at), Boolean(row.approved_to_fund_at), blocking);
}

export async function setOnboardingStage(userId: string, input: { onboardingId: string; stage: string }) {
  const actor = await assertStaff(userId);
  const row = await onboardingRow(input.onboardingId);
  const problem = stageTransitionError(row.stage, input.stage);
  if (problem) fail(problem);
  await touch(row.id, { stage: input.stage });
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "stage_changed",
    fromStatus: row.stage,
    toStatus: input.stage,
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { stage: input.stage };
}

export async function assignOnboarding(userId: string, input: { onboardingId: string; assignee: string | null }) {
  const actor = await assertStaff(userId);
  if (input.assignee) {
    const { viewerScope } = await import("@/lib/staff-directory.server");
    const { mayOwnOnboarding } = await import("@/lib/ops-work-items");
    const scope = await viewerScope(userId);
    if (!scope.staff.has(input.assignee) || !mayOwnOnboarding(scope.staff.get(input.assignee) ?? [])) {
      fail("Choose an active staff member who can handle investor work.");
    }
  }
  await touch(input.onboardingId, { assigned_to: input.assignee });
  await recordEvent({
    onboardingId: input.onboardingId,
    event: "assigned",
    detail: { assignee: input.assignee },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { assigned: input.assignee };
}

// -------------------------------------------------------- exceptions

export async function raiseException(
  userId: string,
  input: {
    onboardingId: string;
    type: string;
    severity?: string;
    owner?: string;
    detail?: string | null;
  },
) {
  const actor = await assertStaff(userId);
  if (!isExceptionType(input.type)) fail("That is not a recognized exception.");
  const { data, error } = await db()
    .from("investor_onboarding_exceptions")
    .insert({
      onboarding_id: input.onboardingId,
      exception_type: input.type,
      severity: input.severity ?? "blocking",
      owner: input.owner ?? "harmonious",
      detail: input.detail ?? null,
      raised_by: actor.userId,
    })
    .select("*")
    .single();
  if (error) fail(error.message);
  await recordEvent({
    onboardingId: input.onboardingId,
    event: "exception_raised",
    toStatus: input.type,
    subjectTable: "investor_onboarding_exceptions",
    subjectId: data.id,
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { exceptionId: data.id as string };
}

export async function resolveException(
  userId: string,
  input: { exceptionId: string; resolution: string },
) {
  const { data: existing } = await db()
    .from("investor_onboarding_exceptions")
    .select("*")
    .eq("id", input.exceptionId)
    .maybeSingle();
  if (!existing) fail("That issue was not found.");
  // Harmonious, or the fund's own manager on an investment in their fund (never their own investment).
  const base = await onboardingActor(userId);
  let actor = base;
  let resolverRole: "harmonious" | "manager" = "harmonious";
  if (!base.isStaff) {
    if (!existing.onboarding_id) forbid("only Harmonious can resolve this issue.");
    const access = await assertOnboardingAccess(userId, String(existing.onboarding_id));
    if (access.role !== "manager") forbid("only this fund's manager or Harmonious can resolve this issue.");
    if (String(input.resolution ?? "").trim().length < 10) fail("Say how this was resolved (at least 10 characters).");
    actor = access.actor;
    resolverRole = "manager";
  }
  await db()
    .from("investor_onboarding_exceptions")
    .update({
      status: "resolved",
      resolution: input.resolution,
      resolved_by: actor.userId,
      resolved_at: nowIso(),
    })
    .eq("id", input.exceptionId);
  await recordEvent({
    onboardingId: existing.onboarding_id,
    event: "exception_resolved",
    subjectTable: "investor_onboarding_exceptions",
    subjectId: input.exceptionId,
    detail: { resolution: input.resolution },
    actorUserId: actor.userId,
    actorRole: resolverRole,
  });
  return { resolved: true };
}

/**
 * After money is recorded: close shortfall/overage alerts whose amounts are now out of date and
 * raise a current one only when the amount still does not match (fundingExceptionPlan). Each
 * automatic close is recorded with its reason; an overage is never closed by a full match.
 */
async function settleFundingExceptions(userId: string, actorUserId: string, onboardingId: string, status: string, expected: number, funded: number) {
  const { fundingExceptionPlan } = await import("@/lib/onboarding-exception-reason");
  const open = (await openExceptions(onboardingId)).map((e) => ({ id: String(e.id), type: String(e.exception_type) }));
  const plan = fundingExceptionPlan({ status, expectedCents: expected, receivedCents: funded, open });
  for (const r of plan.resolve) {
    const { data: closed } = await db()
      .from("investor_onboarding_exceptions")
      .update({ status: "resolved", resolution: r.resolution, resolved_by: actorUserId, resolved_at: nowIso() })
      .eq("id", r.id)
      .eq("status", "open")
      .select("id");
    if (!(closed ?? []).length) continue;
    await recordEvent({
      onboardingId,
      event: "exception_resolved",
      subjectTable: "investor_onboarding_exceptions",
      subjectId: r.id,
      detail: { resolution: r.resolution, automatic: true, trigger: "funding_recorded" },
      actorUserId,
      actorRole: "harmonious",
    });
  }
  if (plan.raise) await raiseException(userId, { onboardingId, type: plan.raise.type, severity: "blocking", detail: plan.raise.detail });
}

/** Staff only: open issues on one investment, worded for the person resolving them. */
export async function listOpenExceptions(userId: string, onboardingId: string) {
  const access = await assertOnboardingAccess(userId, onboardingId);
  if (access.role === "investor") forbid("only this fund's manager or Harmonious can open these issues.");
  const { exceptionLabel, exceptionReason } = await import("@/lib/onboarding-exception-reason");
  return (await openExceptions(onboardingId))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .map((e) => ({
      id: String(e.id),
      type: String(e.exception_type),
      label: exceptionLabel(String(e.exception_type)),
      reason: exceptionReason({ type: e.exception_type, detail: e.detail }),
      severity: String(e.severity),
      owner: (e.owner ?? null) as string | null,
      raisedAt: String(e.created_at),
    }));
}

// ------------------------------------------------ funding reconciliation

/**
 * Apply an authoritative bank transaction to an investor. Harmonious only;
 * ambiguous activity is refused and raised as an exception instead.
 */
export async function applyBankActivity(
  userId: string,
  input: { bankTransactionId: string; onboardingId?: string | null; requestHistoricalReview?: boolean; additionalDepositConfirmation?: { receiptKey: string; currentCents: number; depositCents: number } | null;
    /** Staff reviewed this wire as part of earlier imported money: it is linked as evidence and adds nothing. */
    coverEarlierReceipt?: { receiptKey: string; currentCents: number; depositCents: number } | null },
) {
  // Harmonious counts any fund's deposit; a manager counts only on a fund they are listed on, and only for a named investor.
  const actor = await onboardingActor(userId);
  if (!actor.isStaff && !actor.managedOfferingIds.length) forbid("Only Harmonious or this fund's manager can count a deposit toward funding.");
  const { data: txn } = await db()
    .from("bank_transactions")
    .select("*")
    .eq("id", input.bankTransactionId)
    .maybeSingle();
  const byManager = !actor.isStaff;
  if (byManager && (!txn || !actor.managedOfferingIds.includes(String(txn.offering_id)))) forbid("Only Harmonious or this fund's manager can count a deposit toward funding.");
  if (!txn) fail("That bank transaction was not found.");
  if (byManager && !input.onboardingId) fail("Pick the investor this deposit belongs to.");
  if (!(Number(txn.amount_cents) > 0)) fail("Only incoming deposits can be matched to an investment.");

  const { data: candidatesRaw } = await db()
    .from("investor_onboardings")
    .select("*")
    .eq("offering_id", txn.offering_id)
    .in("stage", ["approved_to_fund", "awaiting_funds", "funded"]);
  const candidates = ((candidatesRaw ?? []) as any[]).map((c) => ({
    onboardingId: c.id as string,
    offeringId: c.offering_id as string,
    investorUserId: c.investor_user_id as string,
    investmentProfileId: c.investment_profile_id as string | null,
    expectedAmountCents: Number(c.accepted_amount_cents ?? c.commitment_amount_cents ?? c.requested_amount_cents ?? 0),
    reference: String(c.id).slice(0, 8).toUpperCase(),
  }));

  const { data: applied } = await db()
    .from("investor_onboarding_events")
    .select("subject_id")
    .eq("event", "bank_transaction_matched");
  const appliedIds = ((applied ?? []) as any[]).map((a) => String(a.subject_id));

  let onboardingId = input.onboardingId ?? null;
  let reasons: string[] = [byManager ? "Matched by the fund manager" : "Matched by Harmonious"];
  if (!onboardingId) {
    const outcome = matchBankActivity(
      {
        offeringId: txn.offering_id,
        amountCents: Number(txn.amount_cents),
        reference: txn.description ?? txn.name,
        postedOn: txn.posted_on,
        transactionId: txn.id,
      },
      candidates,
      appliedIds,
    );
    if (outcome.kind === "exception") {
      return { matched: false, reason: outcome.reason, candidates: outcome.candidates };
    }
    onboardingId = outcome.onboardingId;
    reasons = outcome.reasons;
  } else if (appliedIds.includes(String(txn.id))) {
    fail("This bank transaction has already been applied to an investment.");
  }

  const row = await onboardingRow(onboardingId);
  if (row.offering_id !== txn.offering_id || row.removed_at || row.merged_into_onboarding_id) fail("This deposit must belong to this investment’s fund and an active investment record.");
  if (byManager && row.investor_user_id && String(row.investor_user_id) === actor.userId) fail("You can't count a deposit toward your own investment. Harmonious confirms it.");
  const expected = Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
  // Money already recorded by hand for this investment (same amount, not yet confirmed by a bank
  // line) is confirmed by this deposit instead of being counted a second time.
  const { data: priorMoney, error: priorMoneyError } = await db()
    .from("investor_onboarding_events")
    .select("id, event, detail, subject_id")
    .eq("onboarding_id", row.id)
    .in("event", ["manual_receipt_recorded", "manual_receipt_removed", "bank_transaction_matched"]);
  if (priorMoneyError) fail("Couldn't check existing receipts. Try again before matching this deposit.");
  // A receipt removed as a mistake no longer counts, so it never confirms a later deposit.
  const { liveManualReceipts } = await import("@/lib/receipt-removal");
  const liveMoney = [...liveManualReceipts((priorMoney ?? []) as any[]), ...((priorMoney ?? []) as any[]).filter((e) => e.event === "bank_transaction_matched")];
  const { manualReceiptToConfirm, additionalDepositReview, additionalDepositConfirmed } = await import("@/lib/manual-receipt-match");
  const confirmsManualReceiptId = manualReceiptToConfirm(
    liveMoney.filter((e) => e.event === "manual_receipt_recorded").map((e) => ({ id: String(e.id), amountCents: Number(e.detail?.amountCents ?? 0) })),
    liveMoney.filter((e) => e.event === "bank_transaction_matched").map((e) => ({ confirmsManualReceiptId: e.detail?.confirmsManualReceiptId ? String(e.detail.confirmsManualReceiptId) : null })),
    Number(txn.amount_cents),
  );
  const historicalReview = additionalDepositReview(
    liveMoney.filter((e) => e.event === "manual_receipt_recorded").map((e) => ({ id: String(e.id), amountCents: Number(e.detail?.amountCents ?? 0), source: e.detail?.source ?? null })),
    liveMoney.filter((e) => e.event === "bank_transaction_matched").map((e) => ({ confirmsManualReceiptId: e.detail?.confirmsManualReceiptId ?? null, coversHistoricalCents: Number(e.detail?.coversHistoricalCents ?? 0) })),
    Number(row.funded_amount_cents ?? 0), Number(txn.amount_cents),
  );
  const { mayCoverEarlierReceipt } = await import("@/lib/manual-receipt-match");
  // Linking a wire to money already recorded from the earlier import: evidence only, nothing is added.
  const coversEarlier = Boolean(historicalReview && !byManager && additionalDepositConfirmed(historicalReview, input.coverEarlierReceipt));
  if (coversEarlier && historicalReview && !mayCoverEarlierReceipt(historicalReview)) fail("This wire is larger than the earlier recorded money that is still unaccounted for. Review it as an additional deposit instead.");
  if (historicalReview && byManager) fail("This investment has earlier imported receipts, so Harmonious reviews this wire before it is counted.");
  if (historicalReview && !coversEarlier && !additionalDepositConfirmed(historicalReview, input.additionalDepositConfirmation)) {
    if (input.requestHistoricalReview && input.onboardingId) return { matched: false, needsHistoricalConfirmation: true, historicalReview, bankTransactionId: String(txn.id), onboardingId: row.id };
    fail("This investment has imported historical receipts. Open the investor’s Funding & admission section and review this wire as an additional deposit before adding money again.");
  }
  if (coversEarlier) reasons = [...reasons, "Staff confirmed this wire is part of money already recorded from the earlier import; not counted again"];
  else if (historicalReview) reasons = [...reasons, "Staff confirmed this wire is additional to imported historical receipts"];
  if (confirmsManualReceiptId) reasons = [...reasons, "Confirms money already recorded by hand; not counted again"];
  const funded = Number(row.funded_amount_cents ?? 0) + (confirmsManualReceiptId || coversEarlier ? 0 : Number(txn.amount_cents));
  const status: FundingStatus = deriveFundingStatus({
    acceptedAmountCents: expected,
    reconciledCents: funded,
  });

  await touch(row.id, {
    funded_amount_cents: funded,
    funding_status: status,
    ...(status === "funded" ? { stage: "funded" } : {}),
  });
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "bank_transaction_matched",
    subjectTable: "bank_transactions",
    subjectId: txn.id,
    toStatus: status,
    detail: { amountCents: txn.amount_cents, reasons, confirmsManualReceiptId, ...(coversEarlier ? { coversHistoricalCents: Number(txn.amount_cents), earlierReceiptReview: historicalReview } : historicalReview ? { additionalDepositConfirmation: historicalReview } : {}) },
    actorUserId: actor.userId,
    actorRole: byManager ? "fund_manager" : "harmonious",
  });

  await settleFundingExceptions(userId, actor.userId, row.id, status, expected, funded);
  await syncInvitation(row);
  await admitIfCountersigned(row.id, status);
  return { matched: true, onboardingId: row.id, fundingStatus: status, fundedAmountCents: funded, addedCents: confirmsManualReceiptId || coversEarlier ? 0 : Number(txn.amount_cents) };
}

/**
 * Harmonious records money received for an investment by hand (no bank
 * statement loaded). Staff only, append-only event, same funding math as a
 * bank match. Records what arrived; never moves money.
 */
export async function recordManualReceipt(
  userId: string,
  input: { onboardingId: string; amountCents: number; receivedOn: string; reference: string; note?: string | null | undefined },
) {
  const actor = await assertStaff(userId);
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) fail("Enter the amount received.");
  const reference = input.reference.trim();
  if (reference.length < 2) fail("Add the wire or check reference.");
  const row = await onboardingRow(input.onboardingId);
  if (row.removed_at) fail("This investment was removed from the fund.");
  // Money can arrive before the investor finishes any step. Recording it is allowed at any stage;
  // it never skips steps, signatures, approval or admission (stage only moves once already approved to fund).
  const approvedStage = ["approved_to_fund", "awaiting_funds", "funded"].includes(String(row.stage));
  const { data: prior } = await db()
    .from("investor_onboarding_events")
    .select("id, event, detail, subject_id")
    .eq("onboarding_id", row.id)
    .in("event", ["manual_receipt_recorded", "manual_receipt_removed"]);
  const { liveManualReceipts } = await import("@/lib/receipt-removal");
  if (liveManualReceipts((prior ?? []) as any[]).some((p) => String(p.detail?.reference ?? "").toLowerCase() === reference.toLowerCase())) {
    fail("A receipt with this reference is already recorded for this investment.");
  }
  const expected = Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
  const funded = Number(row.funded_amount_cents ?? 0) + input.amountCents;
  const status: FundingStatus = deriveFundingStatus({ acceptedAmountCents: expected, reconciledCents: funded });
  await touch(row.id, {
    funded_amount_cents: funded,
    funding_status: status,
    ...manualReceiptStageUpdate(row.stage, status),
  });
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "manual_receipt_recorded",
    fromStatus: row.funding_status ?? null,
    toStatus: status,
    detail: { amountCents: input.amountCents, receivedOn: input.receivedOn, reference, note: input.note?.trim() || null, source: "manual_entry", stageAtReceipt: row.stage ?? null, beforeApproval: !approvedStage },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  await settleFundingExceptions(userId, actor.userId, row.id, status, expected, funded);
  await syncInvitation(row);
  await admitIfCountersigned(row.id, status);
  return { fundingStatus: status, fundedAmountCents: funded, expectedAmountCents: expected };
}

/** Staff only: receipts recorded by hand for one investment, with whether each can still be removed. */
export async function listRecordedReceipts(userId: string, onboardingId: string) {
  await assertStaff(userId);
  const row = await onboardingRow(onboardingId);
  const { RECEIPT_EVENTS, recordedReceipts } = await import("@/lib/receipt-removal");
  const { data, error } = await db()
    .from("investor_onboarding_events")
    .select("id, event, detail, subject_id, created_at")
    .eq("onboarding_id", row.id)
    .in("event", [...RECEIPT_EVENTS])
    .order("created_at", { ascending: true });
  if (error) fail("Recorded receipts couldn't load. Try again.");
  const locked = Boolean(row.removed_at) || ["closed", "declined", "cancelled"].includes(String(row.stage));
  return {
    receivedCents: Number(row.funded_amount_cents ?? 0),
    expectedCents: Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0),
    fundingStatus: String(row.funding_status ?? "not_funded"),
    receipts: recordedReceipts((data ?? []) as any[]).map((r) => ({ ...r, blocked: r.blocked ?? (locked ? "This investment is closed, so its receipts stay as recorded." : null) })),
  };
}

/**
 * Harmonious removes a receipt that was recorded by hand by mistake (for example the same wire
 * entered twice). Staff only. The original entry stays in the history; a separate removed entry
 * with the reason is added and the received amount and funding status are updated in one step.
 * Receipts confirmed by a bank deposit, imported totals and closed investments are never changed.
 */
export async function removeRecordedReceipt(userId: string, input: { onboardingId: string; receiptEventId: string; reason: string }) {
  const actor = await assertStaff(userId);
  const reason = input.reason.trim();
  if (reason.length < 5) fail("Say why this receipt is being removed.");
  const row = await onboardingRow(input.onboardingId);
  if (row.removed_at) fail("This investment was removed from the fund.");
  if (["closed", "declined", "cancelled"].includes(String(row.stage))) fail("This investment is closed, so its receipts stay as recorded.");
  const { RECEIPT_EVENTS, recordedReceipts, receiptRemovalPlan } = await import("@/lib/receipt-removal");
  const { data, error } = await db()
    .from("investor_onboarding_events")
    .select("id, event, detail, subject_id, created_at")
    .eq("onboarding_id", row.id)
    .in("event", [...RECEIPT_EVENTS]);
  if (error) fail("Recorded receipts couldn't load. Try again.");
  const receipt = recordedReceipts((data ?? []) as any[]).find((r) => r.id === input.receiptEventId);
  if (!receipt) fail("That receipt was not found on this investment.");
  if (receipt!.blocked) fail(receipt!.blocked);
  const expected = Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
  const current = Number(row.funded_amount_cents ?? 0);
  let plan: ReturnType<typeof receiptRemovalPlan>;
  try {
    plan = receiptRemovalPlan({ amountCents: receipt!.amountCents, currentCents: current, expectedCents: expected, stage: row.stage, investorReportsSent: Boolean(row.investor_reports_sent_at) });
  } catch (e) { fail((e as Error).message); }
  const { error: saveError } = await db().rpc("remove_manual_receipt", {
    _actor: actor.userId, _onboarding: row.id, _receipt_event: receipt!.id, _reason: reason,
    _before: current, _new_total: plan!.totalCents, _funding_status: plan!.fundingStatus, _stage: plan!.stage,
  });
  if (saveError) {
    const m = String(saveError.message ?? "");
    fail(/already removed/i.test(m) ? "This receipt was already removed."
      : /confirmed by the bank/i.test(m) ? "A bank deposit confirmed this receipt, so it stays."
      : /amount changed/i.test(m) ? "The received amount changed while you were working. Reload and try again."
      : "The receipt could not be removed. Try again.");
  }
  const status = plan!.fundingStatus;
  // An overpayment alert raised only because of the mistaken entry is closed with its reason.
  if (status !== "overfunded") {
    for (const e of (await openExceptions(row.id)).filter((x) => String(x.exception_type) === "overfunding")) {
      const resolution = "Cleared: a receipt recorded by mistake was removed.";
      const { data: closed } = await db()
        .from("investor_onboarding_exceptions")
        .update({ status: "resolved", resolution, resolved_by: actor.userId, resolved_at: nowIso() })
        .eq("id", e.id).eq("status", "open").select("id");
      if (!(closed ?? []).length) continue;
      await recordEvent({ onboardingId: row.id, event: "exception_resolved", subjectTable: "investor_onboarding_exceptions", subjectId: String(e.id), detail: { resolution, automatic: true, trigger: "receipt_removed" }, actorUserId: actor.userId, actorRole: "harmonious" });
    }
  }
  await settleFundingExceptions(userId, actor.userId, row.id, status, expected, plan!.totalCents);
  await syncInvitation(await onboardingRow(row.id));
  await admitIfCountersigned(row.id, status);
  return { fundingStatus: status, fundedAmountCents: plan!.totalCents, expectedAmountCents: expected, removedCents: receipt!.amountCents };
}

/** Refresh canonical receipt side effects after an atomic historical receipt; retries heal stale projections. */
export async function completeRecordedReceipt(userId: string, onboardingId: string) {
  const actor = await assertStaff(userId);
  const row = await onboardingRow(onboardingId);
  const expected = Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
  await settleFundingExceptions(userId, actor.userId, row.id, row.funding_status, expected, Number(row.funded_amount_cents ?? 0));
  await syncInvitation(row);
  await admitIfCountersigned(row.id, row.funding_status);
  await reconcileAfter([row.id], { actorUserId: actor.userId, trigger: "wix_historical_receipt" });
}

/** Staff-only read of tagged deposits; matching still goes through applyBankActivity. */
export async function taggedDepositsFor(userId: string, onboardingId: string) {
  await assertStaff(userId);
  const { data: tags } = await db()
    .from("fund_transaction_tags")
    .select("bank_transaction_id")
    .eq("onboarding_id", onboardingId);
  const ids = ((tags ?? []) as any[]).map((t) => String(t.bank_transaction_id));
  // Deposits nobody assigned yet (e.g. a statement applied before this investor was added) are
  // suggested by name from the same fund only; matching still needs a click and the normal checks.
  const suggestedIds = new Set<string>();
  {
    const { data: ob } = await db().from("investor_onboardings").select("offering_id, investor_user_id, persons(legal_first_name, legal_last_name, preferred_name), investment_profiles(legal_name)").eq("id", onboardingId).maybeSingle();
    await (await import("@/lib/unlinked-person.server")).fillOwnPerson(db(), ob as any, "legal_first_name, legal_last_name, preferred_name");
    if (ob?.offering_id) {
      const p: any = (ob as any).persons ?? {};
      const names = [(ob as any).investment_profiles?.legal_name, p.preferred_name, [p.legal_first_name, p.legal_last_name].filter(Boolean).join(" ")];
      const [{ data: open }, { data: anyTags }] = await Promise.all([
        db().from("bank_transactions").select("id, name").eq("offering_id", ob.offering_id).gt("amount_cents", 0).is("matched_application_id", null).limit(500),
        db().from("fund_transaction_tags").select("bank_transaction_id, onboarding_id").eq("offering_id", ob.offering_id),
      ]);
      const taggedElsewhere = new Set(((anyTags ?? []) as any[]).filter((t) => t.onboarding_id).map((t) => String(t.bank_transaction_id)));
      const { depositNamesInvestor } = await import("@/lib/deposit-name-match");
      for (const t of (open ?? []) as any[]) if (!taggedElsewhere.has(String(t.id)) && depositNamesInvestor(String(t.name ?? ""), names)) { suggestedIds.add(String(t.id)); ids.push(String(t.id)); }
    }
  }
  if (!ids.length) return { deposits: [] as any[] };
  const [{ data: txns }, { data: matched }] = await Promise.all([
    db().from("bank_transactions").select("id, posted_on, amount_cents, name, description").in("id", ids),
    db().from("investor_onboarding_events").select("subject_id, onboarding_id").eq("event", "bank_transaction_matched").in("subject_id", ids),
  ]);
  const matchedTo = new Map(((matched ?? []) as any[]).map((m) => [String(m.subject_id), String(m.onboarding_id)]));
  const deposits = ((txns ?? []) as any[])
    .filter((t) => Number(t.amount_cents) > 0)
    .map((t) => ({
      bankTransactionId: String(t.id),
      postedOn: String(t.posted_on),
      amountCents: Number(t.amount_cents),
      description: String(t.name ?? "Deposit"),
      source: String(t.description ?? ""),
      matched: matchedTo.has(String(t.id)),
      matchedHere: matchedTo.get(String(t.id)) === onboardingId,
      suggested: suggestedIds.has(String(t.id)),
    }))
    .sort((a, b) => a.postedOn.localeCompare(b.postedOn));
  return { deposits };
}

// ------------------------------------------------------ acceptance & close

export async function acceptSubscription(
  userId: string,
  input: { onboardingId: string; signerName: string; capacity: string },
) {
  const actor = await assertAdmitter(userId, input.onboardingId);
  const row = await onboardingRow(input.onboardingId);
  if (row.funding_status !== "funded") fail("The subscription can only be accepted once funds are reconciled.");
  const problem = stageTransitionError(row.stage, "accepted");
  if (problem) fail(problem);

  await touch(row.id, {
    stage: "accepted",
    accepted_by: actor.userId,
    accepted_at: nowIso(),
    acceptance_capacity: `${input.signerName} · ${input.capacity}`,
    // Funds arrived before approval: admitting is the fund's approval, recorded once with the same actor.
    ...(row.approved_to_fund_at ? {} : { approved_to_fund_by: actor.userId, approved_to_fund_at: nowIso() }),
  });
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "subscription_accepted",
    toStatus: "accepted",
    detail: {
      signerName: input.signerName,
      capacity: input.capacity,
      documentTemplateVersion: row.document_template_version,
    },
    actorUserId: actor.userId,
    actorRole: actor.role,
  });
  await syncInvitation(row);
  const { onInvestmentAccepted } = await import("@/lib/drive.server");
  await onInvestmentAccepted(row.id, actor.userId);
  return { accepted: true };
}

/**
 * Closing links the existing accounting records. It never creates an
 * independent onboarding capital balance.
 */
/** Below-minimum investments close only once an approved (active) side letter is on file for them. */
async function minimumSideLetterMissing(row: any, offering: any): Promise<boolean> {
  const { sideLetterRequired } = await import("@/lib/investor-onboarding-model");
  const amount = Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
  if (!sideLetterRequired(amount, offering?.minInvestmentCents ?? null)) return false;
  const { data } = await db().from("side_letters").select("id").eq("onboarding_id", row.id).eq("status", "active").limit(1);
  return !(data ?? []).length;
}

export async function closeInvestment(userId: string, input: { onboardingId: string; closingDate?: string }) {
  const actor = await assertAdmitter(userId, input.onboardingId);
  const row = await onboardingRow(input.onboardingId);
  if (row.removed_at) fail("This investment was removed and cannot be admitted.");
  if (row.stage === "closed") return { closed: true, positionId: row.position_id };
  const facts = await gatherFacts(row);
  const exceptions = await openExceptions(row.id);
  const minimumMissing = await minimumSideLetterMissing(row, facts.offering);
  if (!row.accepted_at) {
    const amount = Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
    const confirmation = canConfirmAdmission({
      stage: row.stage, requirements: facts.requirements, approvedToFundAt: row.approved_to_fund_at,
      openBlockingExceptions: exceptions.filter((e) => e.severity === "blocking").length,
      fundingStatus: row.funding_status, fundingReconciled: isReconciledFunding(row.funding_status),
      acceptedAt: row.accepted_at, acceptedAmountCents: amount, minimumSideLetterMissing: minimumMissing,
    });
    if (!confirmation.allowed) fail(confirmation.reasons[0] ?? "The investment is not ready for admission.");
    const at = nowIso();
    const acceptance = {
      stage: "accepted", accepted_at: at, accepted_by: actor.userId, accepted_amount_cents: amount,
      acceptance_capacity: actor.role === "fund_manager" ? "Fund manager admission confirmation" : "Harmonious admission confirmation",
      ...(row.approved_to_fund_at ? {} : { approved_to_fund_at: at, approved_to_fund_by: actor.userId }),
    };
    await touch(row.id, acceptance);
    await recordEvent({
      onboardingId: row.id, offeringId: row.offering_id, event: "subscription_accepted",
      fromStatus: row.stage, toStatus: "accepted", actorUserId: actor.userId, actorRole: actor.role,
      detail: { via: "admission_confirmation", acceptedAmountCents: amount, approvedToFund: !row.approved_to_fund_at },
    });
    Object.assign(row, acceptance);
    const { onInvestmentAccepted } = await import("@/lib/drive.server");
    await onInvestmentAccepted(row.id, actor.userId);
  }
  const gate = canCloseInvestment({
    stage: row.stage,
    requirements: facts.requirements,
    approvedToFundAt: row.approved_to_fund_at,
    countersignTiming: facts.countersignTiming,
    openBlockingExceptions: exceptions.filter((e) => e.severity === "blocking").length,
    fundingStatus: row.funding_status,
    fundingReconciled: isReconciledFunding(row.funding_status),
    acceptedAt: row.accepted_at,
    acceptedAmountCents: row.accepted_amount_cents,
    minimumSideLetterMissing: minimumMissing,
  });
  if (!gate.allowed) fail(gate.reasons[0] ?? "The investment is not ready for admission.");

  const closingDate = input.closingDate ?? nowIso().slice(0, 10);
  const amount = Number(row.accepted_amount_cents);

  let positionId = row.position_id as string | null;
  if (!positionId) {
    const { data: existing } = await db()
      .from("investor_positions")
      .select("id")
      .eq("offering_id", row.offering_id)
      .eq("investment_profile_id", row.investment_profile_id)
      .maybeSingle();
    if (existing?.id) positionId = existing.id as string;
  }
  if (!positionId) {
    const { data: position, error } = await db()
      .from("investor_positions")
      .insert({
        offering_id: row.offering_id,
        investor_user_id: row.investor_user_id,
        investment_profile_id: row.investment_profile_id,
        person_id: row.person_id,
        application_id: row.application_id,
        display_name: facts.profile?.display_label ?? "Investor",
        capacity: facts.isEntity ? "entity" : "individual",
        status: "active",
        admitted_on: closingDate,
        created_by: actor.userId,
      })
      .select("id")
      .single();
    if (error) fail(error.message);
    positionId = position.id as string;
  }

  // The commitment ledger is the canonical record of what was committed and
  // contributed. Record both before the onboarding is marked closed, and stop
  // if the ledger refuses them, so a close can never leave the investor with
  // no recorded commitment. Re-running is safe: dedupe keys and existing
  // entries on the position prevent a second commitment or contribution.
  const { data: ledger, error: ledgerError } = await db()
    .from("commitment_events")
    .select("event_type, dedupe_key")
    .eq("position_id", positionId);
  if (ledgerError) fail(ledgerError.message);
  const existingEvents = (ledger ?? []) as Array<{ event_type: string; dedupe_key: string | null }>;
  const entries = closingLedgerEntries({
    onboardingId: String(row.id),
    positionId,
    offeringId: String(row.offering_id),
    commitmentCents: amount,
    fundedCents: Number(row.funded_amount_cents ?? 0),
    closingDate,
    recordedBy: actor.userId,
    existing: existingEvents,
  });
  if (entries.length) {
    const { error: insertError } = await db().from("commitment_events").insert(entries);
    if (insertError) fail(`The investment could not be closed: its commitment was not recorded (${insertError.message}).`);
  }

  await touch(row.id, {
    stage: "closed",
    position_id: positionId,
    closed_amount_cents: amount,
    closed_by: actor.userId,
    closed_at: nowIso(),
  });
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "investment_closed",
    toStatus: "closed",
    subjectTable: "investor_positions",
    subjectId: positionId,
    detail: { closedAmountCents: amount, closingDate },
    actorUserId: actor.userId,
    actorRole: actor.role,
  });
  await syncInvitation(row);
  return { closed: true, positionId };
}

// ------------------------------------------------------- manager view

export async function managerOnboardingBoard(userId: string, offeringId?: string | null) {
  const actor = await onboardingActor(userId);
  const allowed = actor.isStaff
    ? offeringId
      ? [offeringId]
      : null
    : actor.managedOfferingIds.filter((id) => !offeringId || id === offeringId);
  if (!actor.isStaff && (!allowed || allowed.length === 0)) forbid("you do not manage that fund.");

  let query = db().from("investor_onboardings").select("*").order("last_activity_at", { ascending: false });
  if (allowed) query = query.in("offering_id", allowed);
  const { data } = await query;
  const { visibleInNormalInvestorView } = await import("@/lib/test-investor");
  const rows = ((data ?? []) as any[]).filter((r) => visibleInNormalInvestorView(r.is_test_investor, actor.isStaff));

  const investorIds = [...new Set(rows.map((r) => r.investor_user_id).filter(Boolean))];
  const personIds = [...new Set(rows.filter((r) => !r.investor_user_id && r.person_id).map((r) => r.person_id))];
  const { data: prepared } = personIds.length
    ? await db().from("persons").select("id, legal_first_name, legal_last_name, email").in("id", personIds)
    : { data: [] as any[] };
  // Invited investors may have no name yet: show their invited email instead of a generic label.
  const byPerson = new Map(((prepared ?? []) as any[]).map((p) => [p.id, `${p.legal_first_name ?? ""} ${p.legal_last_name ?? ""}`.trim() || p.email || null]));
  const { data: people } = investorIds.length
    ? await db().from("profiles").select("user_id, legal_name, email").in("user_id", investorIds)
    : { data: [] as any[] };
  const byUser = new Map(((people ?? []) as any[]).map((p) => [p.user_id, p]));

  const items = [] as any[];
  // One shared read for every row instead of a full set of reads per investor.
  const boardInputs = rows.length ? await loadReadinessInputs(rows) : undefined;
  for (const row of rows) {
    const facts = await gatherFacts(row, boardInputs);
    items.push(
      managerSafeView({
        id: row.id,
        offeringId: row.offering_id,
        investorName: byUser.get(row.investor_user_id)?.legal_name ?? byPerson.get(row.person_id) ?? "Investor",
        profileLabel: facts.profile?.display_label ?? null,
        profileType: facts.profile?.profile_type ?? null,
        requestedAmountCents: investmentAmountCents(row),
        acceptedAmountCents: row.accepted_amount_cents,
        stage: row.stage,
        status: managerInvestorStatus({
          stage: row.stage,
          fundingStatus: row.funding_status,
          approvedToFund: Boolean(row.approved_to_fund_at),
          investorReportsSent: Boolean(row.investor_reports_sent_at),
          acceptedAt: row.accepted_at,
          paperworkComplete: outstandingRequirements(facts.requirements).length === 0,
        }),
        fundingStatus: row.funding_status,
        fundingLabel: managerFundingLabel({
          approvedToFund: Boolean(row.approved_to_fund_at),
          instructionsReleased: true,
          fundingStatus: row.funding_status,
          investorReportsSent: Boolean(row.investor_reports_sent_at),
        }),
        taxLabel: managerTaxLabel(facts.requirements.find((r: RequirementResult) => r.key === "tax_documentation")?.state ?? "missing"),
        complianceLabel: managerComplianceLabel(facts.requirements.find((r: RequirementResult) => r.key === "bad_actor")?.state ?? "not_applicable"),
        acceptedAt: row.accepted_at,
        closedAt: row.closed_at,
        // High-level only: no provider data, no identifiers, no tax records.
        progress: facts.requirements.map((r: RequirementResult) => ({
          key: r.key,
          label: r.label,
          state: r.state,
        })),
      }),
    );
  }
  // Invitations nobody has opened yet - shown as "Invited", never as progress.
  let invQuery = db()
    .from("fund_invitations")
    .select("id, offering_id, email, invited_name, intended_amount_cents, status, onboarding_status, created_at")
    .eq("invite_role", "investor")
    .eq("onboarding_status", "invited")
    .order("created_at", { ascending: false });
  if (allowed) invQuery = invQuery.in("offering_id", allowed);
  const { data: invites } = await invQuery;
  // An invitation that already has an investment (active or removed) or was accepted is no longer "not started":
  // the investment row shows it, and removed investors must not reappear with a resend button.
  const linkedInvites = new Set(rows.map((r) => r.invitation_id).filter(Boolean).map(String));
  const invited = ((invites ?? []) as any[])
    .filter((i) => !["revoked", "cancelled", "expired", "accepted"].includes(String(i.status)) && !linkedInvites.has(String(i.id)))
    .map((i) => ({
      id: `invite:${i.id}`,
      offeringId: i.offering_id,
      email: i.email ?? null,
      investorName: i.invited_name ?? i.email,
      profileLabel: null,
      requestedAmountCents: i.intended_amount_cents,
      acceptedAmountCents: null,
      stage: null,
      status: "Invited" as const,
      progress: [],
    }));
  return { items: [...invited, ...items] };
}

// ------------------------------------------------------- invitations

export async function inviteInvestor(
  userId: string,
  input: {
    offeringId: string;
    email: string;
    name?: string | null;
    intendedAmountCents?: number | null;
    source?: string | null;
    expiresInDays?: number;
  },
) {
  const actor = await investorDeskActor(userId, input.offeringId);
  const { offering: invitedOffering } = await launchedOffering(input.offeringId);
  if (input.intendedAmountCents != null && input.intendedAmountCents <= 0) fail("Enter the investment amount.");

  const token = crypto.randomUUID().replace(/-/g, "");
  const expires = new Date(Date.now() + (input.expiresInDays ?? 30) * 86_400_000).toISOString();
  const { data, error } = await db()
    .from("fund_invitations")
    .insert({
      offering_id: input.offeringId,
      email: input.email.trim().toLowerCase(),
      invited_name: input.name ?? null,
      invited_by: actor.userId,
      token,
      expires_at: expires,
      status: "pending",
      onboarding_status: "invited",
      intended_amount_cents: input.intendedAmountCents ?? null,
      invitation_source: input.source ?? (actor.isStaff ? "harmonious" : "manager"),
      invite_role: "investor",
      role: "investor",
    })
    .select("*")
    .single();
  if (error) fail(error.message);

  await recordEvent({
    onboardingId: null,
    offeringId: input.offeringId,
    event: "investor_invited",
    subjectTable: "fund_invitations",
    subjectId: data.id,
    detail: { email: data.email, intendedAmountCents: input.intendedAmountCents ?? null },
    actorUserId: actor.userId,
    actorRole: actor.isStaff ? "harmonious" : "manager",
  });
  // Every invited investor is listed on the fund roster right away ("Invited / not started"),
  // the same as Add one investor. A listing problem never undoes the saved invitation.
  let onboardingId: string | null = null;
  try {
    const { ensureInvitedInvestment } = await import("@/lib/investor-record.server");
    onboardingId = (await ensureInvitedInvestment({
      actor, offeringId: input.offeringId, email: data.email, name: input.name ?? null,
      amountCents: input.intendedAmountCents ?? null, invitationId: data.id,
    })).onboardingId;
  } catch (e) {
    console.error("[onboard] invited investor not listed", (e as Error).message);
  }
  return {
    invitationId: data.id as string,
    onboardingId,
    token: data.token as string,
    // Derived from the offering's configuration - never chosen at invite time.
    exemption: ((invitedOffering as any).reg_type ?? null) as string | null,
    link: `/onboard/${data.token}`,
    emailSent: await sendOnboardInvitationEmail(data, invitedOffering, actor.userId, onboardingId ? { onboardingId, fundNameAsSender: actor.viaTeam } : undefined, { fundNameAsSender: actor.viaTeam }),
  };
}

/**
 * The one onboarding email. Only the opaque invitation reference travels in
 * the link - never KYC, profile, bank or document identifiers.
 */
export async function sendOnboardInvitationEmail(invitation: any, offering: any, actorUserId: string, log?: { onboardingId: string; fundNameAsSender?: boolean }, opts?: { fundNameAsSender?: boolean; recoveryKey?: string }) {
  try {
    const { onboardInvitationUrl } = await import("@/lib/onboard-portal-model");
    const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
    const { data: manager } = await db()
      .from("profiles")
      .select("legal_name")
      .eq("user_id", actorUserId)
      .maybeSingle();
    const result = await sendTemplateEmail("investment-onboarding", invitation.email, {
      ...(opts?.recoveryKey ? { managed: true, idempotencyKey: opts.recoveryKey } : {}),
      templateData: {
        investorName: invitation.invited_name || "",
        fundName: offering?.name ?? "the fund",
        // A helper's name never appears as the inviting manager; the fund name is used instead.
        managerName: (log?.fundNameAsSender || opts?.fundNameAsSender ? null : (manager as any)?.legal_name) ?? offering?.name ?? "Your fund manager",
        amountCents: invitation.intended_amount_cents ?? null,
        ctaUrl: onboardInvitationUrl(String(invitation.token)),
      },
    });
    const sent = Boolean((result as any)?.sent);
    if (sent) await db().from("fund_invitations").update({ last_sent_at: nowIso() }).eq("id", invitation.id).eq("token", invitation.token);
    if (log) {
      const { logInvestorEmail } = await import("@/lib/investor-emails.server");
      await logInvestorEmail({ onboardingId: log.onboardingId, offeringId: invitation.offering_id, kind: "invitation", subject: `Complete your investment onboarding for ${offering?.name ?? "the fund"}`, recipient: invitation.email, messageId: (result as any)?.messageId ?? null, sentBy: opts?.recoveryKey ? null : actorUserId, outcome: sent ? "sent" : "failed", ...(opts?.recoveryKey ? { source: "expired_invitation_recovery" } : {}) });
    }
    return Boolean((result as any)?.sent);
  } catch (e) {
    console.error("[onboard] invitation email failed", (e as Error).message);
    if (log) {
      const { logInvestorEmail } = await import("@/lib/investor-emails.server");
      await logInvestorEmail({ onboardingId: log.onboardingId, offeringId: invitation.offering_id, kind: "invitation", recipient: invitation.email, sentBy: opts?.recoveryKey ? null : actorUserId, outcome: "failed", note: (e as Error).message.slice(0, 300) });
    }
    return false;
  }
}

/** Manager/staff resend of an investment onboarding invitation. */
export async function resendOnboardInvitation(userId: string, invitationId: string) {
  const actor = await onboardingActor(userId);
  const { data: inv } = await db().from("fund_invitations").select("*").eq("id", invitationId).maybeSingle();
  if (!inv) fail("That invitation was not found.");
  const desk = await investorDeskActor(actor.userId, inv.offering_id);
  const problem = invitationUsableError(inv, nowIso());
  if (problem) fail(problem);
  const { data: offering } = await db().from("offerings").select("id, name").eq("id", inv.offering_id).maybeSingle();
  // A fund team member's own name never appears as the inviting manager.
  const sent = await sendOnboardInvitationEmail(inv, offering, actor.userId, undefined, { fundNameAsSender: desk.viaTeam });
  await recordEvent({
    onboardingId: null,
    offeringId: inv.offering_id,
    event: "investor_invitation_resent",
    subjectTable: "fund_invitations",
    subjectId: inv.id,
    actorUserId: actor.userId,
    actorRole: actor.isStaff ? "harmonious" : "manager",
  });
  return { sent };
}

// ------------------------------------------- onboard.harmonious.co portal

/**
 * Claim (or resume) the investment behind an opaque invitation reference.
 * The reference is never a bearer credential: the caller must be signed in
 * with a VERIFIED email equal to the invitation email, and an invitation
 * already bound to another person can never be taken over.
 */
export async function claimOnboardInvitation(userId: string, reference: string) {
  if (!/^[A-Za-z0-9]{16,64}$/.test(reference)) fail("That invitation was not found.");
  const { data: inv } = await db().from("fund_invitations").select("*").eq("token", reference).maybeSingle();
  const problem = invitationUsableError(inv, nowIso());
  if (problem) fail(problem);
  if (String(inv.invite_role ?? inv.role ?? "investor") !== "investor") fail("That invitation was not found.");
  const { data: me } = await db().auth.admin.getUserById(userId);
  if (!me?.user?.email_confirmed_at) fail("Please verify your email address first.");
  if (!inv.email) fail("That invitation was not found.");
  const wrong = invitationRecipientError(inv.email, me.user.email ?? null);
  if (wrong) fail(wrong);
  try {
    const { claimPreparedRecords } = await import("@/lib/investor-record.server");
    await claimPreparedRecords(userId);
  } catch (e) {
    console.error("[onboard] prepared-record claim skipped", (e as Error).message);
  }
  const { data: bound } = await db()
    .from("investor_onboardings")
    .select("id, investor_user_id, person_id, offering_id, removed_at, persons(user_id, email)")
    .eq("invitation_id", inv.id)
    .limit(5);
  const others = ((bound ?? []) as any[]).filter((b) => b.investor_user_id && b.investor_user_id !== userId);
  if (others.length) fail("This invitation has already been used.");
  const mine = ((bound ?? []) as any[]).find((b) => b.investor_user_id === userId);
  if (mine) {
    // Already connected: close out the invitation so it never looks separated.
    if (inv.status === "pending") await db().from("fund_invitations").update({ status: "accepted", accepted_at: nowIso(), accepted_by: userId }).eq("id", inv.id).eq("status", "pending");
    await db().from("investor_fund_access").upsert({ user_id: userId, offering_id: mine.offering_id, granted_by: inv.invited_by }, { onConflict: "user_id,offering_id" });
    await db().from("user_roles").upsert({ user_id: userId, role: "investor" }, { onConflict: "user_id,role" });
    return { onboardingId: mine.id as string };
  }
  // A manager-added investment tied to this exact invitation: connect it to the
  // invited (email-verified) account directly, never create a second investment.
  const prepared = ((bound ?? []) as any[]).find((b) => !b.investor_user_id && !b.removed_at);
  if (prepared) {
    const { canLinkPreparedInvestment } = await import("@/lib/investor-onboarding-model");
    if (!canLinkPreparedInvestment({ personUserId: prepared.persons?.user_id ?? null, personEmail: prepared.persons?.email ?? null }, { userId, email: me.user.email ?? null })) {
      fail("We need to verify your existing investment record before you continue. Harmonious has been notified. You don't need to create another investment.");
    }
    const { error: linkErr } = await db().from("investor_onboardings").update({ investor_user_id: userId, last_activity_at: nowIso() }).eq("id", prepared.id).is("investor_user_id", null);
    if (linkErr) fail(linkErr.message);
    if (prepared.person_id && !prepared.persons?.user_id) await db().from("persons").update({ user_id: userId }).eq("id", prepared.person_id).is("user_id", null);
    await db().from("investor_fund_access").upsert({ user_id: userId, offering_id: prepared.offering_id, granted_by: inv.invited_by }, { onConflict: "user_id,offering_id" });
    await db().from("user_roles").upsert({ user_id: userId, role: "investor" }, { onConflict: "user_id,role" });
    if (inv.status === "pending") await db().from("fund_invitations").update({ status: "accepted", accepted_at: nowIso(), accepted_by: userId, onboarding_status: "account_created" }).eq("id", inv.id);
    await recordEvent({ onboardingId: prepared.id, offeringId: prepared.offering_id, event: "personal_link_claimed", subjectTable: "fund_invitations", subjectId: inv.id, actorUserId: userId, actorRole: "investor" });
    return { onboardingId: prepared.id as string };
  }
  const started = await startOnboarding(userId, { slugOrId: inv.offering_id, invitationToken: reference });
  if (!started.onboardingId) fail("We need to verify your existing investment record before you continue. Harmonious has been notified. You don't need to create another investment.");
  return { onboardingId: started.onboardingId };
}

function accreditationNeedsVerification(req: OfferingRequirements): boolean {
  if (!req.accreditationRequired) return false;
  const method = String(req.accreditationMethod ?? "").toLowerCase();
  return Boolean(method) && method !== "self_certification";
}

/** Presentation for one investment, derived only from authoritative records. */
/**
 * Who is looking at an investor's own investment page when they are not the investor
 * (a fund countersigner returning from signing, or staff). Returns only where their own
 * view of this investment lives; it grants nothing and reveals nothing else.
 */
export async function onboardingViewerHome(userId: string, onboardingId: string): Promise<{ role: "staff" | "manager"; offeringId: string } | null> {
  const access = await assertOnboardingAccess(userId, onboardingId).catch(() => null);
  if (!access || access.role === "investor" || access.row.investor_user_id === userId) return null;
  return { role: access.role, offeringId: String(access.row.offering_id) };
}

export async function onboardPortalDetail(userId: string, onboardingId: string) {
  const { row } = await assertInvestorOwns(userId, onboardingId);
  const detail: any = await onboardingDetail(userId, onboardingId);
  const { portalSteps, portalViewForJourneyStep, portalCompleteFromJourney } = await import("@/lib/onboard-portal-model");
  const steps = portalSteps(detail.requirements ?? []);
  const accreditation = (detail.requirements ?? []).find((r: any) => r.key === "accreditation");
  return {
    onboardingId,
    fundName: detail.offering?.name ?? "Your investment",
    offeringId: detail.offering?.id ?? row.offering_id,
    amountCents: detail.acceptedAmountCents ?? detail.requestedAmountCents ?? null,
    profileLabel: detail.profileLabel ?? null,
    hasProfile: Boolean(detail.investmentProfileId),
    exemption: detail.exemption ?? null,
    // 506(c) or offering-configured independent verification: self-certification never satisfies it.
    accreditationVerified: accreditationNeedsVerification(await offeringRequirements(row.offering_id)),
    accreditationReason: accreditation?.reason ?? null,
    requirements: (detail.requirements ?? []).map((r: any) => ({ key: r.key, label: r.label, state: r.state, reason: r.reason ?? null })),
    documents: (detail.documents ?? []).map((d: any) => ({
      id: d.id,
      title: d.title,
      requiresSignature: Boolean(d.requiresSignature),
      signed: Boolean(d.signed),
    })),
    questionnaire: detail.questionnaire ?? null,
    questionnaireResponses: detail.questionnaireResponses ?? null,
    // Same fields the portal questionnaire uses, so both links render one form.
    questionnaireLocked: detail.questionnaireLocked ?? {},
    questionnairePreparedByTeam: Boolean(detail.questionnairePreparedByTeam),
    questionnaireSignature: detail.questionnaireSignature ?? null,
    profileType: detail.profileType ?? null,
    offering: { id: detail.offering?.id ?? row.offering_id },
    executed: Boolean(detail.executedSnapshot),
    fundingUnlocked: Boolean(detail.fundingUnlocked),
    fundingStatus: (detail.fundingStatus ?? null) as string | null,
    investorReportsSent: Boolean(detail.investorReportsSent),
    signing: await portalSigningStages(row),
    // The direct link uses the same canonical progress and next action as the investment page and Operations.
    journey: detail.journey ?? [],
    readinessNextAction: detail.readinessNextAction ?? null,
    readinessItems: (detail as any).readinessItems ?? [],
    steps,
    resume: portalViewForJourneyStep(nextJourneyStep(detail.journey ?? []), steps),
    complete: portalCompleteFromJourney(detail.journey ?? []),
  };
}

// ------------------------------------------------ verification (Didit)

/**
 * Manager-added investments have no legacy application, which verification
 * sessions hang off. Create the one record (reusing any existing one) so
 * verification can start. Changes nothing about signatures, money or results.
 */
export async function ensureVerificationApplication(row: { id: string; investor_user_id: string | null; offering_id: string; person_id?: string | null }, authenticatedDb: any): Promise<string | null> {
  if (!row.investor_user_id) return null;
  await linkPersonIfMissing(row);
  const { data, error } = await authenticatedDb.rpc("ensure_exact_investment_application", { p_onboarding_id: row.id });
  if (error || typeof data !== "string") fail("We couldn't safely link this investment's verification. Please contact Harmonious.");
  return data;
}

/**
 * Investments claimed before their person was linked: attach the login's one
 * unmerged person (never guesses between several), logged as a record change.
 */
export async function linkPersonIfMissing(row: { id: string; investor_user_id: string | null; offering_id: string; person_id?: string | null }) {
  if (row.person_id || !row.investor_user_id) return;
  const { data: fresh } = await db().from("investor_onboardings").select("person_id, investment_profile_id").eq("id", row.id).maybeSingle();
  if ((fresh as any)?.person_id) { row.person_id = (fresh as any).person_id; return; }
  const { data: people } = await db().from("persons").select("id").eq("user_id", row.investor_user_id).is("merged_into_person_id", null).limit(2);
  const list = (people ?? []) as any[];
  if (list.length > 1) return;
  // No record at all (account set up from a fund link): create the login's own one.
  let personId: string | null = list.length === 1 ? String(list[0].id) : null;
  if (!personId) {
    try { personId = await ensureInvestorLoginPerson(row.investor_user_id); } catch (e) { console.error("[person-link]", (e as Error).message); }
  }
  if (!personId) return;
  const { error } = await db().from("investor_onboardings").update({ person_id: personId, updated_at: nowIso() }).eq("id", row.id).is("person_id", null);
  if (error) return;
  row.person_id = personId;
  await db().from("investor_record_changes").insert({
    offering_id: row.offering_id, onboarding_id: row.id, subject_table: "investor_onboardings", subject_id: row.id,
    field: "person_id", old_value: null, new_value: personId, source: "verification_person_link", actor_user_id: row.investor_user_id, manager_visible: true,
  } as any).then(() => null, () => null);
  // The investor's own investing profile follows the same person.
  const profileId = (fresh as any)?.investment_profile_id as string | null | undefined;
  if (profileId) {
    await db().from("investment_profiles").update({ person_id: personId }).eq("id", profileId).eq("owner_user_id", row.investor_user_id).is("person_id", null).then(() => null, () => null);
  }
}

/**
 * A self-registered investor (fund link, never listed) has a login but no Person. Create the
 * login's one Person so the investment, identity check and screening have a record to attach to.
 * Never creates when a prepared Person with this email could be theirs (the prepared-record
 * claim or a Harmonious review owns that) and never merges. Approves nothing.
 */
export async function ensureInvestorLoginPerson(userId: string): Promise<string | null> {
  const own = async () => {
    const { data } = await db().from("persons").select("id, merged_into_person_id").eq("user_id", userId).limit(1);
    return (((data ?? []) as any[])[0] ?? null) as null | { id: string; merged_into_person_id: string | null };
  };
  const usable = (p: { id: string; merged_into_person_id: string | null } | null) => (p && !p.merged_into_person_id ? String(p.id) : null);
  const existing = await own();
  if (existing) return usable(existing);
  const { loginPersonPlan, normEmail } = await import("@/lib/person-resolution");
  const { resolvePersonServer, withPersonCreationLock } = await import("@/lib/person-resolution.server");
  const { data: me } = await db().auth.admin.getUserById(userId);
  const email = normEmail(me?.user?.email) || null;
  const signals = { email, emailVerified: Boolean(me?.user?.email_confirmed_at) };
  const plan = async () => loginPersonPlan({ hasOwnPerson: false, email, resolution: email ? await resolvePersonServer(signals, { unclaimedOnly: true }) : null });
  if ((await plan()) !== "create") return null;
  const personId = await withPersonCreationLock(signals, async () => {
    const again = await own();
    if (again) return usable(again);
    if ((await plan()) !== "create") return null;
    const { data, error } = await db().from("persons")
      .insert({ user_id: userId, email, onboarding_state: "account_created", entry_source: "investor" })
      .select("id").single();
    if (error || !data) return usable(await own()); // a concurrent request created it
    await db().from("person_onboarding_events").insert({
      person_id: data.id, from_state: null, to_state: "account_created", actor_kind: "system", actor_user_id: userId,
      reason: "Record created when the investor started their own investment",
    }).then(() => null, () => null);
    return String(data.id);
  });
  // The login's own identity check belongs to this person, so its result can be applied.
  if (personId) await db().from("account_identity_checks").update({ person_id: personId }).eq("user_id", userId).is("person_id", null).then(() => null, () => null);
  return personId;
}

/**
 * Start (or resume) the existing Didit verification session for the
 * application behind this investment. Same session, webhook and
 * reconciliation paths - no second verification system.
 */
/** True when the person's KYC and AML are both currently clear (same rule the readiness engine uses). */
async function personCleared(personId: string | null) {
  if (!personId) return false;
  const { reuseState } = await import("@/lib/investor-onboarding-model");
  const { data: p } = await db().from("persons").select("kyc_status, reverification_due_at, aml_status").eq("id", personId).maybeSingle();
  if (!p) return false;
  const now = nowIso();
  return reuseState((p as any).kyc_status, (p as any).reverification_due_at, now) === "valid" && reuseState((p as any).aml_status, null, now) === "valid";
}

/**
 * Reuses an identity check the investor already cleared (account check or an earlier investment).
 * The provider's decision is re-read before anything is applied — a stored "approved" alone never clears a step.
 */
export async function reusePriorVerification(row: any, actorUserId: string | null) {
  if (!row.person_id) return false;
  if (await personCleared(row.person_id)) return true;
  if (!row.investor_user_id) return false;
  let sessionId: string | null = null;
  const { data: acct } = await db().from("account_identity_checks").select("session_id").eq("user_id", row.investor_user_id).eq("status", "approved").not("session_id", "is", null).order("updated_at", { ascending: false }).limit(1);
  sessionId = ((acct ?? []) as any[])[0]?.session_id ?? null;
  if (!sessionId) {
    const { data: kv } = await db().from("kyc_verifications").select("session_id").eq("person_id", row.person_id).eq("status", "approved").not("session_id", "is", null).order("created_at", { ascending: false }).limit(1);
    sessionId = ((kv ?? []) as any[])[0]?.session_id ?? null;
  }
  if (!sessionId) return false;
  if (!row.questionnaire_didit_session_id) await touch(row.id, { questionnaire_didit_session_id: sessionId });
  const { autoApplyDiditForOnboarding } = await import("@/lib/didit-auto-apply.server");
  try { await autoApplyDiditForOnboarding(row.id, actorUserId); } catch (e) { console.error("[verify-reuse]", (e as Error).message); return false; }
  return personCleared(row.person_id);
}

export async function startInvestmentVerification(userId: string, onboardingId: string, origin: string, returnPath?: string | null, authenticatedDb?: any) {
  const { row } = await assertInvestorOwns(userId, onboardingId);
  // Link the investor's own record first: without it an already approved identity check
  // has nowhere to be applied and the step would wait forever.
  if (!row.person_id && row.investor_user_id === userId) {
    try { await linkPersonIfMissing(row); } catch (e) { console.error("[verify-person-link]", (e as Error).message); }
  }
  // A reused or login-level identity check skips session creation, which is where the
  // investment's own record used to get linked. Link it here so later steps
  // (accreditation, uploads, signing) have somewhere to save. Nothing is approved.
  const linkIfMissing = async () => {
    if (row.application_id || !authenticatedDb || row.investor_user_id !== userId) return;
    try { await ensureVerificationApplication(row, authenticatedDb); } catch (e) { console.error("[verify-link]", (e as Error).message); }
  };
  if (await reusePriorVerification(row, userId)) {
    await linkIfMissing();
    if (["profile_selected", "verification"].includes(String(row.stage))) await touch(row.id, { stage: "verification" });
    await recordEvent({ onboardingId: row.id, offeringId: row.offering_id, event: "verification_reused", actorUserId: userId, actorRole: "investor" } as any);
    return { url: null as string | null, completed: true };
  }
  // One identity check per person: follow the login check instead of opening a second session.
  {
    const { resolvePersonIdentity, supersedeUnstartedInvestmentCheck } = await import("@/lib/person-identity.server");
    const { check, action } = await resolvePersonIdentity(row.investor_user_id ?? null, row.person_id ?? null);
    if (check) {
      await linkIfMissing();
      if (check.session_id && row.application_id) await supersedeUnstartedInvestmentCheck(row.application_id, check.session_id);
      if (check.session_id && !row.questionnaire_didit_session_id) await touch(row.id, { questionnaire_didit_session_id: check.session_id });
      if (String(row.stage) === "profile_selected") await touch(row.id, { stage: "verification" });
      if (action.kind === "resume") return { url: action.url };
      if (action.kind === "wait" || action.kind === "reuse") return { url: null as string | null, completed: false, inReview: true };
      if (action.kind === "blocked") fail("Harmonious is following up on your identity check. We'll email you with next steps.");
      if (action.kind === "start" && row.investor_user_id === userId) {
        const { startAccountCheck } = await import("@/lib/account-kyc.server");
        const r = await startAccountCheck(userId, origin);
        if (r.url) {
          await recordEvent({ onboardingId: row.id, offeringId: row.offering_id, event: "verification_started", actorUserId: userId, actorRole: "investor" } as any);
          return { url: r.url };
        }
      }
    }
  }
  let applicationId = row.application_id as string | null;
  if (!applicationId) {
    if (!authenticatedDb) fail("We couldn't safely link this investment's verification. Please contact Harmonious.");
    applicationId = await ensureVerificationApplication(row, authenticatedDb);
  }
  if (!applicationId) {
    const { notifyInvestorBlocked } = await import("@/lib/investor-blocked-notify.server");
    await notifyInvestorBlocked({ onboardingId: row.id, offeringId: row.offering_id, investorUserId: row.investor_user_id ?? null, step: "Verification" });
    fail("We couldn't start verification. Harmonious has been notified and will follow up. Please try again shortly.");
  }
  const { startVerificationSession } = await import("@/lib/kyc-verification.server");
  const result = await startVerificationSession({ applicationId, userId: row.investor_user_id, origin, ...(returnPath ? { returnPath } : {}) });
  if (String(row.stage) === "profile_selected") await touch(row.id, { stage: "verification" });
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "verification_started",
    actorUserId: userId,
    actorRole: "investor",
  });
  return { url: result.url as string };
}


// ------------------------------------ dual signature + secure wire reveal

/** Provider-derived signing stage per document for one investment. */
async function portalSigningStages(row: any) {
  const { signingStage } = await import("@/lib/fund-onboarding-model");
  if (!row.application_id) return [] as { documentId: string; mode: string; stage: string }[];
  const { data: docs } = await db()
    .from("offering_documents")
    .select("id, signing_mode, requires_signature")
    .eq("offering_id", row.offering_id);
  const { data: sigs } = await db()
    .from("document_signatures")
    .select("id, offering_document_id, provider_status")
    .eq("application_id", row.application_id);
  const { data: signers } = await db()
    .from("document_signature_signers")
    .select("signature_id, role_key, signing_order, status")
    .eq("application_id", row.application_id);
  return ((docs ?? []) as any[])
    .filter((d) => d.requires_signature)
    .map((d) => {
      const sig = ((sigs ?? []) as any[]).find((s) => s.offering_document_id === d.id);
      const mine = ((signers ?? []) as any[]).filter((s) => sig && s.signature_id === sig.id);
      return {
        documentId: d.id as string,
        mode: (d.signing_mode ?? "investor_only") as string,
        stage: signingStage({
          mode: (d.signing_mode ?? "investor_only") as any,
          providerStatus: sig?.provider_status ?? null,
          signers: mine.map((s) => ({
            role: s.role_key === "fund_manager" ? "fund_manager" : "investor",
            order: Number(s.signing_order ?? 1),
            status: String(s.status ?? ""),
          })),
        }),
      };
    });
}

/**
 * Reveal the released wire instructions for one investment. Requires a fresh
 * sign-in (checked from the verified token, never the URL), is tied to the
 * caller, the investment and the current released instruction version, and
 * is audited every time.
 */
export async function revealWireInstructions(userId: string, onboardingId: string, claims: unknown) {
  const { isFreshAuth } = await import("@/lib/fund-onboarding-model");
  const { row } = await assertInvestorOwns(userId, onboardingId);
  if (!isFreshAuth(claims, Math.floor(Date.now() / 1000))) {
    return { status: "reauth_required" as const, instructions: null, reasons: [] as string[] };
  }
  const result = await fundingInstructions(userId, onboardingId);
  if (!result.unlocked || !result.instructions) {
    return { status: "not_ready" as const, instructions: null, reasons: result.reasons };
  }
  const { data: setup } = await db().from("fund_setups").select("id").eq("offering_id", row.offering_id).maybeSingle();
  const { data: banking } = setup?.id
    ? await db().from("fund_banking_setups").select("id, updated_at").eq("setup_id", setup.id).maybeSingle()
    : { data: null };
  const version = String((banking as any)?.updated_at ?? "");
  await recordEvent({
    onboardingId: row.id,
    offeringId: row.offering_id,
    event: "wire_instructions_revealed",
    actorUserId: userId,
    actorRole: "investor",
    detail: { instruction_version: version, banking_setup_id: (banking as any)?.id ?? null },
  } as any);
  const { data: profile } = row.investment_profile_id
    ? await db().from("investment_profiles").select("display_label").eq("id", row.investment_profile_id).maybeSingle()
    : { data: null };
  return {
    status: "revealed" as const,
    reasons: [] as string[],
    instructionVersion: version,
    investingAs: ((profile as any)?.display_label ?? null) as string | null,
    instructions: result.instructions,
  };
}

// ------------------------------------------------ investment readiness

/** Read-only: compute the canonical readiness projection. Never writes anything. */
async function confirmedPrior(onboardingId: string) {
  const { confirmedPriorSubscription } = await import("@/lib/prior-subscription.server");
  const p = await confirmedPriorSubscription(onboardingId);
  return p ? { fundedCents: p.funded_cents, signedOn: p.signed_on } : null;
}

function onboardingChecklistFrom(items: any[]) {
  try { return onboardingChecklist(items); } catch { return null; }
}

/** Saves the dashboard summary for one onboarding (derived cache; failures never block the caller). */
export async function saveReadinessSummary(row: any, result: any) {
  await db().from("onboarding_readiness_summaries").upsert({
    onboarding_id: row.id, offering_id: row.offering_id, close_ready: !!result.closeReady, terminal: result.terminal ?? null,
    blocked: result.items.some((i: any) => i.status === "blocked"), next_owner: result.nextAction?.owner ?? null, computed_at: nowIso(),
    checklist: onboardingChecklistFrom(result.items),
  }).then(() => null, () => null);
}

export async function computeReadinessFor(row: any, closeAmountCents?: number | null, inputs?: ReadinessInputs) {
  const { computeReadiness } = await import("@/lib/investment-readiness");
  const I = inputs ?? (await loadReadinessInputs([row]));
  const facts = await gatherFacts(row, I);
  const exceptions = I.exceptions.get(String(row.id)) ?? [];
  const prior = I.priors.get(String(row.id));
  const confirmed = prior?.decision?.decision === "confirmed" ? prior : null;
  const result = computeReadiness({
    requirements: facts.requirements,
    stage: String(row.stage ?? ""),
    fundingStatus: row.funding_status ?? null,
    approvedToFundAt: row.approved_to_fund_at ?? null,
    acceptedAt: row.accepted_at ?? null,
    acceptedAmountCents: row.accepted_amount_cents ?? null,
    closedAt: row.closed_at ?? null,
    exceptions: exceptions.map((e) => ({ severity: String(e.severity), owner: e.owner ?? null, type: e.exception_type ?? null, detail: e.detail ?? null })),
    requestedCloseDate: row.requested_close_date ?? null,
    closeAmountCents: closeAmountCents ?? null,
    priorSubscription: confirmed ? { fundedCents: confirmed.funded_cents, signedOn: confirmed.signed_on } : null,
    outsideSubscription: (() => { const o = I.outside?.get(String(row.id)); return o?.complete && o.signedOn ? { signedOn: o.signedOn } : null; })(),
  });
  return { result, facts };
}

/** Read-only batch: one load for all rows, then the same per-row compute as computeReadinessFor. */
export async function readinessForMany(rows: any[]) {
  if (!rows.length) return [] as Awaited<ReturnType<typeof computeReadinessFor>>[];
  const I = await loadReadinessInputs(rows);
  const out: Awaited<ReturnType<typeof computeReadinessFor>>[] = [];
  for (const row of rows) out.push(await computeReadinessFor(row, null, I));
  return out;
}

/**
 * reconcileInvestmentReadiness - the one canonical, idempotent reconciliation.
 * Called after a canonical record changes (mutation completion, provider webhook,
 * or an explicitly authorized staff reconciliation) - never by rendering a page.
 * Writes readiness history/work items and advances completed Verification to signing.
 */
export async function reconcileInvestmentReadiness(onboardingId: string, ctx: { actorUserId: string | null; trigger: string }) {
  const { readinessTransitions, readinessTaskPlan, READINESS_RULE_VERSION } = await import("@/lib/investment-readiness");
  let row = await onboardingRow(onboardingId);
  let { result, facts } = await computeReadinessFor(row);
  const blocking = (await openExceptions(row.id)).filter(e => e.severity === "blocking").length;
  // Canonical mutation/webhook completion, never a page read or separate team task.
  const { shouldAutoPrepareSubscription } = await import("./subscription-auto-prepare");
  if (shouldAutoPrepareSubscription({ stage: row.stage, removed: Boolean(row.removed_at), prepared: Boolean(row.document_template_version || row.executed_snapshot), hasInvestor: Boolean(row.investor_user_id), blockingExceptions: blocking, requirements: facts.requirements })) {
    const prepared = await autoPrepareSubscriptionDocuments(row.investor_user_id, row.id);
    if (prepared) {
      row = await onboardingRow(onboardingId);
      ({ result, facts } = await computeReadinessFor(row));
    }
  }
  await advanceSubscriptionToReview(row, facts.requirements, blocking, ctx);
  if (await autoSubmitSignedSubscription(row, facts, blocking, ctx)) ({ result, facts } = await computeReadinessFor(row));
  const { shouldAdvanceVerifiedInvestor } = await import("./verification-auto-advance");
  if (shouldAdvanceVerifiedInvestor(row.stage, facts.requirements, Boolean(row.removed_at))) {
    const { data: advanced, error } = await db().from("investor_onboardings")
      .update({ stage: "signature", updated_at: nowIso() }).eq("id", row.id).eq("stage", "verification").is("removed_at", null).select("id").maybeSingle();
    if (error) throw new Error("Verified investment could not advance to signing.");
    if (advanced) {
      row.stage = "signature";
      await recordEvent({ onboardingId: row.id, offeringId: row.offering_id, event: "verification_auto_advanced", fromStatus: "verification", toStatus: "signature", actorUserId: ctx.actorUserId, actorRole: "system", detail: { trigger: ctx.trigger } });
    }
  }
  // Catch-up: money recorded before the commitment existed now counts against it (recorded money only).
  const caughtUp = fundingCatchUp(row);
  if (caughtUp) {
    const before = row.funding_status ?? null;
    let q = db().from("investor_onboardings")
      .update({ funding_status: caughtUp, ...manualReceiptStageUpdate(row.stage, caughtUp), updated_at: nowIso() })
      .eq("id", row.id).eq("funded_amount_cents", Number(row.funded_amount_cents)).is("removed_at", null);
    q = before === null ? q.is("funding_status", null) : q.eq("funding_status", before);
    const { data: moved, error } = await q.select("id").maybeSingle();
    if (error) throw new Error("Recorded funds could not be counted toward this investment.");
    if (moved) {
      await recordEvent({ onboardingId: row.id, offeringId: row.offering_id, event: "funding_status_caught_up", fromStatus: before, toStatus: caughtUp, actorUserId: ctx.actorUserId, actorRole: "system", detail: { automatic: true, trigger: ctx.trigger, receivedCents: Number(row.funded_amount_cents), expectedCents: investmentAmountCents(row) } });
      row = await onboardingRow(onboardingId);
      ({ result, facts } = await computeReadinessFor(row));
    }
  }
  // Catch-up: countersigned and funded in either order still admits (same gates; idempotent).
  if (row.funding_status === "funded" && row.stage !== "closed" && !row.removed_at) {
    const { acceptAfterCountersign } = await import("@/lib/fund-countersign-complete.server");
    const admitted = await acceptAfterCountersign(db(), row.id).catch((e: unknown) => { console.error("[countersign] catch-up admit failed", e); return { accepted: false }; });
    if (admitted.accepted) { row = await onboardingRow(onboardingId); ({ result, facts } = await computeReadinessFor(row)); }
  }
  await saveReadinessSummary(row, result);
  const [{ data: evs }, { data: tasks }] = await Promise.all([
    db().from("investment_readiness_events").select("requirement_key,new_status,created_at").eq("onboarding_id", row.id).order("created_at", { ascending: true }),
    db().from("investment_readiness_tasks").select("id,requirement_key").eq("onboarding_id", row.id).eq("status", "open"),
  ]);
  const prev: Record<string, string> = {};
  for (const e of (evs ?? []) as any[]) prev[e.requirement_key] = e.new_status;
  const initial = !(evs ?? []).length;
  const transitions = readinessTransitions(prev, result);
  const at = nowIso();
  if (transitions.length) {
    await db().from("investment_readiness_events").insert(transitions.map((t) => ({
      onboarding_id: row.id,
      offering_id: row.offering_id,
      investment_profile_id: row.investment_profile_id ?? null,
      requirement_key: t.key,
      stage: t.stage,
      previous_status: t.from,
      new_status: t.to,
      source_system: t.source,
      reason: initial ? `Initialization (${ctx.trigger})` : `Canonical record changed (${ctx.trigger})`,
      changed_by: ctx.actorUserId,
      automatic: true,
      rule_version: READINESS_RULE_VERSION,
      created_at: at,
    })));
  }
  const open = new Map(((tasks ?? []) as any[]).map((t) => [t.requirement_key, t.id]));
  const plan = readinessTaskPlan(new Set(open.keys()), result);
  if (plan.create.length) {
    // Partial unique index makes a concurrent/duplicate reconciliation a no-op.
    // The partial unique index (one open item per requirement) turns a concurrent or
    // duplicate reconciliation into a no-op; insert one by one so duplicates are ignored.
    for (const c of plan.create) {
      await db().from("investment_readiness_tasks").insert({ onboarding_id: row.id, offering_id: row.offering_id, requirement_key: c.key, title: c.title, owner: c.owner, rule_version: READINESS_RULE_VERSION, became_actionable_at: at });
    }
  }
  for (const k of plan.resolve) {
    await db().from("investment_readiness_tasks").update({ status: "resolved", resolved_at: at }).eq("id", open.get(k));
  }
  try {
    const { captureProgress } = await import("@/lib/investor-progress-email.server");
    await captureProgress(row, journeyFromReadiness(result, facts.requirements, {
      stage: row.stage, approvedToFund: Boolean(row.approved_to_fund_at),
      fundingStatus: row.funding_status, investorReportsSent: Boolean(row.investor_reports_sent_at),
    }), initial);
  } catch (e) { console.error("[investor-progress] capture failed", e); }
  return { result, transitions: transitions.length, created: plan.create.length, resolved: plan.resolve.length };
}

/** Best-effort reconciliation after a successful mutation; never fails the mutation. */
export async function reconcileAfter(onboardingIds: (string | null | undefined)[], ctx: { actorUserId: string | null; trigger: string }) {
  for (const id of [...new Set(onboardingIds.filter(Boolean) as string[])]) {
    try { await reconcileInvestmentReadiness(id, ctx); } catch (e) { console.error("[readiness] reconcile failed", ctx.trigger, e instanceof Error ? e.message : e); }
  }
}

/** Provider-change entry point: resolve affected investments by application / profile / investor. */
export async function reconcileReadinessForSubjects(subject: { applicationId?: string | null; investmentProfileId?: string | null; investorUserId?: string | null }, trigger: string) {
  const ors: string[] = [];
  if (subject.applicationId) ors.push(`application_id.eq.${subject.applicationId}`);
  if (subject.investmentProfileId) ors.push(`investment_profile_id.eq.${subject.investmentProfileId}`);
  if (subject.investorUserId) ors.push(`investor_user_id.eq.${subject.investorUserId}`);
  if (!ors.length) return;
  const { data } = await db().from("investor_onboardings").select("id").or(ors.join(",")).not("stage", "in", "(declined,cancelled)");
  await reconcileAfter(((data ?? []) as any[]).map((r) => r.id), { actorUserId: null, trigger });
}

export async function reconcileForException(exceptionId: string, userId: string) {
  const { data } = await db().from("investor_onboarding_exceptions").select("onboarding_id").eq("id", exceptionId).maybeSingle();
  await reconcileAfter([(data as any)?.onboarding_id], { actorUserId: userId, trigger: "resolveException" });
}

/** Explicitly authorized, audited staff reconciliation for one investment (no production-wide backfill). */
export async function staffReconcileReadiness(userId: string, onboardingId: string) {
  await assertStaff(userId);
  const r = await reconcileInvestmentReadiness(onboardingId, { actorUserId: userId, trigger: "staff_reconciliation" });
  return { transitions: r.transitions, created: r.created, resolved: r.resolved };
}

/** Staff: recheck one fund's investments whose recorded money no longer matches their funding status.
 *  Runs the canonical reconciliation only; a few per call so a large fund never exceeds request limits. */
const FUND_FUNDING_RECHECK_BATCH = 8;
export async function staffRecheckFundFunding(userId: string, offeringId: string) {
  await assertStaff(userId);
  const stale = async () => {
    const { data, error } = await db().from("investor_onboardings")
      .select("id, funding_status, funded_amount_cents, accepted_amount_cents, commitment_amount_cents, requested_amount_cents, removed_at, merged_into_onboarding_id")
      .eq("offering_id", offeringId).is("removed_at", null).is("merged_into_onboarding_id", null).gt("funded_amount_cents", 0).order("id");
    if (error) throw new Error("This fund's investors couldn't be checked. Try again.");
    return ((data ?? []) as any[]).filter((r) => fundingCatchUp(r)).map((r) => String(r.id));
  };
  const before = await stale();
  const picked = before.slice(0, FUND_FUNDING_RECHECK_BATCH);
  await reconcileAfter(picked, { actorUserId: userId, trigger: "staff_fund_funding_recheck" });
  const after = new Set(await stale());
  return { updated: picked.filter((id) => !after.has(id)).length, remaining: after.size };
}

/** Investors follow their four steps; readiness is a staff/manager view. */
export function readinessViewerAllowed(role: Access["role"]) {
  return role !== "investor";
}

export async function investmentReadiness(userId: string, onboardingId: string) {
  const { readinessView } = await import("@/lib/investment-readiness");
  const access = await assertOnboardingAccess(userId, onboardingId);
  if (!readinessViewerAllowed(access.role)) forbid("readiness is shown only to Harmonious and fund managers.");
  const { result, facts } = await computeReadinessFor(access.row);
  const { data: offering } = await db().from("offerings").select("name").eq("id", access.row.offering_id).maybeSingle();
  return {
    onboardingId,
    fundName: offering?.name ?? "Fund",
    profileLabel: facts.profile?.display_label ?? null,
    amountCents: investmentAmountCents(access.row),
    viewer: access.role,
    readiness: readinessView(result, access.role),
  };
}

export async function fundReadiness(userId: string, offeringId: string, viewerOverride?: "manager") {
  const { readinessView } = await import("@/lib/investment-readiness");
  const { actor } = await fundRosterViewer(userId, offeringId);
  // Staff may render the narrower manager view (View As preview); never the reverse.
  const viewer = viewerOverride === "manager" || !actor.isStaff ? "manager" : "staff";
  const { data } = await db().from("investor_onboardings").select("*").eq("offering_id", offeringId).not("stage", "in", "(declined,cancelled)");
  const { visibleInNormalInvestorView } = await import("@/lib/test-investor");
  const rows = ((data ?? []) as any[]).filter(isLiveInvestment).filter((r) => visibleInNormalInvestorView(r.is_test_investor, viewer === "staff"));
  const ids = [...new Set(rows.map((r) => r.investor_user_id))];
  const { data: people } = ids.length ? await db().from("profiles").select("user_id, legal_name").in("user_id", ids) : { data: [] as any[] };
  const names = new Map(((people ?? []) as any[]).map((p) => [p.user_id, p.legal_name]));
  const out = [] as any[];
  // One batched load for every row (same loader + compute as the single path) instead of ~20 reads per investor.
  const inputs = rows.length ? await loadReadinessInputs(rows) : undefined;
  for (const row of rows) {
    const { result, facts } = await computeReadinessFor(row, null, inputs);
    const v = readinessView(result, viewer);
    out.push({
      onboardingId: row.id,
      investorName: names.get(row.investor_user_id) ?? "Investor",
      profileLabel: facts.profile?.display_label ?? null,
      profileType: facts.profile?.profile_type ?? null,
      amountCents: investmentAmountCents(row),
      percentComplete: v.percentComplete,
      nextAction: v.nextAction,
      closeReady: v.closeReady,
      updatedAt: row.updated_at ?? null,
      isTestInvestor: row.is_test_investor === true,
      readiness: v,
    });
  }
  return { viewer, rows: out };
}

/** Canonical per-investment readiness for a Close Request selector (read-only). */
export async function closeReadinessFor(userId: string, onboardingId: string, closeAmountCents: number) {
  const { readinessView } = await import("@/lib/investment-readiness");
  const access = await assertOnboardingAccess(userId, onboardingId);
  if (access.role === "investor") forbid("close readiness is a fund view.");
  const { result } = await computeReadinessFor(access.row, closeAmountCents);
  return readinessView(result, access.role);
}

export async function readinessQueue(userId: string) {
  await assertStaff(userId);
  const { isLeftoverReadinessTask } = await import("@/lib/investment-readiness");
  const { data } = await db().from("investment_readiness_tasks").select("*").eq("status", "open").order("created_at", { ascending: true }).limit(500);
  const open = (data ?? []) as any[];
  const allIds = [...new Set(open.map((t) => t.onboarding_id))];
  // Saved progress decides which items are still real; leftovers from older rules are never listed.
  const summaries = new Map<string, any>();
  for (let i = 0; i < allIds.length; i += 200) {
    const { data: sums } = await db().from("onboarding_readiness_summaries").select("onboarding_id, computed_at, terminal, checklist").in("onboarding_id", allIds.slice(i, i + 200));
    for (const s of (sums ?? []) as any[]) summaries.set(s.onboarding_id, s);
  }
  const tasks = open.filter((t) => !isLeftoverReadinessTask(t, summaries.get(t.onboarding_id)));
  const offIds = [...new Set(tasks.map((t) => t.offering_id).filter(Boolean))];
  const onbIds = [...new Set(tasks.map((t) => t.onboarding_id))];
  const [{ data: offs }, { data: onbs }] = await Promise.all([
    offIds.length ? db().from("offerings").select("id,name").in("id", offIds) : { data: [] },
    onbIds.length ? db().from("investor_onboardings").select("id,investor_user_id,stage,persons(legal_first_name,legal_last_name,preferred_name)").in("id", onbIds) : { data: [] },
  ]);
  const uids = [...new Set(((onbs ?? []) as any[]).map((o) => o.investor_user_id).filter(Boolean))];
  const { data: people } = uids.length ? await db().from("profiles").select("user_id, legal_name").in("user_id", uids) : { data: [] as any[] };
  const fund = new Map(((offs ?? []) as any[]).map((o) => [o.id, o.name]));
  const onb = new Map(((onbs ?? []) as any[]).map((o) => [o.id, o]));
  const who = new Map(((people ?? []) as any[]).map((p) => [p.user_id, p.legal_name]));
  // Investors added before they have an account are named from their investor record.
  const recordName = (o: any) => { const p = o?.persons; return p ? (p.preferred_name || [p.legal_first_name, p.legal_last_name].filter(Boolean).join(" ") || null) : null; };
  const now = Date.now();
  return tasks.map((t) => ({
    id: t.id,
    onboardingId: t.onboarding_id,
    offeringId: t.offering_id,
    fundName: fund.get(t.offering_id) ?? "Fund",
    investorName: who.get(onb.get(t.onboarding_id)?.investor_user_id) ?? recordName(onb.get(t.onboarding_id)) ?? "Investor",
    title: t.title,
    owner: t.owner,
    stage: onb.get(t.onboarding_id)?.stage ?? null,
    ageDays: Math.floor((now - new Date(t.became_actionable_at ?? t.created_at).getTime()) / 86400000),
  }));
}

/* ------------------------------------------------ personal investment links */
// Each investor's own link is the existing email-bound invitation (/onboard/<token>), attached to
// their investment so claiming it opens that exact investment. Creating one never sends email.
async function personalLinkRow(onboardingId: string) {
  const { data: row } = await db().from("investor_onboardings").select("id, offering_id, invitation_id, investor_user_id, entry_source, person_id, requested_amount_cents, commitment_amount_cents, removed_at, persons(email, legal_first_name, legal_last_name)").eq("id", onboardingId).maybeSingle();
  if (!row || row.removed_at) fail("That investor record was not found.");
  // Not yet connected to a person: use the login's single own record so a saved email is found.
  await (await import("@/lib/unlinked-person.server")).fillOwnPerson(db(), row as any, "email, legal_first_name, legal_last_name");
  return row as any;
}
async function linkView(row: any) {
  const { onboardInvitationUrl } = await import("@/lib/onboard-portal-model");
  if (!row.invitation_id) return null;
  const { data: inv } = await db().from("fund_invitations").select("id, token, status, expires_at, last_sent_at, accepted_at, created_at").eq("id", row.invitation_id).maybeSingle();
  if (!inv) return null;
  const expired = inv.expires_at && inv.expires_at < nowIso();
  return { url: onboardInvitationUrl(String(inv.token)), createdAt: inv.created_at, expiresAt: inv.expires_at, lastSentAt: inv.last_sent_at, claimed: Boolean(row.investor_user_id || inv.accepted_at), expired: Boolean(expired), state: inv.status === "revoked" || inv.status === "disabled" ? "disabled" : row.investor_user_id || inv.accepted_at ? "claimed" : expired ? "expired" : "active" };
}
/** Personal links: staff, this fund's managers, or a fund team member with "Manage investors". */
async function managerOrStaff(userId: string, offeringId: string) {
  return investorDeskActor(userId, offeringId);
}
export async function getPersonalLink(userId: string, onboardingId: string) {
  const row = await personalLinkRow(onboardingId);
  const actor = await onboardingActor(userId);
  const isInvestor = row.investor_user_id === userId;
  if (!isInvestor && !actor.isStaff && !actor.managedOfferingIds.includes(row.offering_id)) await investorDeskActor(userId, row.offering_id).catch(() => forbid("you do not have access to that investor."));
  const { data: setup } = await db().from("fund_setups").select("launch_state, launched_at").eq("offering_id", row.offering_id).maybeSingle();
  const launched = Boolean(setup?.launched_at);
  const link = await linkView(row);
  const { personalLinkPermissions, personalInvestorAccount } = await import("@/lib/personal-investment-link-model");
  const account = personalInvestorAccount({ investorUserId: row.investor_user_id ?? null, invitationId: row.invitation_id ?? null, entrySource: row.entry_source ?? null });
  const perms = personalLinkPermissions({ isInvestor, hasLink: Boolean(link), linkActive: link?.state === "active", linkClaimed: link?.state === "claimed", hasEmail: Boolean(row.persons?.email) });
  // Delivery reports are for the fund team and Harmonious, never the investor.
  const delivery = !isInvestor && link?.lastSentAt ? await (await import("@/lib/personal-link-delivery.server")).personalLinkDelivery(onboardingId).catch(() => null) : null;
  return { link, delivery, launched, ...account, hasEmail: Boolean(row.persons?.email), canCreate: perms.canCreate, canSend: perms.canSend, canRenew: !isInvestor && link?.state === "expired" && Boolean(row.persons?.email) };
}
export async function createPersonalLink(userId: string, onboardingId: string) {
  const row = await personalLinkRow(onboardingId);
  const actor = await managerOrStaff(userId, row.offering_id);
  if (row.invitation_id) fail("This investor already has a personal link. Harmonious can replace it if needed.");
  const email = String(row.persons?.email ?? "").trim().toLowerCase();
  if (!email) fail("Add the investor's email first.");
  const name = `${row.persons?.legal_first_name ?? ""} ${row.persons?.legal_last_name ?? ""}`.trim() || null;
  const { data: inv, error } = await db().from("fund_invitations").insert({
    offering_id: row.offering_id, email, invited_name: name, invited_by: actor.userId, token: crypto.randomUUID().replace(/-/g, ""),
    expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), status: "pending", onboarding_status: "invited",
    intended_amount_cents: row.requested_amount_cents ?? null, invitation_source: actor.isStaff ? "harmonious:personal_link" : "manager:personal_link", invite_role: "investor", role: "investor",
  }).select("*").single();
  if (error) fail(error.message);
  const { error: linkErr } = await db().from("investor_onboardings").update({ invitation_id: inv.id }).eq("id", onboardingId).is("invitation_id", null);
  if (linkErr) fail(linkErr.message);
  await recordEvent({ onboardingId, offeringId: row.offering_id, event: "personal_link_created", subjectTable: "fund_invitations", subjectId: inv.id, detail: { emailSent: false }, actorUserId: actor.userId, actorRole: actor.isStaff ? "harmonious" : "manager" });
  // If this person already has a verified account, connect it now.
  await (await import("@/lib/account-connect.server")).connectEmail(email);
  return { link: await linkView({ ...row, invitation_id: inv.id }) };
}
export async function sendPersonalLink(userId: string, onboardingId: string) {
  const row = await personalLinkRow(onboardingId);
  const actor = await managerOrStaff(userId, row.offering_id);
  if (!row.invitation_id) fail("Create the personal link first.");
  const { data: inv } = await db().from("fund_invitations").select("*").eq("id", row.invitation_id).maybeSingle();
  if (!inv) fail("This invitation was not found.");
  let current: any = inv;
  if (inv.status === "revoked" || inv.status === "disabled") fail("This invitation is turned off. Harmonious needs to replace it.");
  const { personalLinkRenewal, invitationNeedsCurrentEmail } = await import("@/lib/personal-investment-link-model");
  const renewal = personalLinkRenewal({ status: inv.status ?? null, expiresAt: inv.expires_at ?? null, acceptedAt: inv.accepted_at ?? null }, nowIso());
  if (renewal) {
    // Expired: the authorized manager/team or Harmonious renews it with a fresh token before emailing. An accepted
    // invitation keeps its recipient, acceptance and connected account; opening it still requires that exact verified email.
    const guarded = db().from("fund_invitations").update({ token: crypto.randomUUID().replace(/-/g, ""), expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), status: renewal.status })
      .eq("id", inv.id).lt("expires_at", nowIso());
    const { data: renewed, error: renewErr } = await (renewal.accepted ? guarded.not("accepted_at", "is", null) : guarded.is("accepted_at", null)).select("*").maybeSingle();
    if (renewErr) fail(renewErr.message);
    if (!renewed) fail("This invite changed. Check status and try again.");
    current = renewed;
    await recordEvent({ onboardingId, offeringId: row.offering_id, event: "personal_link_renewed", subjectTable: "fund_invitations", subjectId: inv.id, detail: { previousExpiry: inv.expires_at, alreadyAccepted: renewal.accepted }, actorUserId: actor.userId, actorRole: actor.isStaff ? "harmonious" : "manager" });
  }
  // An open invitation follows the investor's current email, with a fresh link, so a corrected address is the one emailed.
  if (invitationNeedsCurrentEmail({ invitationEmail: current.email ?? null, personEmail: row.persons?.email ?? null, accepted: Boolean(current.accepted_at), connected: Boolean(row.investor_user_id) })) {
    const personEmail = String(row.persons.email).trim().toLowerCase();
    const { data: moved, error: moveErr } = await db().from("fund_invitations").update({ email: personEmail, token: crypto.randomUUID().replace(/-/g, "") })
      .eq("id", current.id).is("accepted_at", null).select("*").maybeSingle();
    if (moveErr) fail(moveErr.message);
    if (!moved) fail("This invite changed. Check status and try again.");
    await recordEvent({ onboardingId, offeringId: row.offering_id, event: "personal_link_email_updated", subjectTable: "fund_invitations", subjectId: current.id, detail: { previousEmail: current.email ?? null, email: personEmail }, actorUserId: actor.userId, actorRole: actor.isStaff ? "harmonious" : "manager" });
    current = moved;
  }
  const { data: offering } = await db().from("offerings").select("*").eq("id", row.offering_id).maybeSingle();
  // A fund team member's own name never appears as the inviting manager.
  const sent = await sendOnboardInvitationEmail(current, offering, actor.userId, { onboardingId, fundNameAsSender: actor.viaTeam });
  await recordEvent({ onboardingId, offeringId: row.offering_id, event: "personal_link_emailed", subjectTable: "fund_invitations", subjectId: current.id, detail: { emailSent: sent }, actorUserId: actor.userId, actorRole: actor.isStaff ? "harmonious" : "manager" });
  return { emailSent: Boolean(sent) };
}
/** Expired (never disabled or claimed) personal link: fund managers/team or Harmonious renew it 30 days with a fresh token, then email it. */
export async function renewAndSendPersonalLink(userId: string, onboardingId: string) {
  const row = await personalLinkRow(onboardingId);
  await managerOrStaff(userId, row.offering_id);
  const link = await linkView(row);
  if (link?.state !== "expired") fail("Only an expired invite can be renewed.");
  return sendPersonalLink(userId, onboardingId);
}
/**
 * The investor's own invitation, sent once a helper or the fund manager's team adds the first
 * email to an investor saved without one. Callers authorize (updateInvestorRecord); this never
 * replaces an existing invitation and never runs for Harmonious edits.
 */
export async function inviteForAddedEmail(onboardingId: string, actorUserId: string, actorRole: "manager" | "preparer") {
  const row = await personalLinkRow(onboardingId);
  if (row.invitation_id) return { emailSent: null as boolean | null };
  const email = String(row.persons?.email ?? "").trim().toLowerCase();
  if (!email) return { emailSent: null as boolean | null };
  const name = `${row.persons?.legal_first_name ?? ""} ${row.persons?.legal_last_name ?? ""}`.trim() || null;
  const { data: inv, error } = await db().from("fund_invitations").insert({
    offering_id: row.offering_id, email, invited_name: name, invited_by: actorUserId, token: crypto.randomUUID().replace(/-/g, ""),
    expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), status: "pending", onboarding_status: "invited",
    intended_amount_cents: row.requested_amount_cents ?? null, invitation_source: `${actorRole}:email_added`, invite_role: "investor", role: "investor",
  }).select("*").single();
  if (error) fail(error.message);
  const { data: linked, error: linkErr } = await db().from("investor_onboardings").update({ invitation_id: inv.id }).eq("id", onboardingId).is("invitation_id", null).select("id");
  if (linkErr) fail(linkErr.message);
  if (!(linked ?? []).length) {
    // Another save attached an invitation first; keep that one.
    await db().from("fund_invitations").update({ status: "revoked" }).eq("id", inv.id);
    return { emailSent: null as boolean | null };
  }
  await recordEvent({ onboardingId, offeringId: row.offering_id, event: "personal_link_created", subjectTable: "fund_invitations", subjectId: inv.id, detail: { emailSent: false, reason: "email_added", by: actorRole }, actorUserId, actorRole });
  await (await import("@/lib/account-connect.server")).connectEmail(email);
  const { data: offering } = await db().from("offerings").select("*").eq("id", row.offering_id).maybeSingle();
  const sent = await sendOnboardInvitationEmail(inv, offering, actorUserId, { onboardingId, fundNameAsSender: actorRole === "preparer" });
  await recordEvent({ onboardingId, offeringId: row.offering_id, event: "personal_link_emailed", subjectTable: "fund_invitations", subjectId: inv.id, detail: { emailSent: sent, reason: "email_added", by: actorRole }, actorUserId, actorRole });
  return { emailSent: Boolean(sent) as boolean | null };
}
export async function recordPersonalLinkCopy(userId: string, onboardingId: string) {
  const row = await personalLinkRow(onboardingId);
  const actor = await onboardingActor(userId);
  const isInvestor = row.investor_user_id === userId;
  if (!isInvestor && !actor.isStaff && !actor.managedOfferingIds.includes(row.offering_id)) await investorDeskActor(userId, row.offering_id).catch(() => forbid("you do not have access to that investor."));
  await recordEvent({ onboardingId, offeringId: row.offering_id, event: "personal_link_copied", actorUserId: userId, actorRole: isInvestor ? "investor" : actor.isStaff ? "harmonious" : "manager" });
  return { ok: true };
}
/** Investor: only their own claimed investments. */
export async function myPersonalLinks(userId: string) {
  const { data: rows } = await db().from("investor_onboardings").select("id, offering_id, invitation_id, investor_user_id, offerings(name)").eq("investor_user_id", userId).is("removed_at", null);
  const { ONBOARD_ORIGIN } = await import("@/lib/onboard-portal-model");
  return { links: ((rows ?? []) as any[]).map((r) => ({ onboardingId: r.id as string, fundName: String(r.offerings?.name ?? "Fund"), url: `${ONBOARD_ORIGIN}/onboard/i/${r.id}` })) };
}

/**
 * Ask the fund's managers to countersign when the fund's timing says it's due.
 * parallel → after the investor signs; after_completion → when the investor reaches/finishes funding.
 * Sent once per investment (recorded event); never approves, admits or moves money.
 */
export async function requestCountersignIfDue(onboardingId: string, moment: "on_investor_signature" | "on_funding_step", actorUserId: string) {
  const row = await onboardingRow(onboardingId);
  if (row.approved_to_fund_at || row.removed_at) return { sent: false };
  const facts = await gatherFacts(row);
  const { countersignNoticeMoment } = await import("@/lib/countersign-timing");
  if (facts.countersignTiming === "pause" || countersignNoticeMoment(facts.countersignTiming) !== moment) return { sent: false };
  const { data: prior } = await db().from("investor_onboarding_events").select("id").eq("onboarding_id", row.id).eq("event", "countersign_requested").limit(1);
  if ((prior ?? []).length) return { sent: false };
  await recordEvent({ onboardingId: row.id, offeringId: row.offering_id, event: "countersign_requested", detail: { timing: facts.countersignTiming, moment }, actorUserId, actorRole: "system" });
  const { notifyFundManagers } = await import("@/lib/client-work-notify.server");
  await notifyFundManagers(row.offering_id, "approval_required", "Investor agreement countersignature", `/manager/fund/${row.offering_id}/investors`);
  return { sent: true };
}

/** Staff catch-up: recheck investments whose same-fund investor signatures were recorded after their last check.
 *  Runs the canonical reconciliation only (never marks anything signed); logged per investment. */
export async function staffCatchUpSignedInvestments(userId: string) {
  await assertStaff(userId);
  const { pickSignedRechecks } = await import("./signed-catch-up");
  const { data: onbs } = await db().from("investor_onboardings")
    .select("id, offering_id, stage, removed_at, executed_snapshot, application_id, investment_profile_id")
    .is("removed_at", null).is("executed_snapshot", null).is("merged_into_onboarding_id", null).not("stage", "in", "(declined,cancelled,closed,funded)");
  const rows = (onbs ?? []) as any[];
  if (!rows.length) return { checked: 0, rechecked: 0 };
  const appIds = rows.map((r) => r.application_id).filter(Boolean);
  const profIds = rows.map((r) => r.investment_profile_id).filter(Boolean);
  const sigs: any[] = [];
  for (const [col, ids] of [["application_id", appIds], ["investment_profile_id", profIds]] as const) {
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await db().from("document_signatures").select("application_id, investment_profile_id, offering_document_id, signed_at, provider, provider_completed_at")
        .in(col, ids.slice(i, i + 200)).is("cancelled_at", null).not("signed_at", "is", null);
      // Sent-for-signature rows also carry a send time in signed_at; only a confirmed completion counts.
      sigs.push(...((data ?? []) as any[]).filter((s) => s.provider_completed_at || !s.provider));
    }
  }
  const docIds = [...new Set(sigs.map((s) => s.offering_document_id).filter(Boolean))];
  const docFund = new Map<string, string>();
  for (let i = 0; i < docIds.length; i += 200) {
    const { data } = await db().from("offering_documents").select("id, offering_id").in("id", docIds.slice(i, i + 200));
    for (const d of (data ?? []) as any[]) docFund.set(d.id, d.offering_id);
  }
  const candidates = rows.map((r) => {
    const mine = sigs.filter((s) => docFund.get(s.offering_document_id) === r.offering_id && ((r.application_id && s.application_id === r.application_id) || (r.investment_profile_id && s.investment_profile_id === r.investment_profile_id)));
    const latest = mine.map((s) => s.provider_completed_at ?? s.signed_at).sort().pop() ?? null;
    return { r, latest };
  }).filter((c) => c.latest);
  const checkedAt = new Map<string, string>();
  const ids = candidates.map((c) => c.r.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db().from("onboarding_readiness_summaries").select("onboarding_id, computed_at").in("onboarding_id", ids.slice(i, i + 200));
    for (const s of (data ?? []) as any[]) checkedAt.set(s.onboarding_id, s.computed_at);
  }
  // Readiness summaries refresh on page loads too, so also compare with the last recorded readiness change.
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db().from("investment_readiness_events").select("onboarding_id, created_at").in("onboarding_id", ids.slice(i, i + 200)).order("created_at", { ascending: false });
    const seen = new Set<string>();
    for (const e of (data ?? []) as any[]) if (!seen.has(e.onboarding_id)) { seen.add(e.onboarding_id); checkedAt.set(e.onboarding_id, e.created_at); }
  }
  const pick = pickSignedRechecks(candidates.map(({ r, latest }) => ({ id: r.id, stage: String(r.stage), removed: false, executed: false, latestSignedAt: latest, lastRecheckAt: checkedAt.get(r.id) ?? null })));
  await reconcileAfter(pick, { actorUserId: userId, trigger: "staff_signed_catch_up" });
  return { checked: candidates.length, rechecked: pick.length };
}

/** Staff display: per-investor "what's left before signing" for a small batch of stalled investments. */
export async function whatsLeftForStalled(rows: any[]) {
  const { whatsLeftBeforeSigning } = await import("@/lib/stalled-investors-model");
  if (rows.length === 0) return [];
  const I = await loadReadinessInputs(rows);
  const out: { id: string; offeringId: string; stage: string; lastActivityAt: string; name: string; left: string[] }[] = [];
  for (const row of rows) {
    try {
      const f: any = await gatherFacts(row, I);
      const name = f.profile?.legal_name || f.person?.full_name || f.person?.legal_name || "Investor";
      out.push({ id: row.id, offeringId: row.offering_id, stage: row.stage, lastActivityAt: row.last_activity_at, name, left: whatsLeftBeforeSigning(f.requirements) });
    } catch {
      out.push({ id: row.id, offeringId: row.offering_id, stage: row.stage, lastActivityAt: row.last_activity_at, name: "Investor", left: ["Could not read this investment's checklist"] });
    }
  }
  return out;
}
