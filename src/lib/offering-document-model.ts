import { canonicalExecutionStatus, type CanonicalExecutionStatus } from "@/lib/document-execution-status";
/**
 * Offering Documents - pure rules (no I/O).
 *
 * The uploaded file is the authoritative document; Harmonious only manages its
 * type, version, approval, usage, applicability and signing configuration.
 * Execution belongs to each Investment, never to the Offering-level source file.
 */

export const DOCUMENT_CATEGORIES = ["operating_agreement", "subscription_agreement", "ppm", "wire_form", "other"] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  operating_agreement: "Operating Agreement",
  subscription_agreement: "Subscription Agreement",
  ppm: "Private Placement Memorandum (PPM)",
  wire_form: "Wire Instructions & Funding Form",
  other: "Other Offering Document",
};

export const DOCUMENT_USAGES = ["reference", "acknowledgment", "signature"] as const;
export type DocumentUsage = (typeof DOCUMENT_USAGES)[number];
export const DOCUMENT_USAGE_LABELS: Record<DocumentUsage, string> = {
  reference: "Reference Only",
  acknowledgment: "Acknowledgment Required",
  signature: "Signature Required",
};

export const SIGNER_ROLES = [
  "investor",
  "joint_investor",
  "entity_authorized_signer",
  "trustee",
  "fund_signatory",
  "other_authorized_signer",
] as const;
export type SignerRole = (typeof SIGNER_ROLES)[number];
export const SIGNER_ROLE_LABELS: Record<SignerRole, string> = {
  investor: "Investor",
  joint_investor: "Joint Investor",
  entity_authorized_signer: "Entity Authorized Signer",
  trustee: "Trustee",
  fund_signatory: "Fund Signatory / GP",
  other_authorized_signer: "Other Authorized Signer",
};

export const BLOCK_FIELDS = ["signature", "printed_name", "title", "entity_name", "date_signed", "initials"] as const;
export type BlockField = (typeof BLOCK_FIELDS)[number];
export const BLOCK_FIELD_LABELS: Record<BlockField, string> = {
  signature: "Signature",
  printed_name: "Printed Name",
  title: "Title",
  entity_name: "Entity Name",
  date_signed: "Date Signed",
  initials: "Initials",
};

export type SignerConfig = { role: SignerRole; fields: BlockField[]; order: number };
export type SigningConfig = { signers: SignerConfig[] };

export type VersionApproval = "uploaded_review_required" | "approved" | "superseded";
export type SigningConfigStatus = "not_configured" | "needs_review" | "confirmed";

/** Only exact, server-verified approved-template provenance waives fund-level review. */
export function requiresDocumentApproval(approval: VersionApproval, approvedTemplate: boolean): boolean {
  return approval !== "approved" && !(approval === "uploaded_review_required" && approvedTemplate);
}

/** Display state for one version on the Fund Setup screen. */
export type VersionState =
  | "uploaded_review_required"
  | "approved_for_use"
  | "signing_setup_required"
  | "signing_setup_needs_review"
  | "ready_for_use"
  | "superseded";
export const VERSION_STATE_LABELS: Record<VersionState, string> = {
  uploaded_review_required: "Uploaded: Review Required",
  approved_for_use: "Approved for Use",
  signing_setup_required: "Signing Setup Required",
  signing_setup_needs_review: "Signing Setup Needs Review",
  ready_for_use: "Ready for Use",
  superseded: "Superseded",
};

export function versionState(input: {
  approval: VersionApproval;
  usage: DocumentUsage | null;
  signingStatus: SigningConfigStatus;
  approvedTemplate?: boolean;
}): VersionState {
  if (input.approval === "superseded") return "superseded";
  if (requiresDocumentApproval(input.approval, input.approvedTemplate === true)) return "uploaded_review_required";
  if (!input.usage) return "approved_for_use";
  if (input.usage !== "signature") return "ready_for_use";
  if (input.signingStatus === "confirmed") return "ready_for_use";
  if (input.signingStatus === "needs_review") return "signing_setup_needs_review";
  return "signing_setup_required";
}

/** Plain words for what the signing send gate still needs (fund-onboarding-model signingConfigComplete). */
export function placementMissingLabel(missing: string): string {
  if (missing === "An investor signature field") return "Investor signature spot";
  if (missing === "A fund manager signature field") return "Fund manager signature spot";
  if (missing === "An authorized fund signatory") return "Fund signatory (choose who countersigns)";
  return missing;
}

/**
 * Badge for a document version. Signature spots are optional; a signature document is only
 * held back when the fund still has to choose who countersigns it.
 */
export function documentVersionBadge(input: { state: VersionState; usage: DocumentUsage | null; placementReady: boolean }): { label: string; ready: boolean } {
  if (input.state === "ready_for_use" && input.usage === "signature" && !input.placementReady) {
    return { label: "Needs Fund Signatory", ready: false };
  }
  return { label: VERSION_STATE_LABELS[input.state], ready: input.state === "ready_for_use" };
}

/** A new version never inherits "confirmed" signing setup - it must be reviewed. */
export function signingStatusForNewVersion(previous: SigningConfig | null | undefined): SigningConfigStatus {
  return previous && previous.signers.length ? "needs_review" : "not_configured";
}

export function signingConfigErrors(config: SigningConfig, ctx: { hasFundSignatory: boolean }): string[] {
  const errors: string[] = [];
  if (!config.signers.length) errors.push("Add at least one signer role.");
  const seen = new Set<string>();
  for (const s of config.signers) {
    if (!SIGNER_ROLES.includes(s.role)) errors.push("Unknown signer role.");
    if (seen.has(s.role)) errors.push(`${SIGNER_ROLE_LABELS[s.role]} is listed twice.`);
    seen.add(s.role);
    if (!s.fields.includes("signature") && !s.fields.includes("initials")) {
      errors.push(`${SIGNER_ROLE_LABELS[s.role]} needs a signature or initials field.`);
    }
    if (s.fields.some((f) => !BLOCK_FIELDS.includes(f))) errors.push("Unknown signature block field.");
  }
  if (seen.has("fund_signatory") && !ctx.hasFundSignatory) {
    errors.push("Choose the Fund Signatory in Fund Details before adding a Fund/GP countersignature.");
  }
  return errors;
}

export function requiresCountersignature(config: SigningConfig | null | undefined): boolean {
  return !!config?.signers.some((s) => s.role === "fund_signatory");
}

export type Applicability = { profileTypes?: string[] | undefined; classKeys?: string[] | undefined };

/** Whether a document applies to one Investment (by profile type and class). Empty lists mean "all". */
export function documentApplies(a: Applicability | null | undefined, inv: { profileType: string | null; classKey: string | null }): boolean {
  const p = a?.profileTypes ?? [];
  const c = a?.classKeys ?? [];
  if (p.length && (!inv.profileType || !p.includes(inv.profileType))) return false;
  if (c.length && (!inv.classKey || !c.includes(inv.classKey))) return false;
  return true;
}

export type ProfileRelationship = { role: string; personId: string; canSign?: boolean };

/**
 * Investor-side signer roles come from the Investment's canonical Profile.
 * Beneficial ownership alone never creates signing authority.
 */
export function investorSignerRoles(profileType: string | null, relationships: ProfileRelationship[]): { role: SignerRole; personIds: string[] }[] {
  const t = String(profileType ?? "").toLowerCase();
  const pick = (roles: string[]) => relationships.filter((r) => roles.includes(r.role)).map((r) => r.personId);
  if (t === "joint") return [{ role: "investor", personIds: [] }, { role: "joint_investor", personIds: pick(["joint_owner", "joint_investor"]) }];
  if (t.includes("trust")) return [{ role: "trustee", personIds: pick(["trustee"]) }];
  if (t === "individual" || t === "") return [{ role: "investor", personIds: [] }];
  // Entities (LLC, corporation, partnership, IRA/custodial…): explicit authorized signers only.
  return [{ role: "entity_authorized_signer", personIds: relationships.filter((r) => r.role === "authorized_signer" || (r.role === "control_person" && r.canSign === true)).map((r) => r.personId) }];
}

export type ExecutionState = "not_sent" | "sent" | "partially_signed" | "awaiting_countersignature" | "fully_executed";
export const EXECUTION_STATE_LABELS: Record<ExecutionState, string> = {
  not_sent: "Not sent",
  sent: "Sent for Signature",
  partially_signed: "Partially Signed",
  awaiting_countersignature: "Awaiting Countersignature",
  fully_executed: "Fully Executed",
};

/** Sent ≠ signed; investor-signed ≠ fully executed when a countersignature remains. */
export function executionState(signers: { role: string; status: string; required?: boolean }[]): ExecutionState {
  return toOfferingExecutionState(canonicalExecutionStatus({ signers }), signers.filter((s) => s.required !== false).length > 0);
}

/** Adapter: canonical status -> Offering Documents display state. */
export function toOfferingExecutionState(c: CanonicalExecutionStatus, hasSigners: boolean): ExecutionState {
  if (c === "fully_executed") return "fully_executed";
  if (c === "awaiting_countersignature") return "awaiting_countersignature";
  if (c === "partially_signed") return "partially_signed";
  return hasSigners || c === "sent" ? "sent" : "not_sent";
}

export type InvestmentDocument = {
  id: string;
  usage: DocumentUsage | null;
  legacyRequiresSignature: boolean;
  activeVersion: number | null;
};

/**
 * Investors only see documents in use. A removed document, or one with uploaded versions but none
 * put in use, stays hidden unless this investor already acknowledged or signed it, or it was
 * prepared for them alone. Documents saved before versions existed (no version history) still show.
 */
export function investorVisibleDocument(
  d: { active_version?: number | null; current_version?: number | null; removed_at?: string | null },
  kept = false,
): boolean {
  if (kept) return true;
  if (d.removed_at) return false;
  return d.active_version != null || !d.current_version;
}

/** Which applicable documents need a signature or an acknowledgment for one Investment. */
export function documentObligations(docs: InvestmentDocument[]) {
  const needsSignature = docs.filter((d) => (d.usage ? d.usage === "signature" : d.legacyRequiresSignature));
  const needsAck = docs.filter((d) => d.usage === "acknowledgment");
  return { needsSignature, needsAck };
}

/** Acknowledgments count only for the version the investor actually acknowledged. */
export function acknowledgmentsComplete(needsAck: InvestmentDocument[], acks: { documentId: string; version: number }[]): boolean {
  return needsAck.every((d) => acks.some((a) => a.documentId === d.id && (d.activeVersion == null || a.version === d.activeVersion)));
}

/**
 * "New investors only" keeps what an investor already completed for this investment. Once they have
 * signed, an acknowledgment of an earlier version still counts after a newer version replaces it,
 * including a document that later became signature-required. An open re-sign item ("All investors")
 * reopens that document. Signatures of any version already count; nothing carries across investments.
 */
export function retainedDocumentCompletion(input: {
  needsAck: InvestmentDocument[];
  needsSignature: InvestmentDocument[];
  acks: { documentId: string; version: number }[];
  signedDocumentIds: Set<string>;
  hasSigned: boolean;
  openResignDocumentIds: Set<string>;
}): { acksDone: boolean; signaturesDone: boolean; retainedIds: string[] } {
  const retainedIds: string[] = [];
  const keeps = (d: InvestmentDocument) => {
    if (!input.hasSigned || input.openResignDocumentIds.has(d.id)) return false;
    const ok = input.acks.some((a) => a.documentId === d.id) || input.signedDocumentIds.has(d.id);
    if (ok) retainedIds.push(d.id);
    return ok;
  };
  const acksDone = input.needsAck.every((d) => input.acks.some((a) => a.documentId === d.id && (d.activeVersion == null || a.version === d.activeVersion)) || keeps(d));
  const signaturesDone = input.needsSignature.every((d) => input.signedDocumentIds.has(d.id) || keeps(d));
  return { acksDone, signaturesDone, retainedIds };
}

/** The investor-facing action for one document. No provider terms. */
export function investorDocumentAction(input: { usage: DocumentUsage | null; legacyRequiresSignature: boolean; acknowledged: boolean; execution: ExecutionState }): string {
  const usage = input.usage ?? (input.legacyRequiresSignature ? "signature" : "reference");
  if (usage === "reference") return "Review";
  if (usage === "acknowledgment") return input.acknowledged ? "Completed" : "Acknowledge";
  if (input.execution === "fully_executed") return "Completed";
  if (input.execution === "awaiting_countersignature") return "Signed: awaiting fund signature";
  if (input.execution === "partially_signed" || input.execution === "sent") return "Continue Signing";
  return "Review & Sign";
}

/**
 * A closed (admitted) investment is never asked to sign again: a signature request that was
 * never sent becomes "No signature on file". Re-sign requests and documents actually sent for
 * signing keep their action.
 */
export function closedInvestmentDocumentAction(action: string, input: { closed: boolean; resignOpen: boolean; execution: ExecutionState }): string {
  if (!input.closed || input.resignOpen || input.execution !== "not_sent") return action;
  return action === "Review & Sign" ? "No signature on file" : action;
}

export type SetupDoc = {
  category: DocumentCategory | null;
  usage: DocumentUsage | null;
  activeState: VersionState | null;
  latestState: VersionState | null;
};

/** Fund Setup status - never depends on investors having executed anything. */
export function offeringDocumentsSetupStatus(docs: SetupDoc[]): { status: "not_started" | "in_progress" | "complete"; next: string | null } {
  const configured = docs.filter((d) => d.category);
  if (!configured.length) return { status: "not_started", next: "Upload the offering documents" };
  const pending = configured.find((d) => d.activeState !== "ready_for_use" || (d.latestState && d.latestState !== "ready_for_use" && d.latestState !== "superseded"));
  if (!pending) {
    if (!configured.some((d) => d.category === "subscription_agreement")) return { status: "in_progress", next: "Upload the Subscription Agreement" };
    return { status: "complete", next: null };
  }
  const s = pending.latestState ?? pending.activeState;
  const next =
    s === "uploaded_review_required" ? "Review and approve the uploaded document"
      : s === "approved_for_use" ? "Choose how the document is used"
        : s === "signing_setup_required" || s === "signing_setup_needs_review" ? "Confirm the signing setup"
          : "Activate the approved version";
  return { status: "in_progress", next };
}

/** Investor Impact before a new version replaces the active one. Nothing is changed automatically. */
export function versionChangeImpact(investments: { executedVersion: number | null; execution: ExecutionState; profileType: string | null; classKey: string | null }[], activeVersion: number | null) {
  const onOld = investments.filter((i) => activeVersion != null);
  return {
    executedOldVersion: onOld.filter((i) => i.execution === "fully_executed" && i.executedVersion === activeVersion).length,
    awaitingSignature: onOld.filter((i) => ["sent", "partially_signed", "awaiting_countersignature"].includes(i.execution)).length,
    notYetSent: investments.filter((i) => i.execution === "not_sent").length,
    profileTypes: [...new Set(investments.map((i) => i.profileType).filter(Boolean))] as string[],
    classKeys: [...new Set(investments.map((i) => i.classKey).filter(Boolean))] as string[],
  };
}

// ------------------------------------------------------------------ template rollout

export const ROLLOUT_SCOPES = ["new_only", "all", "single"] as const;
export type RolloutScope = (typeof ROLLOUT_SCOPES)[number];
export const ROLLOUT_LABELS: Record<RolloutScope, string> = {
  new_only: "New investors only",
  all: "All investors",
  single: "Only one investor",
};

type RolloutInvestment = { onboardingId: string; execution: ExecutionState };

/** Investors who were already sent or signed the old version and must re-sign under "All investors". */
export function resignTargets(investments: RolloutInvestment[], activeVersion: number | null): string[] {
  if (activeVersion == null) return [];
  return investments.filter((i) => i.execution !== "not_sent").map((i) => i.onboardingId);
}

/** Counts shown next to each choice in the Replace dialog. */
export function rolloutCounts(investments: RolloutInvestment[], activeVersion: number | null) {
  const notSent = investments.filter((i) => i.execution === "not_sent").length;
  const resign = resignTargets(investments, activeVersion).length;
  return { new_only: notSent, all: notSent + resign, resign, single: 1 };
}

/** Which version applies to one investor: an individual version wins over the Fund template. */
export function appliedVersionFor(
  onboardingId: string,
  activeVersion: number | null,
  individual: { targetOnboardingId: string | null; version: number }[],
): { version: number | null; reason: "individual" | "template" | "none" } {
  const own = individual.filter((v) => v.targetOnboardingId === onboardingId).sort((a, b) => b.version - a.version)[0];
  if (own) return { version: own.version, reason: "individual" };
  return activeVersion != null ? { version: activeVersion, reason: "template" } : { version: null, reason: "none" };
}

/** Order investors work through documents after the questionnaire: PPM, subscription agreement, wire form, then the rest. */
export const INVESTOR_DOCUMENT_ORDER: Record<string, number> = { ppm: 0, subscription_agreement: 1, subscription: 1, wire_form: 2, operating_agreement: 3, lpa: 3 };
export function investorDocumentRank(category: string | null | undefined, docType: string | null | undefined): number {
  return INVESTOR_DOCUMENT_ORDER[String(category ?? "")] ?? INVESTOR_DOCUMENT_ORDER[String(docType ?? "")] ?? 9;
}

/** Request document kinds (as typed on the new fund request) to Setup document types. */
export function requestDocumentCategory(kind: string): { category: DocumentCategory; title: string | null } | null {
  const k = kind.toLowerCase();
  // Formation papers and EIN letters are formation evidence, not offering documents.
  if (/formation|certificate|\bein\b|ss-?4|irs/.test(k)) return null;
  if (k.includes("subscription")) return { category: "subscription_agreement", title: null };
  if (k.includes("operating") || k.includes("lpa")) return { category: "operating_agreement", title: null };
  if (k.includes("ppm") || k.includes("placement")) return { category: "ppm", title: null };
  return { category: "other", title: kind.trim() || "Document from fund request" };
}


/** File names compare without download copy suffixes like " (1)" and case. */
export const sameFileName = (a: string, b: string) => {
  const n = (x: string) => x.toLowerCase().replace(/\s*\(\d+\)(?=\.[a-z0-9]+$|$)/, "").replace(/[^a-z0-9.]+/g, " ").trim();
  return n(a) === n(b);
};


/** Fund document display name: a custom name when given, otherwise the standard label. "Other" always needs a name. */
export function documentTitleFor(category: DocumentCategory, title?: string | null): string | null {
  const t = (title ?? "").trim().replace(/\s+/g, " ");
  if (t.length > 200) return null;
  if (t) return t;
  return category === "other" ? null : DOCUMENT_CATEGORY_LABELS[category];
}
