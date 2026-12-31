import { resolvePerson } from "@/lib/person-resolution";
/**
 * Canonical investor record entry & sync - pure rules only.
 * Person → Investment Profile → Investment → Fund. Nothing here writes data,
 * approves compliance, or moves money; the server applies these decisions.
 */

export type EntrySource = "investor" | "fund_manager" | "harmonious" | "document" | "provider" | "bulk" | "preparer" | "staff" | "fund_signatory";
export const SOURCE_LABELS: Record<EntrySource, string> = {
  investor: "Investor", fund_manager: "Fund Manager", harmonious: "Harmonious", staff: "Harmonious",
  document: "Imported document", provider: "Provider", bulk: "Bulk import", preparer: "Assigned preparer",
  fund_signatory: "Fund signatory",
};
/** Label for any recorded entry source, including legacy values never in the dictionary. */
export function entrySourceLabel(v: string | null | undefined): string {
  return (v && (SOURCE_LABELS[v as EntrySource] ?? null)) ?? "Recorded entry";
}

export const PROFILE_TYPES = ["individual", "joint", "entity", "trust", "ira"] as const;
export type ProfileType = (typeof PROFILE_TYPES)[number];
export const PROFILE_TYPE_LABELS: Record<ProfileType, string> = {
  individual: "Individual", joint: "Joint", entity: "Business / organization (fund, LLC, corporation, family office)", trust: "Trust", ira: "IRA / Retirement",
};
export function isProfileType(v: unknown): v is ProfileType { return PROFILE_TYPES.includes(v as ProfileType); }
/** Presentation only: an SSN trust keeps its legal type and uses individual details. Unanswered trusts stay explicit. */
export function usesEntityInvestmentDetails(type: string | null | undefined, taxIdType?: string | null): boolean {
  return type === "entity" || (type === "trust" && taxIdType !== "ssn");
}
export const ENTITY_TYPES = ["llc", "corporation", "partnership", "family_office", "foundation", "other_entity"] as const;
export const ENTITY_TYPE_LABELS: Record<(typeof ENTITY_TYPES)[number], string> = { llc: "LLC", corporation: "Corporation", partnership: "Partnership", family_office: "Family office", foundation: "Foundation", other_entity: "Other entity" };
/** Map the entry form's profile group onto the canonical investment_profile_type. */
export function dbProfileType(type: ProfileType, sub?: string | null): string {
  if (type === "entity") return (ENTITY_TYPES as readonly string[]).includes(String(sub)) ? String(sub) : "other_entity";
  if (type === "ira") return sub === "retirement_plan" ? "retirement_plan" : "ira";
  return type;
}
export function formProfileType(db: string): ProfileType {
  if ((ENTITY_TYPES as readonly string[]).includes(db)) return "entity";
  if (db === "retirement_plan") return "ira";
  return isProfileType(db) ? db : "entity";
}

/** Fields that must never be accepted from manual entry, bulk import, or fund managers. */
export const FORBIDDEN_ENTRY_KEYS = [
  "tax_id", "ssn", "tin", "tax_id_reference", "government_id", "passport", "license", "biometric",
  "kyc_status", "aml_status", "identity_verified_at", "kyc_verified_at", "aml_screened_at",
  "accreditation_evidence", "bank_account", "routing_number", "account_number", "provider_secret",
] as const;

/** Material fields: never overwritten blindly by bulk/document/provider sources. */
export const MATERIAL_FIELDS = new Set([
  "legal_first_name", "legal_last_name", "legal_name", "address", "mailing_address",
  "entity_name", "entity_type", "jurisdiction", "requested_amount_cents", "commitment_amount_cents",
  "accepted_amount_cents", "ownership",
]);
export function isMaterial(field: string) { return MATERIAL_FIELDS.has(field); }

/** Staff-only investment fields a fund manager may not set or see. */
export const STAFF_ONLY_FIELDS = new Set(["accepted_amount_cents", "internal_notes"]);

export type Actor = { isStaff: boolean; managedOfferingIds: string[] };
export function canManageFundRecords(actor: Actor, offeringId: string) {
  return actor.isStaff || actor.managedOfferingIds.includes(offeringId);
}

/**
 * Who may see a fund's investor roster. Staff and exact-fund managers manage it;
 * live exact-fund team access (granted or listed with View fund) and active
 * company membership of the owning client may only view it. Writes never use this.
 */
export type RosterAccess = "manage" | "view" | null;
export function fundRosterAccess(input: { isStaff: boolean; managesFund: boolean; teamRosterView: boolean; activeClientMember: boolean }): RosterAccess {
  if (input.isStaff || input.managesFund) return "manage";
  if (input.teamRosterView || input.activeClientMember) return "view";
  return null;
}

/** Strip anything forbidden or staff-only (for managers) from an input patch. */
export function sanitizePatch<T extends Record<string, unknown>>(patch: T, actor: Actor): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if ((FORBIDDEN_ENTRY_KEYS as readonly string[]).includes(k)) continue;
    if (!actor.isStaff && STAFF_ONLY_FIELDS.has(k)) continue;
    if (v === undefined) continue;
    out[k] = v;
  }
  return out as Partial<T>;
}

export function sourceFor(actor: Actor): EntrySource { return actor.isStaff ? "harmonious" : "fund_manager"; }

/* ---------------- search before create ---------------- */

export function normEmail(e: string | null | undefined) { return String(e ?? "").trim().toLowerCase(); }
export function normName(n: string | null | undefined) { return String(n ?? "").trim().toLowerCase().replace(/\s+/g, " "); }
export function isEmail(e: string) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()); }

/** a•••••@example.com - never reveals the full address. */
export function maskEmail(email: string | null | undefined): string {
  const e = normEmail(email);
  const at = e.indexOf("@");
  if (at < 1) return "•••••";
  return `${e[0]}•••••${e.slice(at)}`;
}

export type PersonCandidate = {
  personId: string; email: string | null; firstName: string | null; lastName: string | null;
  profiles: { id: string; type: string; legalName: string | null }[];
  inFund: boolean;
};
export type MatchStrength = "email" | "name" | "entity";
export type SafeMatch = {
  personId: string; displayName: string; maskedEmail: string; strength: MatchStrength;
  profiles: { id: string; label: string }[]; alreadyInFund: boolean;
};

/** Likely matches, strongest first. Returns only masked, non-restricted facts. */
export function rankMatches(q: { email?: string | null; name?: string | null; entityName?: string | null }, people: PersonCandidate[]): SafeMatch[] {
  const email = normEmail(q.email), name = normName(q.name), entity = normName(q.entityName);
  const out: SafeMatch[] = [];
  for (const p of people) {
    const full = normName(`${p.firstName ?? ""} ${p.lastName ?? ""}`);
    let strength: MatchStrength | null = null;
    if (email && normEmail(p.email) === email) strength = "email";
    else if (entity && p.profiles.some((pr) => normName(pr.legalName) === entity)) strength = "entity";
    else if (name && full && full === name) strength = "name";
    if (!strength) continue;
    out.push({
      personId: p.personId,
      displayName: full ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() : "Existing investor",
      maskedEmail: maskEmail(p.email), strength,
      profiles: p.profiles.map((pr) => ({ id: pr.id, label: `Existing ${PROFILE_TYPE_LABELS[formProfileType(pr.type)]} Profile` })),
      alreadyInFund: p.inFund,
    });
  }
  const rank: Record<MatchStrength, number> = { email: 0, entity: 1, name: 2 };
  return out.sort((a, b) => rank[a.strength] - rank[b.strength]);
}

/** Creating a new Person when an exact email match exists requires explicit confirmation. */
export function createNewBlocker(matches: SafeMatch[], confirmedNew: boolean): string | null {
  if (matches.some((m) => m.strength === "email") && !confirmedNew) {
    return "An investor with this email already exists. Use the existing record or confirm you are creating a separate person.";
  }
  return null;
}

/* ---------------- quick add ---------------- */

export type QuickAdd = { firstName: string; lastName: string; email: string; profileType: string; amountCents: number | null };
export function validateQuickAdd(q: { [K in keyof QuickAdd]?: QuickAdd[K] | undefined }): string[] {
  const e: string[] = [];
  if (!String(q.firstName ?? "").trim() || !String(q.lastName ?? "").trim()) e.push("Enter the investor's first and last name.");
  if (!isEmail(String(q.email ?? ""))) e.push("Enter a valid email address.");
  // Investor type and amount are optional at entry; type defaults to Individual and
  // the amount is required later, before agreements are prepared.
  if (q.profileType && !isProfileType(q.profileType)) e.push("Choose how they are investing.");
  if (q.amountCents != null && Number(q.amountCents) < 0) e.push("The investment amount can't be negative.");
  return e;
}

/**
 * Who may save a new investor before anyone has their email. Harmonious may for any
 * record; a fund manager only for an individual, so a helper or the manager's own team
 * can add the investor's email later (the invitation is sent then).
 */
export function canSaveWithoutEmail(isStaff: boolean, profileType: string | null | undefined) {
  return isStaff || !profileType || profileType === "individual";
}

export const PERSON_CONTACT_FIELDS = new Set(["email", "phone", "address_line1", "address_line2", "city", "region", "postal_code", "country", "mailing_address"]);
export const PROFILE_CONTACT_FIELDS = new Set(["phone", "address_line1", "address_line2", "city", "region", "postal_code", "country"]);

/** Ordinary contact corrections stay manager-owned after signing/funding, never across shared records or a login email. */
export function managerContactCorrectionAllowed(input: { field: string; exclusive: boolean; hasAccount?: boolean; profile?: boolean }): boolean {
  if (!input.exclusive) return false;
  if (!input.profile && input.field === "email" && input.hasAccount) return false;
  return (input.profile ? PROFILE_CONTACT_FIELDS : PERSON_CONTACT_FIELDS).has(input.field);
}

const PERSON_CONTACT_INPUTS = new Set(["email", "phone", "addressLine1", "addressLine2", "city", "region", "postalCode", "country", "mailingAddress"]);
const PROFILE_CONTACT_INPUTS = new Set(["phone", "addressLine1", "addressLine2", "city", "region", "postalCode", "country"]);
function onlyDefinedContactFields(value: unknown, allowed: Set<string>): boolean {
  if (value == null) return true;
  if (typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value as Record<string, unknown>).every(([key, field]) => field === undefined || allowed.has(key));
}

/** True only when a locked-save payload contains no protected or mixed edits. */
export function investorContactOnlyPayload(payload: unknown): boolean {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const value = payload as Record<string, unknown>;
  if (Object.keys(value).some((key) => !["onboardingId", "person", "profile"].includes(key))) return false;
  return onlyDefinedContactFields(value["person"], PERSON_CONTACT_INPUTS) && onlyDefinedContactFields(value["profile"], PROFILE_CONTACT_INPUTS);
}

/** A nine-digit tax ID by itself; the server separately proves that no number is on file. */
export function investorTaxIdOnlyPayload(payload: unknown): boolean {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const value = payload as Record<string, unknown>;
  if (Object.keys(value).some((key) => !["onboardingId", "preparerId", "taxId", "taxIdType"].includes(key))) return false;
  return typeof value["onboardingId"] === "string" && typeof value["taxId"] === "string" && /^\d{9}$/.test(value["taxId"]);
}

/**
 * A helper may add the investor's own email only while none is on file and no account
 * is linked, and never a helper's or contact's own address: the email decides who can
 * sign in as the investor. Returns the reason to refuse, or null when it may be saved.
 */
export function helperEmailBlocker(i: { next: string; current: string | null | undefined; hasAccount: boolean; helperEmails: (string | null | undefined)[] }): string | null {
  const next = normEmail(i.next);
  if (!next) return null;
  const current = normEmail(i.current);
  if (current && current === next) return null;
  if (current || i.hasAccount) return "The investor's email is already on file. Ask the fund manager to change it.";
  if (!isEmail(next)) return "Enter a valid email address.";
  if (i.helperEmails.some((e) => normEmail(e) === next)) return "That is a helper's own email. Enter the investor's own email so the invitation reaches them.";
  return null;
}

export function profileLabelFor(type: ProfileType, legalName: string | null, personName: string) {
  if (type === "individual") return personName;
  return legalName?.trim() || `${personName} · ${PROFILE_TYPE_LABELS[type]}`;
}

/* ---------------- record status (separate from readiness) ---------------- */

export type RecordStatus = "complete" | "missing_information" | "investor_confirmation_needed" | "conflict_detected" | "needs_harmonious_review";
export const RECORD_STATUS_LABELS: Record<RecordStatus, string> = {
  complete: "Complete", missing_information: "Missing information",
  investor_confirmation_needed: "Investor confirmation needed", conflict_detected: "Conflict detected",
  needs_harmonious_review: "Needs Harmonious review",
};

export function recordStatus(r: {
  hasEmail: boolean; hasName: boolean; hasProfile: boolean; hasAmount: boolean; hasAddress: boolean;
  entrySource: string; investorConfirmed: boolean; openConflicts: number; openReviews: number;
}): RecordStatus {
  if (r.openConflicts > 0) return "conflict_detected";
  if (r.openReviews > 0) return "needs_harmonious_review";
  if (!r.hasEmail || !r.hasName || !r.hasProfile || !r.hasAmount || !r.hasAddress) return "missing_information";
  if (r.entrySource !== "investor" && !r.investorConfirmed) return "investor_confirmation_needed";
  return "complete";
}

/* ---------------- conflicts ---------------- */

export function sameValue(a: unknown, b: unknown) {
  const n = (v: unknown) => (v == null || v === "" ? null : typeof v === "string" ? v.trim().toLowerCase() : JSON.stringify(v));
  return n(a) === n(b);
}

/**
 * Incoming values from a non-authoritative source (bulk/document/provider):
 * fill empty canonical fields; material differences become suggestions; never overwrite.
 */
export function planIncoming(current: Record<string, unknown>, incoming: Record<string, unknown>) {
  const fill: Record<string, unknown> = {};
  const conflicts: { field: string; current: unknown; proposed: unknown }[] = [];
  for (const [k, v] of Object.entries(incoming)) {
    if (v == null || v === "") continue;
    const cur = current[k];
    if (cur == null || cur === "") fill[k] = v;
    else if (!sameValue(cur, v)) conflicts.push({ field: k, current: cur, proposed: v });
  }
  return { fill, conflicts };
}

/* ---------------- bulk import ---------------- */

export const BULK_COLUMNS = ["first_name", "last_name", "email", "profile_type", "amount", "commitment", "phone", "entity_name", "address"] as const;
export type BulkRowInput = Partial<Record<(typeof BULK_COLUMNS)[number], string>>;
export type BulkClass = "create_new" | "match_existing" | "already_in_fund" | "needs_review" | "invalid";
export const BULK_CLASS_LABELS: Record<BulkClass, string> = {
  create_new: "Create new", match_existing: "Match existing", already_in_fund: "Already in Fund",
  needs_review: "Needs review", invalid: "Invalid",
};

export function parseCsv(text: string): BulkRowInput[] {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (!lines.length) return [];
  const split = (l: string) => {
    const out: string[] = []; let cur = ""; let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === "," && !q) { out.push(cur); cur = ""; }
      else cur += c;
    }
    out.push(cur); return out.map((s) => s.trim());
  };
  const header = split(lines[0]!).map((h) => h.toLowerCase().replace(/[\s-]+/g, "_"));
  return lines.slice(1).map((l) => {
    const cells = split(l); const row: BulkRowInput = {};
    header.forEach((h, i) => { if ((BULK_COLUMNS as readonly string[]).includes(h)) (row as any)[h] = cells[i] ?? ""; });
    return row;
  });
}

export function parseAmountCents(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

export type BulkPreviewRow = {
  index: number; input: BulkRowInput; cls: BulkClass; errors: string[];
  personId: string | null; conflicts: { field: string; current: unknown; proposed: unknown }[];
};

/**
 * Classify rows against existing people. Duplicate emails within the file,
 * multiple people sharing an email, and material differences need review.
 */
export function classifyBulk(rows: BulkRowInput[], people: (PersonCandidate & { phone?: string | null; address?: string | null })[]): BulkPreviewRow[] {
  const seen = new Map<string, number>();
  return rows.map((input, index) => {
    const errors = validateQuickAdd({
      firstName: input.first_name, lastName: input.last_name, email: input.email,
      profileType: (input.profile_type || "individual").toLowerCase(), amountCents: parseAmountCents(input.amount) ?? 0,
    });
    const email = normEmail(input.email);
    if (email) { if (seen.has(email)) errors.push(`Duplicate of row ${seen.get(email)! + 1} in this file.`); else seen.set(email, index); }
    if (errors.length) return { index, input, cls: "invalid", errors, personId: null, conflicts: [] };
    const matches = people.filter((p) => normEmail(p.email) === email);
    if (matches.length > 1) return { index, input, cls: "needs_review", errors: ["More than one existing person uses this email."], personId: null, conflicts: [] };
    const m = matches[0];
    if (!m) {
      // Canonical Person Resolution: a same-name Person under another email is a possible match, never "new".
      const r = resolvePerson({ firstName: input.first_name ?? null, lastName: input.last_name ?? null }, people.map((p) => ({ id: p.personId, email: p.email, firstName: p.firstName, lastName: p.lastName })));
      if (r.outcome !== "no_match") return { index, input, cls: "needs_review", errors: ["An existing person with the same legal name may be this investor. Harmonious will review before anything is created."], personId: null, conflicts: [] };
      return { index, input, cls: "create_new", errors: [], personId: null, conflicts: [] };
    }
    if (m.inFund) return { index, input, cls: "already_in_fund", errors: [], personId: m.personId, conflicts: [] };
    const { conflicts } = planIncoming(
      { legal_first_name: m.firstName, legal_last_name: m.lastName, address: m.address ?? null },
      { legal_first_name: input.first_name, legal_last_name: input.last_name, address: input.address },
    );
    return { index, input, cls: conflicts.length ? "needs_review" : "match_existing", errors: [], personId: m.personId, conflicts };
  });
}

export function bulkSummary(rows: BulkPreviewRow[]): Record<BulkClass, number> {
  const s: Record<BulkClass, number> = { create_new: 0, match_existing: 0, already_in_fund: 0, needs_review: 0, invalid: 0 };
  for (const r of rows) s[r.cls]++;
  return s;
}

/** Rows that commit on confirm. Review/invalid/already-in-fund rows never commit. */
export function committable(rows: BulkPreviewRow[]) { return rows.filter((r) => r.cls === "create_new" || r.cls === "match_existing"); }

/* ---------------- activity ---------------- */

export type ChangeRow = { field: string; source: string; subject_table: string; created_at: string; manager_visible: boolean; old_value?: unknown; new_value?: unknown };

const FIELD_ACTIVITY: Record<string, string> = {
  added_to_fund: "Added to Fund", invited: "Invited", onboarding_started: "Onboarding started",
  requested_amount_cents: "Investment amount changed", commitment_amount_cents: "Commitment changed",
  investment_profile_id: "Profile changed", investor_confirmed: "Information confirmed by Investor",
  removed_from_fund: "Removed from Fund", claimed: "Investor signed in and continued this record",
  document_received: "Document received",
};

export function activityLabel(c: ChangeRow): string {
  if (FIELD_ACTIVITY[c.field]) return FIELD_ACTIVITY[c.field]!;
  const who = entrySourceLabel(c.source);
  return c.source === "investor" ? "Information confirmed by Investor" : `Information updated by ${who}`;
}

/** Managers see labels only for manager-visible rows; no values, no internal detail. */
export function activityFor(changes: ChangeRow[], viewer: "staff" | "manager") {
  return changes
    .filter((c) => viewer === "staff" || c.manager_visible)
    .map((c) => ({
      at: c.created_at, label: activityLabel(c), source: entrySourceLabel(c.source),
      ...(viewer === "staff" ? { field: c.field, from: c.old_value ?? null, to: c.new_value ?? null } : {}),
    }));
}

/** Removal only disables the Fund relationship; closed investments need a different process. */
export function removalBlocker(stage: string, fundedCents: number): string | null {
  if (stage === "closed") return "A closed investment cannot be removed from the Fund here.";
  if (fundedCents > 0) return "Money has been received for this investment; Harmonious must handle it.";
  return null;
}

/* ---------------- roster presentation (pure) ---------------- */

/** Prepared = created by Harmonious/Fund Manager, nobody signed in yet. Grants no access and implies no investor confirmation. */
export type ClaimState = "prepared" | "claimed" | "investor_started";
export const CLAIM_STATE_LABELS: Record<ClaimState, string> = {
  prepared: "Prepared · not yet claimed", claimed: "Claimed by investor", investor_started: "Started by investor",
};
export function claimState(r: { hasAccount: boolean; entrySource: string | null | undefined }): ClaimState {
  if (!r.hasAccount) return "prepared";
  return r.entrySource && r.entrySource !== "investor" ? "claimed" : "investor_started";
}

export type RosterReadiness = "ready" | "needs_attention" | "in_progress" | "closed" | "unknown";
export const ROSTER_READINESS_LABELS: Record<RosterReadiness, string> = {
  ready: "Ready to Close", needs_attention: "Needs attention", in_progress: "In progress", closed: "Closed", unknown: "-",
};
type ReadinessRow = { onboardingId: string; closeReady: boolean; readiness?: { terminal?: string | null; completeCount?: number; requiredCount?: number; items?: { key: string; status: string }[] } | null };
export function rosterReadiness(r: ReadinessRow | undefined): RosterReadiness {
  if (!r) return "unknown";
  if (r.readiness?.terminal === "closed") return "closed";
  if (r.closeReady) return "ready";
  const items = r.readiness?.items ?? [];
  return items.some((i) => ["blocked", "needs_harmonious", "needs_fund_manager"].includes(i.status)) ? "needs_attention" : "in_progress";
}
/** Summary for the single Fund Investors roster: counts only canonical investments shown in the roster; invitations counted separately. */
export function fundInvestorsSummary(recordIds: string[], readiness: (ReadinessRow & { nextAction?: { owner?: string | null } | null })[], pendingInvitations: number) {
  const byId = new Map(readiness.map((r) => [r.onboardingId, r]));
  const s = { total: recordIds.length, invited: pendingInvitations, onboarding: 0, needsAttention: 0, needsInvestor: 0, needsHarmonious: 0, ready: 0, funded: 0, readyOrFunded: 0 };
  for (const id of recordIds) {
    const r = byId.get(id);
    const funded = Boolean(r?.readiness?.items?.some((i) => i.key === "funding" && i.status === "complete"));
    if (funded) s.funded++;
    const st = rosterReadiness(r);
    if (st === "ready") s.ready++;
    else if (st !== "closed") {
      s.onboarding++;
      if (st === "needs_attention") s.needsAttention++;
      const who = rosterOwner(r);
      if (who === "Investor") s.needsInvestor++;
      else if (who === "Harmonious") s.needsHarmonious++;
    }
    if (st === "ready" || funded) s.readyOrFunded++;
  }
  return s;
}

/** Who the next step is waiting on, in client wording. Never exposes the internal work item. */
export type RosterOwner = "Investor" | "Harmonious" | "Fund Manager" | "-";
export function rosterOwner(r: (ReadinessRow & { nextAction?: { owner?: string | null } | null }) | undefined): RosterOwner {
  const o = r?.nextAction?.owner;
  if (!r || r.closeReady || r.readiness?.terminal) return "-";
  if (o === "investor") return "Investor";
  if (o === "harmonious") return "Harmonious";
  if (o === "fund_manager" || o === "manager") return "Fund Manager";
  return "-";
}

/* ---------------- prepared-record claim (pure) ---------------- */

/**
 * Decide how a verified sign-in relates to records prepared before sign-in.
 * Never merges automatically: exactly one unclaimed candidate and no existing
 * Person of the user's own is the only case that links without a person.
 */
export type ClaimPlan = { kind: "none" } | { kind: "link"; personId: string } | { kind: "review"; candidateIds: string[] };
export function planClaim(input: { emailVerified: boolean; unclaimedCandidateIds: string[]; ownPersonId: string | null }): ClaimPlan {
  if (!input.emailVerified || input.unclaimedCandidateIds.length === 0) return { kind: "none" };
  if (input.ownPersonId || input.unclaimedCandidateIds.length > 1) return { kind: "review", candidateIds: [...input.unclaimedCandidateIds] };
  return { kind: "link", personId: input.unclaimedCandidateIds[0]! };
}

/**
 * May this email create an account because the fund team already recorded it on a live investment?
 * Exact email on an unclaimed, unmerged person with an investment that was not removed. The address
 * is still confirmed before anything is linked (planClaim), so this only opens the sign-up form.
 */
export function preparedInvestorMaySignUp(email: string, people: { id: string; email: string | null; userId: string | null; merged: boolean }[], livePersonIds: string[]): boolean {
  const wanted = email.trim().toLowerCase();
  if (!wanted) return false;
  const live = new Set(livePersonIds);
  return people.some((p) => !p.userId && !p.merged && String(p.email ?? "").trim().toLowerCase() === wanted && live.has(p.id));
}

/**
 * May this email create an account or pass the hold screen because they are listed as a
 * control person or authorized signer on a live investment? Grants no fund-wide or primary-investor role.
 */
export function relatedControlOrSignerMaySignUp(
  email: string,
  people: { id: string; email: string | null; merged: boolean }[],
  relationships: { personId: string; profileId: string; role: string; isAuthorizedSigner?: boolean | null; status: string; amendmentContractOnly?: boolean | null }[],
  liveProfileIds: string[],
): boolean {
  const wanted = email.trim().toLowerCase();
  if (!wanted) return false;
  const matchingPersonIds = new Set(
    people.filter((p) => !p.merged && String(p.email ?? "").trim().toLowerCase() === wanted).map((p) => p.id),
  );
  if (!matchingPersonIds.size) return false;
  const liveProfiles = new Set(liveProfileIds);
  return relationships.some((r) =>
    matchingPersonIds.has(r.personId)
    && liveProfiles.has(r.profileId)
    && r.status !== "removed"
    && !r.amendmentContractOnly
    && (r.role === "control_person" || r.role === "authorized_signer" || r.isAuthorizedSigner === true),
  );
}

/** Investor-facing wording while Harmonious resolves an ambiguous match. No candidate details. */
export const PENDING_MATCH_MESSAGE = {
  title: "We need to verify your existing investment record before you continue.",
  body: "Harmonious has been notified. You don't need to create another investment.",
} as const;

/* ---------------- paperwork contact & legal-name catch (pure) ---------------- */

/** Relationships a paperwork contact may have to the investor. */
export const PAPERWORK_CONTACT_RELATIONSHIPS = ["spouse", "family_member", "assistant", "advisor", "attorney", "other"] as const;
export type PaperworkContactRelationship = (typeof PAPERWORK_CONTACT_RELATIONSHIPS)[number];
export const PAPERWORK_CONTACT_LABELS: Record<PaperworkContactRelationship, string> = {
  spouse: "Spouse", family_member: "Family member", assistant: "Assistant", advisor: "Advisor", attorney: "Attorney", other: "Other",
};

export type PaperworkContactInput = { firstName?: string | null; lastName?: string | null; email?: string | null; relationship?: string | null };

/** A paperwork contact needs a name, a valid email and a known relationship. */
export function validPaperworkContact(c: PaperworkContactInput | null | undefined): string[] {
  if (!c) return [];
  const e: string[] = [];
  if (!String(c.firstName ?? "").trim() || !String(c.lastName ?? "").trim()) e.push("Enter the contact's first and last name.");
  if (!isEmail(String(c.email ?? ""))) e.push("Enter the contact's valid email address.");
  if (!PAPERWORK_CONTACT_RELATIONSHIPS.includes(String(c.relationship ?? "") as PaperworkContactRelationship)) e.push("Choose the contact's relationship to the investor.");
  return e;
}

/** Prefix-tolerant name match: "Kim" matches "Kimberly", never "Joe". */
function sameNameToken(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  return s.length >= 3 && l.startsWith(s);
}

/**
 * True when a chosen individual/joint investing profile carries a legal name
 * whose first name does not match the investor's, the spouse/helper mix-up
 * this catches (Kimberly added under a "Joe Girardi" profile). Entity, trust
 * and IRA profiles legitimately carry a different name.
 */
export function profileNameMismatch(input: { firstName?: string | null; lastName?: string | null; profileType?: string | null; profileLegalName?: string | null }): boolean {
  const type = String(input.profileType ?? "");
  if (type !== "individual" && type !== "joint") return false;
  const legal = String(input.profileLegalName ?? "").trim().toLowerCase();
  if (!legal) return false;
  const first = String(input.firstName ?? "").trim().toLowerCase();
  const last = String(input.lastName ?? "").trim().toLowerCase();
  if (!first && !last) return false;
  const tokens = legal.split(/[^a-z]+/).filter(Boolean);
  if (first) return !tokens.some((t) => sameNameToken(t, first));
  return !tokens.some((t) => t === last);
}

/** True for related-person rows that are paperwork contacts, not owners or signers. */
export function isPaperworkContactRole(role: string | null | undefined): boolean {
  return String(role ?? "").startsWith("paperwork_contact");
}

/** Display label for a related-person role; paperwork contacts show their relationship. */
export function relatedRoleLabel(role: string | null | undefined): string {
  const r = String(role ?? "");
  if (isPaperworkContactRole(r)) {
    const rel = r.split(":")[1] ?? "";
    const label = (PAPERWORK_CONTACT_LABELS as Record<string, string>)[rel];
    return label ? `Paperwork contact · ${label}` : "Paperwork contact";
  }
  return r.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** Roster filter boxes. Each box matches exactly the rows fundInvestorsSummary counts for it; invitations count under "investor". */
export type RosterFilter = "all" | "investor" | "harmonious" | "done";
export function rosterFilterMatches(filter: RosterFilter, r: (ReadinessRow & { nextAction?: { owner?: string | null } | null }) | undefined): boolean {
  if (filter === "all") return true;
  const st = rosterReadiness(r);
  const funded = Boolean(r?.readiness?.items?.some((i) => i.key === "funding" && i.status === "complete"));
  if (filter === "done") return st === "ready" || funded;
  if (st === "ready" || st === "closed") return false;
  return rosterOwner(r) === (filter === "investor" ? "Investor" : "Harmonious");
}
/**
 * The next-step words on a roster row. "No action needed" only when nothing is left;
 * an unfinished step with no owner is named so a stalled investment never looks done.
 */
export function rosterNextLabel(r: (ReadinessRow & { nextAction?: { label?: string | null } | null; readiness?: { stages?: { title: string; status: string }[] } | null }) | undefined): string {
  if (!r) return "-";
  if (r.nextAction?.label) return r.nextAction.label;
  if (r.closeReady || r.readiness?.terminal) return "No action needed";
  const open = (r.readiness?.stages ?? []).find((s) => s.status !== "complete" && s.status !== "not_applicable");
  return open ? `Needs follow-up: ${open.title} not finished` : "No action needed";
}
/** The same required-item totals shown on the investor detail page. Never count raw tracking items. */
export function rosterProgress(r: ReadinessRow | undefined): { done: number; total: number } | null {
  const readiness = r?.readiness;
  if (readiness?.completeCount == null || readiness.requiredCount == null) return null;
  return { done: readiness.completeCount, total: readiness.requiredCount };
}
