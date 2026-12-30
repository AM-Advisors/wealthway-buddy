import { typeForUnclearEntry } from "@/lib/investing-party-model";
import { investmentAmountCents } from "@/lib/investment-amounts";
import { emailConnects, literalEmailPattern } from "@/lib/account-connect-model";
import { onboardingSigningLabel } from "@/lib/investment-lifecycle";
import { isEntityProfile } from "./investor-perspective";
import { profileTaxIdType, type ProfileTaxIdType } from "./trust-tax-id";
/**
 * Canonical investor record entry & sync (server-only).
 * Writes only the canonical Person / Investment Profile / Investment records,
 * logs field-level provenance, routes non-authoritative values to reviewer
 * suggestions, and reconciles readiness after every canonical change.
 * Never touches KYC/KYB, tax, accreditation evidence, Drive, email or money.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  onboardingActor, assertOnboardingAccess, forbid, fundRosterViewer, investorDeskActor, launchedOffering, reconcileAfter, computeReadinessFor, linkPersonIfMissing,
  type OnboardingActor,
} from "@/lib/investor-onboarding.server";
import {
  type EntrySource, type ProfileType, type BulkPreviewRow, type PersonCandidate,
  canManageFundRecords, sanitizePatch, sourceFor, rankMatches, validateQuickAdd, isProfileType,
  dbProfileType, formProfileType, profileLabelFor, recordStatus, RECORD_STATUS_LABELS, claimState, CLAIM_STATE_LABELS, sameValue, isMaterial,
  parseCsv, classifyBulk, bulkSummary, committable, parseAmountCents, activityFor, removalBlocker, normEmail,
  planIncoming, PROFILE_TYPE_LABELS, planClaim, validPaperworkContact, profileNameMismatch, type PaperworkContactInput,
  canSaveWithoutEmail, helperEmailBlocker, isEmail, managerContactCorrectionAllowed, investorTaxIdOnlyPayload,
} from "@/lib/investor-record-model";
import { personCreationBlocker } from "@/lib/person-resolution";
import { findPersonCandidates, resolvePersonServer, withPersonCreationLock } from "@/lib/person-resolution.server";
import { cleanSecondaryEmail } from "@/lib/person-emails";
import { exclusiveRecord, investorEditWindow } from "@/lib/manager-edit-window.server";

const db = () => supabaseAdmin as any;
const nowIso = () => new Date().toISOString();

/**
 * Access for record edits. An assigned preparer acts only on that one investment,
 * only inside the edit window (before signing or funding), and only for profile
 * details and owners/signers - never amounts, notes, verification, signing or money.
 * The sole post-window exception is adding a missing tax ID by itself.
 */
async function recordAccess(userId: string, onboardingId: string, preparerId?: string | null, options: { allowMissingTaxId?: boolean } = {}) {
  if (!preparerId) return { ...(await assertOnboardingAccess(userId, onboardingId)), preparer: false, participant: null };
  const { activePreparer } = await import("@/lib/onboarding-participants.server");
  const p = await activePreparer(userId, preparerId, onboardingId);
  const { data: row } = await db().from("investor_onboardings").select("*").eq("id", onboardingId).maybeSingle();
  if (!row) fail("That investment was not found.");
  if (!options.allowMissingTaxId && !(await investorEditWindow(row, { allowAfterFunding: true }))) forbid("signing has started; the investor's details can no longer be changed by a preparer.");
  const actor: OnboardingActor = { userId: p.userId, isStaff: false, managedOfferingIds: [row.offering_id] };
  return { actor, row, role: "manager" as const, preparer: true, participant: p.participant as { email?: string | null } };
}
function fail(m: string): never { throw new Error(m); }
const TERMINAL = "(closed,declined,cancelled)";

async function fundActor(userId: string, offeringId: string) {
  const actor = await onboardingActor(userId);
  if (!canManageFundRecords(actor, offeringId)) forbid("you do not manage that fund.");
  return actor;
}

type Change = { offeringId: string | null; onboardingId: string | null; table: string; id: string; field: string; from: unknown; to: unknown; source: EntrySource; actor: string | null; managerVisible?: boolean };
async function logChanges(rows: Change[]) {
  if (!rows.length) return;
  await db().from("investor_record_changes").insert(rows.map((c) => ({
    offering_id: c.offeringId, onboarding_id: c.onboardingId, subject_table: c.table, subject_id: c.id, field: c.field,
    old_value: c.from ?? null, new_value: c.to ?? null, source: c.source, actor_user_id: c.actor,
    manager_visible: c.managerVisible ?? !["internal_notes", "date_of_birth"].includes(c.field),
  })));
}
async function onbEvent(onboardingId: string | null, offeringId: string, event: string, actor: OnboardingActor, detail: Record<string, unknown> = {}) {
  await db().from("investor_onboarding_events").insert({
    onboarding_id: onboardingId, offering_id: offeringId, event, detail, actor_user_id: actor.userId,
    actor_role: actor.isStaff ? "harmonious" : "manager",
  });
}

/* ---------------------------------------------------------------- search */

async function candidates(offeringId: string, q: { email?: string | null; name?: string | null; entityName?: string | null }): Promise<(PersonCandidate & { address?: string | null })[]> {
  // Candidate discovery is the canonical Person Resolution finder.
  const found = await findPersonCandidates({ email: q.email ?? null, fullName: q.name ?? null, entityName: q.entityName ?? null });
  return loadCandidates(found.map((c) => c.id), offeringId);
}

async function loadCandidates(personIds: string[], offeringId: string) {
  if (!personIds.length) return [];
  const [{ data: people }, { data: profiles }, { data: inFund }] = await Promise.all([
    db().from("persons").select("id, user_id, email, legal_first_name, legal_last_name, address_line1, city").in("id", personIds),
    db().from("investment_profiles").select("id, person_id, owner_user_id, profile_type, legal_name").in("person_id", personIds),
    db().from("investor_onboardings").select("person_id").eq("offering_id", offeringId).in("person_id", personIds).is("removed_at", null).not("stage", "in", TERMINAL),
  ]);
  const inSet = new Set((inFund ?? []).map((r: any) => r.person_id));
  return ((people ?? []) as any[]).map((p) => ({
    personId: p.id, email: p.email, firstName: p.legal_first_name, lastName: p.legal_last_name,
    address: [p.address_line1, p.city].filter(Boolean).join(", ") || null,
    profiles: ((profiles ?? []) as any[]).filter((pr) => pr.person_id === p.id).map((pr) => ({ id: pr.id, type: pr.profile_type, legalName: pr.legal_name })),
    inFund: inSet.has(p.id),
  }));
}

export async function searchInvestors(userId: string, input: { offeringId: string; email?: string | null; name?: string | null; entityName?: string | null }) {
  // Adding an investor: staff, this fund's managers, or a fund team member with "Manage investors".
  await investorDeskActor(userId, input.offeringId);
  return { matches: rankMatches(input, await candidates(input.offeringId, input)) };
}

/* ---------------------------------------------------------------- create */

export type PersonInput = {
  firstName?: string | undefined; middleName?: string | null; lastName?: string | undefined; preferredName?: string | null; email?: string | undefined;
  /** Copy-only contact address; never an invitation, login or access-granting address. */
  secondaryEmail?: string | null;
  phone?: string | null; dateOfBirth?: string | null; citizenship?: string | null;
  addressLine1?: string | null; addressLine2?: string | null; city?: string | null; region?: string | null; postalCode?: string | null; country?: string | null;
  mailingAddress?: Record<string, string> | null;
};
export type ProfileInput = { type: string; subType?: string | null; legalName?: string | null; details?: Record<string, unknown> };
export type InvestmentInput = {
  amountCents?: number | null; commitmentCents?: number | null; acceptedCents?: number | null; investmentDate?: string | null;
  unitCount?: number | null; sourceReferral?: string | null; managerNotes?: string | null; internalNotes?: string | null;
};
export type RelatedInput = { firstName: string; lastName: string; email?: string | null; role: string; ownershipPercent?: number | null; isSigner?: boolean; phone?: string | null; dateOfBirth?: string | null; ssn?: string | null };
export type RelatedPersonDetails = { email?: string | null; phone?: string | null; dateOfBirth?: string | null; ssn?: string | null; citizenship?: string | null; addressLine1?: string | null; addressLine2?: string | null; city?: string | null; region?: string | null; postalCode?: string | null; country?: string | null };

/**
 * Fills a related person's contact, birth date and SSN. The SSN is encrypted
 * through the canonical store (only last four readable). Non-staff fill blanks
 * only and never change a signed-in person's email; staff may correct.
 */
async function writeRelatedPersonDetails(personId: string, d: RelatedPersonDetails, actor: OnboardingActor, base: { offeringId: string; onboardingId: string; source: EntrySource }) {
  const { data: cur } = await db().from("persons").select("id, user_id, email, phone, date_of_birth, tax_id_last4, citizenship_country, address_line1, address_line2, city, region, postal_code, country").eq("id", personId).maybeSingle();
  if (!cur) fail("That person couldn't be found.");
  const changes: Change[] = []; const apply: Record<string, unknown> = {};
  const canSet = (current: unknown) => actor.isStaff || current == null || String(current).trim() === "";
  const email = d.email?.trim().toLowerCase();
  if (email && email !== cur.email) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("Enter a valid email.");
    if (cur.user_id && !actor.isStaff) forbid("this person signs in with their own email; ask Harmonious to change it.");
    if (!canSet(cur.email)) forbid("an email is already on file; ask Harmonious to change it.");
    apply["email"] = email;
  }
  const phone = d.phone?.trim();
  if (phone && phone !== cur.phone && canSet(cur.phone)) apply["phone"] = phone;
  // Citizenship and address: fill blanks; staff may correct. Every change is logged below.
  const extra: [keyof RelatedPersonDetails, string][] = [["citizenship", "citizenship_country"], ["addressLine1", "address_line1"], ["addressLine2", "address_line2"], ["city", "city"], ["region", "region"], ["postalCode", "postal_code"], ["country", "country"]];
  for (const [k, col] of extra) {
    const v = String(d[k] ?? "").trim().slice(0, 200);
    if (v && v !== (cur as any)[col] && canSet((cur as any)[col])) apply[col] = v;
  }
  const dob = d.dateOfBirth?.trim();
  if (dob && dob !== cur.date_of_birth) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || new Date(dob) > new Date()) fail("Enter a valid date of birth.");
    if (!canSet(cur.date_of_birth)) forbid("a date of birth is already on file; ask Harmonious to change it.");
    apply["date_of_birth"] = dob;
  }
  for (const [f, v] of Object.entries(apply)) changes.push({ ...base, table: "persons", id: personId, field: f, from: f === "date_of_birth" ? (cur.date_of_birth ? "on file" : null) : (cur as any)[f] ?? null, to: f === "date_of_birth" ? "on file" : v, actor: actor.userId });
  const ssn = String(d.ssn ?? "").replace(/\D/g, "");
  if (ssn) {
    if (ssn.length !== 9) fail("The SSN must be 9 digits.");
    if (!actor.isStaff && cur.tax_id_last4) forbid("an SSN is already on file; ask Harmonious to change it.");
    const { encryptTin } = await import("@/lib/irs-forms.server");
    const enc = await encryptTin(ssn);
    const { error } = await db().rpc("store_person_tax_id" as any, { _person: personId, _ciphertext: enc.ciphertext, _iv: enc.iv, _key_version: enc.keyVersion, _actor: actor.userId } as any);
    if (error) fail("The SSN couldn't be stored securely.");
    apply["tax_id_last4"] = ssn.slice(-4);
    changes.push({ ...base, table: "persons", id: personId, field: "tax_id", from: cur.tax_id_last4 ? `•••${cur.tax_id_last4}` : null, to: `•••${ssn.slice(-4)}`, actor: actor.userId });
  }
  if (Object.keys(apply).length) {
    const { error } = await db().from("persons").update({ ...apply, updated_at: nowIso() } as any).eq("id", personId);
    if (error) fail(error.message);
  }
  await logChanges(changes);
  return changes.length;
}
const RELATED_ROLES = new Set(["beneficial_owner", "control_person", "authorized_signer", "joint_owner", "trustee", "owner", "officer", "manager", "member"]);

function personRow(p: PersonInput, actor: OnboardingActor) {
  const raw = sanitizePatch({
    legal_first_name: p.firstName?.trim(), legal_middle_name: p.middleName ?? undefined, legal_last_name: p.lastName?.trim(),
    preferred_name: p.preferredName ?? undefined, email: p.email ? normEmail(p.email) : undefined,
    secondary_email: p.secondaryEmail ? normEmail(p.secondaryEmail) : undefined, phone: p.phone ?? undefined,
    citizenship_country: p.citizenship ?? undefined, address_line1: p.addressLine1 ?? undefined, address_line2: p.addressLine2 ?? undefined,
    city: p.city ?? undefined, region: p.region ?? undefined, postal_code: p.postalCode ?? undefined, country: p.country ?? undefined,
    mailing_address: p.mailingAddress ?? undefined,
    // Date of birth is Harmonious-only: fund managers never enter or see it.
    ...(p.dateOfBirth ? { date_of_birth: p.dateOfBirth } : {}),
  } as Record<string, unknown>, actor);
  return raw;
}

function investmentRow(i: InvestmentInput, actor: OnboardingActor) {
  return sanitizePatch({
    requested_amount_cents: i.amountCents ?? undefined, commitment_amount_cents: i.commitmentCents ?? undefined,
    accepted_amount_cents: i.acceptedCents ?? undefined, investment_date: i.investmentDate ?? undefined,
    unit_count: i.unitCount ?? undefined, source_referral: i.sourceReferral ?? undefined,
    manager_notes: i.managerNotes ?? undefined, internal_notes: i.internalNotes ?? undefined,
  } as Record<string, unknown>, actor);
}

export async function createInvestor(userId: string, input: {
  offeringId: string; personId?: string | null; profileId?: string | null; confirmedNew?: boolean;
  person: PersonInput; profile: ProfileInput; investment: InvestmentInput; related?: RelatedInput[]; source?: EntrySource;
  /** Kept for callers; saving a record never requires a launched fund (nothing is sent). Invites stay launch-gated. */
  allowPreLaunch?: boolean;
  /** Optional 9-digit SSN/ITIN/EIN; encrypted, only last 4 kept in plain. */
  taxId?: string | null;
  /** Spouse/assistant/advisor who completes the paperwork: the invitation goes to them, the investor stays the party. */
  contact?: PaperworkContactInput | null;
  /** Required to save when a chosen individual profile carries a different first name than the investor. */
  confirmedProfileMismatch?: boolean;
  /** Staff-only migration imports: save a record without an email (it cannot be invited until one is added). */
  allowMissingEmail?: boolean;
  /** Interactive add with no email yet: individuals only for fund managers (canSaveWithoutEmail). */
  withoutEmail?: boolean;
  /** Assistant or team member who fills in the details and may add the investor's email (interactive add only). */
  helper?: { fullName: string; email: string } | null;
}) {
  const actor = await investorDeskActor(userId, input.offeringId);
  const cleanedSecondary = cleanSecondaryEmail(input.person.email, input.person.secondaryEmail);
  if (!cleanedSecondary.ok) fail(cleanedSecondary.error);
  if (input.allowMissingEmail && !actor.isStaff) forbid("only staff can save an investor without an email.");
  if (input.taxId && !/^\d{9}$/.test(input.taxId)) fail("The SSN / Tax ID must be 9 digits.");
  const source: EntrySource = input.source ?? sourceFor(actor);
  const changes: Change[] = [];

  // 1. Person - reuse when chosen; otherwise search first and never silently merge.
  let person: any;
  if (input.personId) {
    const { data } = await db().from("persons").select("*").eq("id", input.personId).maybeSingle();
    if (!data) fail("That investor record was not found.");
    person = data;
  } else {
    // A paperwork contact's email satisfies the email requirement: the invitation goes to them.
    const errs = validateQuickAdd({ firstName: input.person.firstName, lastName: input.person.lastName, email: input.person.email || input.contact?.email || undefined, profileType: input.profile.type || undefined, amountCents: input.investment.amountCents ?? null });
    const noEmailOk = !String(input.person.email ?? "").trim() && !input.contact?.email
      && (Boolean(input.allowMissingEmail) || (Boolean(input.withoutEmail) && canSaveWithoutEmail(actor.isStaff, input.profile.type)));
    const blocking = noEmailOk ? errs.filter((e) => e !== "Enter a valid email address.") : errs;
    if (blocking.length) fail(blocking[0]!);
    // Canonical Person Resolution: email is a signal, not identity. Re-checked
    // inside the creation lock so concurrent saves can't both create.
    const signals = { email: input.person.email ?? null, firstName: input.person.firstName ?? null, lastName: input.person.lastName ?? null };
    const row = personRow(input.person, actor);
    person = await withPersonCreationLock(signals, async () => {
      const resolution = await resolvePersonServer(signals);
      const blocker = personCreationBlocker(resolution, Boolean(input.confirmedNew));
      if (blocker) fail(blocker);
      const { data, error } = await db().from("persons").insert({ ...row, user_id: null, entry_source: source, created_by: actor.userId, onboarding_state: "account_created" }).select("*").single();
      if (error) fail(error.message);
      return data;
    });
    changes.push(...Object.entries(row).map(([f, v]) => ({ offeringId: input.offeringId, onboardingId: null, table: "persons", id: person.id, field: f, from: null, to: v, source, actor: actor.userId })));
  }

  // An exact existing Person may gain a blank copy-only address, never a replacement.
  if (input.personId && cleanedSecondary.ok && cleanedSecondary.value) {
    const existingSecondary = cleanSecondaryEmail(person.email, cleanedSecondary.value);
    if (!existingSecondary.ok) fail(existingSecondary.error);
    if (existingSecondary.value && existingSecondary.value !== normEmail(person.email) && !person.secondary_email) {
      const { error } = await db().from("persons").update({ secondary_email: existingSecondary.value, updated_at: nowIso() }).eq("id", person.id);
      if (error) fail(error.message);
      changes.push({ offeringId: input.offeringId, onboardingId: null, table: "persons", id: person.id, field: "secondary_email", from: null, to: existingSecondary.value, source, actor: actor.userId });
      person.secondary_email = existingSecondary.value;
    }
  }

  // 2. Investment Profile - a Person may hold many; reuse only one that is theirs.
  if (!input.profile.type) input.profile.type = "individual";
  if (!isProfileType(input.profile.type) && !input.profileId) fail("Choose how they are investing.");
  let profileId = input.profileId ?? null;
  if (profileId) {
    const { data: pr } = await db().from("investment_profiles").select("id, person_id, owner_user_id, legal_name, profile_type").eq("id", profileId).maybeSingle();
    if (!pr || !(pr.person_id === person.id || (person.user_id && pr.owner_user_id === person.user_id))) forbid("that investment profile does not belong to this investor.");
    // Spouse/helper catch: an individual profile under a different first name needs an explicit confirmation.
    if (!input.confirmedProfileMismatch && profileNameMismatch({ firstName: person.legal_first_name, lastName: person.legal_last_name, profileType: formProfileType(pr.profile_type), profileLegalName: pr.legal_name })) {
      fail(`The investing profile is under "${pr.legal_name}" but the investor is ${`${person.legal_first_name ?? ""} ${person.legal_last_name ?? ""}`.trim()}. Confirm who is investing before saving.`);
    }
  } else {
    const type = input.profile.type as ProfileType;
    const personName = `${person.legal_first_name ?? ""} ${person.legal_last_name ?? ""}`.trim() || "Investor";
    const details = sanitizePatch((input.profile.details ?? {}) as Record<string, unknown>, actor);
    // An entry with no clear type (imports, quick adds) is typed from its name where the name says so, and always flagged for a person to confirm.
    const stored = dbProfileType(type, input.profile.subType);
    const unclear = stored === "other_entity" ? typeForUnclearEntry(input.profile.legalName ?? null) : null;
    const { data: pr, error } = await db().from("investment_profiles").insert({
      owner_user_id: person.user_id ?? null, person_id: person.id, profile_type: unclear?.profileType ?? stored, needs_type_confirmation: Boolean(unclear),
      display_label: profileLabelFor(type, input.profile.legalName ?? null, personName), legal_name: input.profile.legalName ?? (type === "individual" ? personName : null),
      details, status: "active", entry_source: source, created_by: actor.userId,
    }).select("id").single();
    if (error) fail(error.message);
    profileId = pr.id;
    changes.push({ offeringId: input.offeringId, onboardingId: null, table: "investment_profiles", id: pr.id, field: "profile_type", from: null, to: type, source, actor: actor.userId });
  }

  // 2b. Optional tax ID: encrypted through the canonical store; only last 4 kept readable.
  if (input.taxId) {
    const { encryptTin } = await import("@/lib/irs-forms.server");
    const enc = await encryptTin(input.taxId);
    const { error: te } = await db().rpc("store_profile_tax_id", { _profile: profileId, _ciphertext: enc.ciphertext, _iv: enc.iv, _key_version: enc.keyVersion, _actor: actor.userId } as any);
    if (te) fail("The tax number couldn't be stored securely.");
    const t = input.profile.type;
    const taxType = t === "entity" || t === "trust" ? "ein" : input.taxId.startsWith("9") ? "itin" : "ssn";
    await db().from("investment_profiles").update({ tax_id_type: taxType, tax_id_last4: input.taxId.slice(-4) } as any).eq("id", profileId);
    changes.push({ offeringId: input.offeringId, onboardingId: null, table: "investment_profiles", id: profileId!, field: "tax_id", from: null, to: `•••${input.taxId.slice(-4)}`, source, actor: actor.userId });
  }

  // 3. Investment - converge onto any open record instead of duplicating.
  const { data: dupe } = await db().from("investor_onboardings").select("id").eq("offering_id", input.offeringId).eq("investment_profile_id", profileId)
    .is("removed_at", null).not("stage", "in", TERMINAL).limit(1);
  if ((dupe ?? []).length) fail("This investing profile is already in this Fund.");

  const inv = investmentRow(input.investment, actor);
  let onboardingId: string | null = null;
  {
    // The investor already started this Fund, or was invited to it, without a profile: attach, don't duplicate.
    const openQ = db().from("investor_onboardings").select("id, person_id").eq("offering_id", input.offeringId)
      .is("investment_profile_id", null).is("removed_at", null).not("stage", "in", TERMINAL).limit(1);
    const { data: open } = person.user_id ? await openQ.or(`investor_user_id.eq.${person.user_id},person_id.eq.${person.id}`) : await openQ.eq("person_id", person.id);
    if ((open ?? [])[0]) {
      onboardingId = open[0].id;
      const { error } = await db().from("investor_onboardings").update({ investment_profile_id: profileId, ...(open[0].person_id ? {} : { person_id: person.id }), ...inv, last_activity_at: nowIso() }).eq("id", onboardingId);
      if (error) fail(error.message);
    }
  }
  const { data: invitation } = person.email
    ? await db().from("fund_invitations").select("id").eq("offering_id", input.offeringId).ilike("email", normEmail(person.email))
      .eq("invite_role", "investor").not("status", "in", "(revoked,cancelled,expired)").order("created_at", { ascending: false }).limit(1)
    : { data: [] as any[] };
  if (!onboardingId) {
    const { data: created, error } = await db().from("investor_onboardings").insert({
      offering_id: input.offeringId, investor_user_id: person.user_id ?? null, person_id: person.id, investment_profile_id: profileId,
      invitation_id: (invitation ?? [])[0]?.id ?? null, stage: "profile_selected", entry_source: source, created_by: actor.userId, ...inv,
    }).select("id").single();
    if (error) {
      if ((error as any).code === "23505") fail("This investing profile is already in this Fund.");
      fail(error.message);
    }
    onboardingId = created.id;
  }
  changes.push({ offeringId: input.offeringId, onboardingId, table: "investor_onboardings", id: onboardingId!, field: "added_to_fund", from: null, to: { profileId }, source, actor: actor.userId });
  changes.push(...Object.entries(inv).map(([f, v]) => ({ offeringId: input.offeringId, onboardingId, table: "investor_onboardings", id: onboardingId!, field: f, from: null, to: v, source, actor: actor.userId })));
  for (const c of changes) if (!c.onboardingId) c.onboardingId = onboardingId;

  // 3b. Paperwork contact: the invitation goes to the contact's email; the investor remains the investing party.
  if (input.contact) {
    const errs = validPaperworkContact(input.contact);
    if (errs.length) fail(errs[0]!);
    const investorName = `${person.legal_first_name ?? ""} ${person.legal_last_name ?? ""}`.trim() || null;
    const { data: cInv, error: cErr } = await db().from("fund_invitations").insert({
      offering_id: input.offeringId, email: normEmail(input.contact.email!), invited_name: investorName, invited_by: actor.userId,
      token: crypto.randomUUID().replace(/-/g, ""), expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      status: "pending", onboarding_status: "invited", intended_amount_cents: input.investment.amountCents ?? null,
      invitation_source: `${actor.isStaff ? "harmonious" : "manager"}:paperwork_contact`, invite_role: "investor", role: "investor",
    }).select("id").single();
    if (cErr) fail(cErr.message);
    // The explicit contact invitation wins over any invitation auto-matched by the investor's own email.
    const { error: linkErr } = await db().from("investor_onboardings").update({ invitation_id: cInv.id }).eq("id", onboardingId);
    if (linkErr) fail(linkErr.message);
    const { addRelatedPerson } = await import("@/lib/related-person.server");
    await addRelatedPerson({ profileId: profileId!, offeringId: input.offeringId, firstName: input.contact.firstName!.trim(), lastName: input.contact.lastName!.trim(), email: input.contact.email ?? null, role: `paperwork_contact:${input.contact.relationship}`, isSigner: false, actorUserId: actor.userId, entrySource: source });
    changes.push({ offeringId: input.offeringId, onboardingId, table: "fund_invitations", id: cInv.id, field: "paperwork_contact", from: null, to: { email: normEmail(input.contact.email!), relationship: input.contact.relationship }, source, actor: actor.userId });
  }

  // 4. Related parties become their own (unclaimed) People on the profile.
  for (const r of input.related ?? []) {
    if (!RELATED_ROLES.has(r.role) || !r.firstName?.trim() || !r.lastName?.trim()) continue;
    // Safe matching: a possible existing Person opens a Harmonious review; never auto-merge.
    const { addRelatedPerson } = await import("@/lib/related-person.server");
    await addRelatedPerson({ profileId: profileId!, offeringId: input.offeringId, firstName: r.firstName, lastName: r.lastName, email: r.email ?? null, role: r.role, ownershipPercent: r.ownershipPercent ?? null, isSigner: r.isSigner, actorUserId: actor.userId, entrySource: source });
    changes.push({ offeringId: input.offeringId, onboardingId, table: "investment_profile_relationships", id: profileId!, field: `related:${r.role}`, from: null, to: `${r.firstName} ${r.lastName}`, source, actor: actor.userId });
  }

  await logChanges(changes);
  await onbEvent(onboardingId, input.offeringId, "investor_record_created", actor, { source });
  { const { ensureMinimumSideLetter } = await import("@/lib/side-letter-fee.server"); await ensureMinimumSideLetter(onboardingId!, actor.userId).catch((e) => console.error("[investor-record] side letter", (e as Error).message)); }
  await reconcileAfter([onboardingId], { actorUserId: actor.userId, trigger: "manual_investor_entry" });
  const connect = await import("@/lib/account-connect.server");
  if (input.taxId && profileId) await connect.recordProfileTin(profileId, input.taxId, { offeringId: input.offeringId, onboardingId }).catch((e) => console.error("[investor-record] tax ID match skipped", (e as Error).message));
  if (!person.user_id && person.email) await connect.connectEmail(person.email);
  // A check they already finished from the fund's verification link links itself (unambiguous matches only).
  if (input.source !== "provider") { const { autoLinkFundSessions } = await import("@/lib/fund-verification-link.server"); await autoLinkFundSessions(input.offeringId, { onlyOnboardingId: onboardingId!, actorUserId: actor.userId }); }
  return { onboardingId: onboardingId!, personId: person.id as string, profileId: profileId! };
}

/* ---------------------------------------------------------------- update */

/** Interactive manual addition only; imports continue to use createInvestor without email. */
export async function createInvestorAndInvite(userId: string, input: Parameters<typeof createInvestor>[1]) {
  const actor = await investorDeskActor(userId, input.offeringId);
  // Helpers are named by the fund manager from the investor's record, not by fund team members.
  if (actor.viaTeam && input.helper?.email?.trim()) forbid("only the fund manager can name a helper for an investor.");
  const saved = await createInvestor(userId, input);
  // A helper is invited by their own email to fill in details, including the investor's email.
  let helperInvited: boolean | null = null;
  if (input.helper?.email?.trim()) {
    try {
      const pp = await import("@/lib/onboarding-participants.server");
      helperInvited = (await pp.assignParticipant(userId, { onboardingId: saved.onboardingId, role: "preparer", fullName: input.helper.fullName, email: input.helper.email })).emailSent;
    } catch (e) {
      console.error("[investor-record] helper not assigned", (e as Error).message);
      helperInvited = false;
    }
  }
  if (actor.isStaff) return { ...saved, emailSent: null, helperInvited };

  // The investor record is already saved. A failed send must not encourage another creation.
  try {
    const engine = await import("@/lib/investor-onboarding.server");
    const { data: row, error } = await db().from("investor_onboardings")
      .select("invitation_id, person_id").eq("id", saved.onboardingId).maybeSingle();
    if (error || !row) return { ...saved, emailSent: false, helperInvited };
    if (!row.invitation_id) {
      const { data: who } = row.person_id ? await db().from("persons").select("email").eq("id", row.person_id).maybeSingle() : { data: null };
      // No email yet: nothing to send. The invitation goes out when the email is added.
      if (!String(who?.email ?? "").trim()) return { ...saved, emailSent: null, helperInvited };
    }
    if (!row.invitation_id) await engine.createPersonalLink(userId, saved.onboardingId);
    else {
      const { data: inv } = await db().from("fund_invitations").select("status, expires_at, offering_id")
        .eq("id", row.invitation_id).maybeSingle();
      if (!inv || inv.offering_id !== input.offeringId || !["pending", "accepted"].includes(inv.status)
        || (inv.expires_at && inv.expires_at < nowIso())) return { ...saved, emailSent: false, helperInvited };
    }
    const result = await engine.sendPersonalLink(userId, saved.onboardingId);
    return { ...saved, emailSent: result.emailSent, helperInvited };
  } catch {
    return { ...saved, emailSent: false, helperInvited };
  }
}

/* ---------------------------------------------------------------- invited */

/**
 * Every investor invitation lists the investor on the fund roster right away: one canonical
 * investment (status "Invited / not started") tied to the invitation. Reuses an open investment
 * already in this fund, never guesses between people sharing an email, and never sends email.
 * Callers authorize the invite first; failures here never undo a saved invitation.
 */
export async function ensureInvitedInvestment(input: {
  actor: { userId: string; isStaff: boolean };
  offeringId: string; email: string; name?: string | null; amountCents?: number | null;
  /** Onboarding invitation (/onboard/<token>) to attach; fund-access grants pass null. */
  invitationId?: string | null;
  /** Login created or found for a fund-access invitation. */
  knownUserId?: string | null;
}): Promise<{ onboardingId: string | null; created: boolean }> {
  const { planInvitedInvestment, splitInvitedName } = await import("@/lib/invited-investment-model");
  const email = normEmail(input.email);
  if (!email) return { onboardingId: null, created: false };
  const source: EntrySource = input.actor.isStaff ? "harmonious" : "fund_manager";
  const locate = async () => {
    const { data: people } = await db().from("persons").select("id, user_id").is("merged_into_person_id", null).ilike("email", email).limit(5);
    const candidates = ((people ?? []) as any[]).map((p) => ({ id: p.id as string, userId: (p.user_id as string | null) ?? null }));
    const { data: own } = input.knownUserId ? await db().from("persons").select("id").eq("user_id", input.knownUserId).is("merged_into_person_id", null).limit(1) : { data: [] as any[] };
    const ownPersonId = ((own ?? []) as any[])[0]?.id ?? null;
    const personIds = [...new Set([...candidates.map((c) => c.id), ...(ownPersonId ? [ownPersonId] : [])])];
    const userIds = [...new Set([...candidates.map((c) => c.userId).filter(Boolean), ...(input.knownUserId ? [input.knownUserId] : [])])] as string[];
    const ors = [personIds.length ? `person_id.in.(${personIds.join(",")})` : null, userIds.length ? `investor_user_id.in.(${userIds.join(",")})` : null].filter(Boolean).join(",");
    const { data: open } = ors
      ? await db().from("investor_onboardings").select("id, invitation_id").eq("offering_id", input.offeringId).is("removed_at", null).not("stage", "in", TERMINAL).or(ors).order("created_at", { ascending: true }).limit(5)
      : { data: [] as any[] };
    return planInvitedInvestment({
      open: ((open ?? []) as any[]).map((o) => ({ id: o.id as string, invitationId: (o.invitation_id as string | null) ?? null })),
      candidates, knownUserId: input.knownUserId ?? null, ownPersonId, hasOnboardingInvitation: Boolean(input.invitationId),
    });
  };
  const attach = async (onboardingId: string) => {
    const { data } = await db().from("investor_onboardings").update({ invitation_id: input.invitationId }).eq("id", onboardingId).is("invitation_id", null).select("id");
    if ((data ?? []).length) await logChanges([{ offeringId: input.offeringId, onboardingId, table: "investor_onboardings", id: onboardingId, field: "invitation_id", from: null, to: input.invitationId, source, actor: input.actor.userId }]);
  };

  let plan = await locate();
  if (plan.kind === "existing") {
    if (plan.attachInvitation) await attach(plan.onboardingId);
    return { onboardingId: plan.onboardingId, created: false };
  }
  if (plan.kind === "ambiguous") return { onboardingId: null, created: false };

  const { firstName, lastName } = splitInvitedName(input.name);
  return withPersonCreationLock({ email, firstName, lastName }, async () => {
    // Re-check inside the lock so two invites for the same email never create two people.
    plan = await locate();
    if (plan.kind === "existing") {
      if (plan.attachInvitation) await attach(plan.onboardingId);
      return { onboardingId: plan.onboardingId, created: false };
    }
    if (plan.kind === "ambiguous") return { onboardingId: null, created: false };
    const changes: Change[] = [];
    let personId = plan.personId;
    if (plan.createPerson) {
      const row = sanitizePatch({ legal_first_name: firstName ?? undefined, legal_last_name: lastName ?? undefined, email } as Record<string, unknown>, input.actor as OnboardingActor);
      const { data: p, error } = await db().from("persons").insert({ ...row, user_id: null, entry_source: source, created_by: input.actor.userId, onboarding_state: "account_created" }).select("id").single();
      if (error) fail(error.message);
      personId = p.id;
      changes.push(...Object.entries(row).map(([f, v]) => ({ offeringId: input.offeringId, onboardingId: null, table: "persons", id: p.id as string, field: f, from: null, to: v, source, actor: input.actor.userId })));
    }
    const { data: created, error } = await db().from("investor_onboardings").insert({
      offering_id: input.offeringId, person_id: personId, investor_user_id: plan.investorUserId, investment_profile_id: null,
      invitation_id: input.invitationId ?? null, stage: "started", entry_source: source, created_by: input.actor.userId,
      requested_amount_cents: input.amountCents && input.amountCents > 0 ? input.amountCents : null,
    }).select("id").single();
    if (error) {
      if ((error as any).code === "23505") {
        const again = await locate();
        return { onboardingId: again.kind === "existing" ? again.onboardingId : null, created: false };
      }
      fail(error.message);
    }
    const onboardingId = created.id as string;
    for (const c of changes) c.onboardingId = onboardingId;
    changes.push({ offeringId: input.offeringId, onboardingId, table: "investor_onboardings", id: onboardingId, field: "added_to_fund", from: null, to: { via: "invitation", invitationId: input.invitationId ?? null }, source, actor: input.actor.userId });
    await logChanges(changes);
    await onbEvent(onboardingId, input.offeringId, "investor_record_created", input.actor as OnboardingActor, { source, via: "invitation" });
    await reconcileAfter([onboardingId], { actorUserId: input.actor.userId, trigger: "investor_invited" });
    { const { autoLinkFundSessions } = await import("@/lib/fund-verification-link.server"); await autoLinkFundSessions(input.offeringId, { onlyOnboardingId: onboardingId, actorUserId: input.actor.userId }); }
    return { onboardingId, created: true };
  });
}

const PERSON_FIELDS = ["legal_first_name", "legal_middle_name", "legal_last_name", "preferred_name", "email", "phone", "date_of_birth", "citizenship_country", "address_line1", "address_line2", "city", "region", "postal_code", "country", "mailing_address"];
/** The filled-in, allowed fields for a brand-new person; blanks are left out. */
export function newPersonFields(patch: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(patch).filter(([f, v]) => PERSON_FIELDS.includes(f) && v !== undefined && v !== null && String(v).trim() !== ""));
}
const ADDRESS_FIELDS = new Set(["address_line1", "address_line2", "city", "region", "postal_code", "country"]);

/**
 * Apply edits. Harmonious edits apply directly. A Fund Manager's edits apply
 * directly before signing/capital sending; shared records and security contacts
 * retain review. Later changes become reviewer suggestions.
 */
export async function updateInvestorRecord(userId: string, input: {
  /** Internal transfer preparation: proposed personal edits must never change a shared identity or login. */
  personReviewOnly?: boolean;
  onboardingId: string; person?: PersonInput; profile?: { legalName?: string | null; details?: Record<string, unknown>; phone?: string | null; addressLine1?: string | null; addressLine2?: string | null; city?: string | null; region?: string | null; postalCode?: string | null; country?: string | null }; investment?: InvestmentInput; taxId?: string | null; taxIdType?: ProfileTaxIdType; changeTaxIdType?: boolean; taxIdTypeReason?: string | null;
  preparerId?: string | null;
  /** Why an amount changed; required from Harmonious once the investor has signed or sent money. */
  reason?: string | null;
}) {
  const taxOnly = investorTaxIdOnlyPayload(input);
  const { actor, row, role, preparer, participant } = await recordAccess(userId, input.onboardingId, input.preparerId, { allowMissingTaxId: taxOnly });
  if (role === "investor") forbid("use Confirm Your Information to update your own details.");
  if (row.removed_at) fail("This investor has been removed from the Fund.");
  if (preparer) {
    // Preparers supply details only: never amounts or notes. They may add the investor's
    // own email only while none is on file (helperEmailBlocker); they never change one.
    delete (input as any).investment;
    if (input.person && input.person.email !== undefined) {
      if (!String(input.person.email ?? "").trim()) delete (input.person as any).email;
      else {
        const { data: who } = row.person_id ? await db().from("persons").select("email, user_id").eq("id", row.person_id).maybeSingle() : { data: null };
        const { data: helpers } = await db().from("onboarding_participants").select("email").eq("onboarding_id", row.id).neq("status", "removed");
        const blocker = helperEmailBlocker({ next: String(input.person.email), current: who?.email ?? null, hasAccount: Boolean(who?.user_id || row.investor_user_id), helperEmails: [participant?.email, ...((helpers ?? []) as any[]).map((h) => h.email)] });
        if (blocker) fail(blocker);
      }
    }
  }
  const source: EntrySource = preparer ? "preparer" : sourceFor(actor);
  const changes: Change[] = []; let suggested = 0; let firstEmailAdded = false; let agreementRequestOut = false;
  const direct = actor.isStaff || await investorEditWindow(row);
  const personExclusive = actor.isStaff || await exclusiveRecord(row, "person_id");
  const profileExclusive = actor.isStaff || await exclusiveRecord(row, "investment_profile_id");
  const personDirect = actor.isStaff || (direct && personExclusive);
  const profileDirect = actor.isStaff || (direct && profileExclusive);
  const suggest = async (table: string, id: string, field: string, from: unknown, to: unknown) => {
    const { error } = await db().from("investor_record_suggestions").insert({ offering_id: row.offering_id, onboarding_id: row.id, subject_table: table, subject_id: id, field, current_value: from ?? null, proposed_value: to, source, proposed_by: actor.userId });
    if (error) fail(error.message);
    suggested++;
  };

  // An investment with no person yet: never drop what was entered. Connect the signed-in
  // investor's own record, or create the canonical record from the saved details.
  if (input.person && !row.person_id) {
    if (row.investor_user_id) await linkPersonIfMissing(row);
    if (!row.person_id) {
      if (!direct) forbid("this investor has signed or funded; ask Harmonious to add their details.");
      const fields = newPersonFields(personRow(input.person, actor));
      if (!fields["legal_first_name"] || !fields["legal_last_name"]) fail("Add the investor's legal first and last name to save their details.");
      const signals = { email: (fields["email"] as string | undefined) ?? null, firstName: String(fields["legal_first_name"]), lastName: String(fields["legal_last_name"]) };
      const made = await withPersonCreationLock(signals, async () => {
        const blocker = personCreationBlocker(await resolvePersonServer(signals), false);
        if (blocker) fail(blocker);
        const { data, error } = await db().from("persons").insert({ ...fields, user_id: null, entry_source: source, created_by: actor.userId, onboarding_state: "account_created" }).select("id").single();
        if (error) fail(error.message);
        return data;
      });
      const { data: linked, error: linkError } = await db().from("investor_onboardings").update({ person_id: made.id, updated_at: nowIso() }).eq("id", row.id).is("person_id", null).select("id");
      if (linkError || !(linked ?? []).length) fail("The investor's details were saved but could not be connected to this investment. Please try again.");
      row.person_id = made.id;
      changes.push(...Object.entries(fields).map(([f, v]) => ({ offeringId: row.offering_id, onboardingId: row.id, table: "persons", id: made.id as string, field: f, from: null, to: v, source, actor: actor.userId })));
      changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investor_onboardings", id: row.id, field: "person_id", from: null, to: made.id, source, actor: actor.userId });
      if (fields["email"]) await (await import("@/lib/account-connect.server")).connectEmail(String(fields["email"]));
    }
  }

  if (input.person && row.person_id) {
    const { data: cur } = await db().from("persons").select("*").eq("id", row.person_id).maybeSingle();
    const patch = personRow(input.person, actor);
    const apply: Record<string, unknown> = {};
    for (const [f, v] of Object.entries(patch)) {
      if (!PERSON_FIELDS.includes(f) || sameValue(cur?.[f], v)) continue;
      if (f === "email" && !isEmail(String(v))) fail("Enter a valid email address.");
      const contactCorrection = managerContactCorrectionAllowed({ field: f, exclusive: personExclusive, hasAccount: Boolean(cur?.user_id) });
      if (input.personReviewOnly || !actor.isStaff && !personDirect && !contactCorrection || !actor.isStaff && f === "email" && cur?.user_id) {
        await suggest("persons", row.person_id, f, cur?.[f], v);
        continue;
      }
      apply[f] = v;
      changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "persons", id: row.person_id, field: f, from: cur?.[f] ?? null, to: v, source, actor: actor.userId });
    }
    const hadEmail = Boolean(String(cur?.email ?? "").trim()) || Boolean(cur?.user_id);
    if (apply["email"]) {
      const { correctionConflicts } = await import("@/lib/email-correction.server");
      const conflict = await correctionConflicts(db(), { userId: cur?.user_id ?? null, personIds: [row.person_id] }, String(apply["email"]));
      if (conflict.otherLogin || conflict.otherPerson) fail("Another person or login already uses that email. Ask Harmonious to review the records instead of merging them.");
    }
    if (Object.keys(apply).length) {
      const { error } = await db().from("persons").update({ ...apply, updated_at: nowIso() }).eq("id", row.person_id);
      if (error) fail(error.message);
      if (apply["email"] && !cur?.user_id) await (await import("@/lib/account-connect.server")).connectEmail(String(apply["email"]));
      // First email on an investor nobody could invite yet: a helper or the fund manager's team
      // added it, so the investor's own invitation goes out right away (Harmonious sends manually).
      firstEmailAdded = Boolean(apply["email"]) && !hadEmail && !row.investor_user_id && !row.invitation_id && !actor.isStaff;
    }
  }

  if (input.profile && row.investment_profile_id) {
    const { data: cur } = await db().from("investment_profiles").select("legal_name, display_label, details, status, phone, address_line1, address_line2, city, region, postal_code, country").eq("id", row.investment_profile_id).maybeSingle();
    if (cur?.status === "locked") fail("This investing profile is locked.");
    const apply: Record<string, unknown> = {};
    const pp = input.profile as Record<string, unknown>;
    for (const [k, col] of [["phone", "phone"], ["addressLine1", "address_line1"], ["addressLine2", "address_line2"], ["city", "city"], ["region", "region"], ["postalCode", "postal_code"], ["country", "country"]] as const) {
      if (pp[k] === undefined) continue;
      const v = String(pp[k] ?? "").trim().slice(0, 200) || null;
      if (sameValue((cur as any)?.[col] ?? null, v)) continue;
      apply[col] = v;
      changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investment_profiles", id: row.investment_profile_id, field: col, from: (cur as any)?.[col] ?? null, to: v, source, actor: actor.userId });
    }
    if (input.profile.legalName !== undefined && !sameValue(cur?.legal_name, input.profile.legalName)) {
      apply['legal_name'] = input.profile.legalName;
      changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investment_profiles", id: row.investment_profile_id, field: "legal_name", from: cur?.legal_name ?? null, to: input.profile.legalName, source, actor: actor.userId });
    }
    if (input.profile.legalName?.trim() && !sameValue(cur?.display_label, input.profile.legalName.trim())) {
      apply['display_label'] = input.profile.legalName.trim();
      changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investment_profiles", id: row.investment_profile_id, field: "display_label", from: cur?.display_label ?? null, to: input.profile.legalName.trim(), source, actor: actor.userId });
    }
    if (input.profile.details) {
      const next = { ...(cur?.details ?? {}), ...sanitizePatch(input.profile.details, actor) };
      if (!sameValue(cur?.details ?? {}, next)) {
        apply['details'] = next;
        changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investment_profiles", id: row.investment_profile_id, field: "details", from: cur?.details ?? {}, to: next, source, actor: actor.userId });
      }
    }
    const directApply: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(apply)) {
      const contactCorrection = managerContactCorrectionAllowed({ field, exclusive: profileExclusive, profile: true });
      if (actor.isStaff || profileDirect || contactCorrection) directApply[field] = value;
      else await suggest("investment_profiles", row.investment_profile_id, field, cur?.[field], value);
    }
    for (let i = changes.length - 1; i >= 0; i--) {
      const change = changes[i];
      if (change?.table === "investment_profiles" && !(change.field in directApply)) changes.splice(i, 1);
    }
    if (Object.keys(directApply).length) {
      const { error } = await db().from("investment_profiles").update({ ...directApply, updated_at: nowIso() }).eq("id", row.investment_profile_id);
      if (error) fail(error.message);
    }
  }

  // Tax ID: encrypted through the canonical store; only the last four stay readable.
  // A manager or preparer may add a missing number by itself; replacements stay protected.
  const tin = String(input.taxId ?? "").replace(/\D/g, "");
  if (tin && row.investment_profile_id) {
    if (tin.length !== 9) fail("The tax ID must be 9 digits.");
    const { data: pr } = await db().from("investment_profiles").select("profile_type, tax_id_type, tax_id_last4").eq("id", row.investment_profile_id).maybeSingle();
    if (!pr) fail("The investing profile was not found.");
    if (!profileDirect && pr.tax_id_last4) forbid("a tax ID is already on file; ask Harmonious to change it.");
    if (!profileDirect && !taxOnly) forbid("this investor has signed, funded, or shares this profile; ask Harmonious to update the tax ID.");
    const unlock = Boolean(input.changeTaxIdType && actor.isStaff);
    if (input.changeTaxIdType && !actor.isStaff) forbid("only Harmonious can change a trust's tax ID type.");
    if (unlock && !String(input.taxIdTypeReason ?? "").trim()) fail("Give a reason for changing the tax ID type.");
    const taxType = profileTaxIdType(pr.profile_type, input.taxIdType, pr.tax_id_type, tin, { locked: Boolean(pr.tax_id_last4) && !unlock });
    const { encryptTin } = await import("@/lib/irs-forms.server");
    const enc = await encryptTin(tin);
    const { error: te } = await db().rpc("store_profile_tax_id", { _profile: row.investment_profile_id, _ciphertext: enc.ciphertext, _iv: enc.iv, _key_version: enc.keyVersion, _actor: actor.userId } as any);
    if (te) fail("The tax number couldn't be stored securely.");
    const { error: typeError } = await db().from("investment_profiles").update({ tax_id_type: taxType, tax_id_last4: tin.slice(-4) } as any).eq("id", row.investment_profile_id);
    if (typeError) fail("The tax-ID type couldn't be saved. Please try again.");
    if (pr.tax_id_type !== taxType) changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investment_profiles", id: row.investment_profile_id, field: "tax_id_type", from: pr.tax_id_type ?? null, to: taxType, source, actor: actor.userId });
    if (unlock && pr.tax_id_type !== taxType) changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investment_profiles", id: row.investment_profile_id, field: "tax_id_type_change_reason", from: null, to: String(input.taxIdTypeReason).trim().slice(0, 500), source, actor: actor.userId });
    changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investment_profiles", id: row.investment_profile_id, field: "tax_id", from: pr?.tax_id_last4 ? `•••${pr.tax_id_last4}` : null, to: `•••${tin.slice(-4)}`, source, actor: actor.userId });
    await (await import("@/lib/account-connect.server")).recordProfileTin(row.investment_profile_id, tin, { offeringId: row.offering_id, onboardingId: row.id }).catch((e) => console.error("[investor-record] tax ID match skipped", (e as Error).message));
  }

  // Trust files under its trustees' SSNs: record the choice without retyping a number; each trustee's SSN lives on their own row.
  if (!tin && input.taxIdType === "ssn" && row.investment_profile_id) {
    if (!profileDirect) forbid("this investor has signed or funded; ask Harmonious to update the tax ID.");
    const { data: pr } = await db().from("investment_profiles").select("profile_type, tax_id_type, tax_id_last4").eq("id", row.investment_profile_id).maybeSingle();
    if (!pr || pr.profile_type !== "trust") fail("Only a trust can use its trustees' SSNs.");
    if (pr.tax_id_type !== "ssn") {
      const unlock = Boolean(input.changeTaxIdType && actor.isStaff);
      if (input.changeTaxIdType && !actor.isStaff) forbid("only Harmonious can change a trust's tax ID type.");
      if (pr.tax_id_last4 && !unlock) fail("This trust's tax ID type is locked. Ask Harmonious to change it.");
      if (unlock && !String(input.taxIdTypeReason ?? "").trim()) fail("Give a reason for changing the tax ID type.");
      const { error: e } = await db().from("investment_profiles").update({ tax_id_type: "ssn" } as any).eq("id", row.investment_profile_id);
      if (e) fail("The tax-ID type couldn't be saved. Please try again.");
      changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investment_profiles", id: row.investment_profile_id, field: "tax_id_type", from: pr.tax_id_type ?? null, to: "ssn", source, actor: actor.userId });
      if (unlock) changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investment_profiles", id: row.investment_profile_id, field: "tax_id_type_change_reason", from: null, to: String(input.taxIdTypeReason).trim().slice(0, 500), source, actor: actor.userId });
    }
  }

  if (input.investment) {
    if (["closed", "declined", "cancelled"].includes(String(row.stage))) fail("This investment can no longer be changed.");
    const patch = investmentRow(input.investment, actor);
    // Accepted amount follows the existing acceptance workflow once accepted.
    if (row.accepted_at) delete (patch as any).accepted_amount_cents;
    const apply: Record<string, unknown> = {};
    for (const [f, v] of Object.entries(patch)) {
      if (sameValue(row[f], v)) continue;
      if (!direct && !["manager_notes", "source_referral"].includes(f)) {
        await suggest("investor_onboardings", row.id, f, row[f], v);
        continue;
      }
      apply[f] = v;
      changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investor_onboardings", id: row.id, field: f, from: row[f] ?? null, to: v, source, actor: actor.userId });
    }
    const { amountFieldsChanged, amountReasonProblem } = await import("@/lib/subscription-commitment");
    const amountChanged = amountFieldsChanged(apply);
    if (amountChanged && actor.isStaff) {
      const problem = amountReasonProblem({ isStaff: true, windowOpen: !row.executed_snapshot && await investorEditWindow(row), amountChanged, reason: input.reason });
      if (problem) fail(problem);
      if (String(input.reason ?? "").trim()) changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investor_onboardings", id: row.id, field: "amount_change_reason", from: null, to: String(input.reason).trim().slice(0, 500), source, actor: actor.userId });
    }
    if (Object.keys(apply).length) {
      const { error } = await db().from("investor_onboardings").update({ ...apply, last_activity_at: nowIso() }).eq("id", row.id);
      if (error) fail(error.message);
    }
    if (amountChanged) {
      // The signed agreement is never rewritten: the change is kept beside it.
      const { recordCommitmentUpdate } = await import("@/lib/subscription-commitment.server");
      agreementRequestOut = (await recordCommitmentUpdate(db(), { before: row, after: { ...row, ...apply }, reason: input.reason, actorUserId: actor.userId, source: actor.isStaff ? "staff_edit" : "manager_edit" })).requestOut;
    }
  }

  await logChanges(changes);
  if (changes.some((c) => c.field === "requested_amount_cents" || c.field === "commitment_amount_cents")) {
    const { ensureMinimumSideLetter } = await import("@/lib/side-letter-fee.server");
    await ensureMinimumSideLetter(row.id, actor.userId).catch((e) => console.error("[investor-record] side letter", (e as Error).message));
  }
  if (changes.length) await reconcileAfter([row.id], { actorUserId: actor.userId, trigger: "investor_record_updated" });
  let invitationSent: boolean | null = null;
  if (firstEmailAdded) {
    try {
      const { inviteForAddedEmail } = await import("@/lib/investor-onboarding.server");
      invitationSent = (await inviteForAddedEmail(row.id, actor.userId, preparer ? "preparer" : "manager")).emailSent;
    } catch (e) {
      console.error("[investor-record] invitation after email added", (e as Error).message);
      invitationSent = false;
    }
  }
  return { changed: changes.length, suggested, invitationSent, agreementRequestOut };
}

/* ------------------------------------------------- owners and signers */

/**
 * Owners, control persons and signers on the investor's profile. Managers edit
 * directly inside the edit window (and only an unshared profile); otherwise
 * only Harmonious. Removal ends the relationship; People are never deleted.
 */
export async function editRelatedParty(userId: string, input: {
  onboardingId: string;
  add?: RelatedInput;
  link?: { personId: string; role: string; ownershipPercent?: number | null; isSigner?: boolean };
  update?: { relationshipId: string; role: string; ownershipPercent?: number | null; isSigner?: boolean };
  details?: { relationshipId: string } & RelatedPersonDetails;
  taxFormSignerId?: string;
  responsiblePartyId?: string;
  removeId?: string;
  preparerId?: string | null;
}) {
  const { actor, row, role, preparer } = await recordAccess(userId, input.onboardingId, input.preparerId);
  if (role === "investor") forbid("use Confirm Your Information to update your own details.");
  if (row.removed_at) fail("This investor has been removed from the Fund.");
  if (!row.investment_profile_id) fail("Choose how they are investing first.");
  const direct = actor.isStaff || (await investorEditWindow(row) && await exclusiveRecord(row, "investment_profile_id"));
  if (!direct) forbid("signing or funding has started; ask Harmonious to change owners and signers.");
  const source: EntrySource = preparer ? "preparer" : sourceFor(actor);
  const base = { offeringId: row.offering_id, onboardingId: row.id, table: "investment_profile_relationships", source, actor: actor.userId };
  const owned = async (id: string) => {
    const { data } = await db().from("investment_profile_relationships").select("id, profile_id, role, ownership_percent, is_authorized_signer, status").eq("id", id).maybeSingle();
    if (!data || data.profile_id !== row.investment_profile_id) forbid("that person isn't on this investor's profile.");
    return data;
  };
  const pct = (v: number | null | undefined) => {
    if (v == null) return null;
    if (!(v >= 0 && v <= 100)) fail("Ownership must be between 0 and 100%.");
    return v;
  };
  if (input.link) {
    const l = input.link;
    if (!RELATED_ROLES.has(l.role)) fail("Choose a valid role.");
    // Only people already connected to this investment: the account holder or the investor login.
    const { data: prof } = await db().from("investment_profiles").select("person_id").eq("id", row.investment_profile_id).maybeSingle();
    const { data: per } = await db().from("persons").select("id, user_id, legal_first_name, legal_last_name").eq("id", l.personId).maybeSingle();
    const connected = per && (per.id === prof?.person_id || (per.user_id && per.user_id === (row as any).investor_user_id));
    if (!connected) forbid("only people already on this investment can be picked. Add anyone else as a new person.");
    const { data: dup } = await db().from("investment_profile_relationships").select("id").eq("profile_id", row.investment_profile_id).eq("person_id", l.personId).neq("status", "removed").maybeSingle();
    if (dup) fail("That person is already listed. Change their role in their row.");
    const { data: rel, error } = await db().from("investment_profile_relationships").insert({
      profile_id: row.investment_profile_id, person_id: l.personId, role: l.role, ownership_percent: pct(l.ownershipPercent),
      is_authorized_signer: Boolean(l.isSigner) || l.role === "authorized_signer", status: "active", verification_status: "not_started", added_by: actor.userId,
    } as any).select("id").single();
    if (error || !rel) fail("Could not add that person. Please try again.");
    const nm = `${per!.legal_first_name ?? ""} ${per!.legal_last_name ?? ""}`.trim();
    await logChanges([{ ...base, id: rel!.id, field: `related:${l.role}`, from: null, to: nm }]);
    await reconcileAfter([row.id], { actorUserId: actor.userId, trigger: "investor_record_updated" });
    return { ok: true, underReview: false, relationshipId: rel!.id as string };
  }
  if (input.add) {
    const r = input.add;
    if (!RELATED_ROLES.has(r.role) || !r.firstName?.trim() || !r.lastName?.trim()) fail("Enter a first name, last name and role.");
    const email = r.email?.trim() ? normEmail(r.email) : null;
    if (email) {
      const { data: existingRels } = await db().from("investment_profile_relationships")
        .select("person_id").eq("profile_id", row.investment_profile_id).neq("status", "removed");
      const existingIds = ((existingRels ?? []) as any[]).map((x) => x.person_id).filter(Boolean);
      if (existingIds.length) {
        const { data: existingPeople } = await db().from("persons").select("id, email").in("id", existingIds);
        if (((existingPeople ?? []) as any[]).some((p) => p.email && normEmail(p.email) === email)) {
          fail("That person is already listed on this investment. Update their existing row instead.");
        }
      }
    }
    const { addRelatedPerson } = await import("@/lib/related-person.server");
    const res = await addRelatedPerson({ profileId: row.investment_profile_id, offeringId: row.offering_id, firstName: r.firstName, lastName: r.lastName, email: r.email ?? null, role: r.role, ownershipPercent: pct(r.ownershipPercent), isSigner: r.isSigner, actorUserId: actor.userId, entrySource: source });
    await logChanges([{ ...base, id: res.relationshipId, field: `related:${r.role}`, from: null, to: `${r.firstName} ${r.lastName}` }]);
    if (r.phone || r.dateOfBirth || r.ssn) {
      const { data: rel } = await db().from("investment_profile_relationships").select("person_id").eq("id", res.relationshipId).maybeSingle();
      if (rel?.person_id) await writeRelatedPersonDetails(rel.person_id, { phone: r.phone ?? null, dateOfBirth: r.dateOfBirth ?? null, ssn: r.ssn ?? null }, actor, { offeringId: row.offering_id, onboardingId: row.id, source });
    }
    return { ok: true, underReview: res.underReview, relationshipId: res.relationshipId };
  }
  if (input.details) {
    const cur = await owned(input.details.relationshipId);
    const { data: rel } = await db().from("investment_profile_relationships").select("person_id").eq("id", cur.id).maybeSingle();
    if (!rel?.person_id) fail("That person couldn't be found.");
    const n = await writeRelatedPersonDetails(rel.person_id, input.details, actor, { offeringId: row.offering_id, onboardingId: row.id, source });
    if (n) await reconcileAfter([row.id], { actorUserId: actor.userId, trigger: "investor_record_updated" });
    return { ok: true };
  }
  if (input.taxFormSignerId) {
    const cur = await owned(input.taxFormSignerId);
    if (!cur.is_authorized_signer) fail("Only a signer can sign the W-9. Mark them as a signer first.");
    await db().from("investment_profile_relationships").update({ is_tax_form_signer: false } as any).eq("profile_id", row.investment_profile_id).neq("id", cur.id);
    const { error } = await db().from("investment_profile_relationships").update({ is_tax_form_signer: true } as any).eq("id", cur.id);
    if (error) fail(error.message);
    await logChanges([{ ...base, id: cur.id, field: "is_tax_form_signer", from: null, to: true }]);
    return { ok: true };
  }
  if (input.responsiblePartyId) {
    const cur = await owned(input.responsiblePartyId);
    const { data: pr } = await db().from("investment_profiles").select("details").eq("id", row.investment_profile_id).maybeSingle();
    const prev = (pr?.details as any)?.responsiblePartyRelationshipId ?? null;
    const { error } = await db().from("investment_profiles").update({ details: { ...((pr?.details as any) ?? {}), responsiblePartyRelationshipId: cur.id }, updated_at: nowIso() } as any).eq("id", row.investment_profile_id);
    if (error) fail(error.message);
    await logChanges([{ ...base, table: "investment_profiles", id: row.investment_profile_id, field: "responsible_party", from: prev, to: cur.id }]);
    return { ok: true };
  }
  if (input.update) {
    const u = input.update;
    if (!RELATED_ROLES.has(u.role)) fail("Choose a valid role.");
    const cur = await owned(u.relationshipId);
    const next: Record<string, unknown> = { role: u.role, ownership_percent: pct(u.ownershipPercent), is_authorized_signer: Boolean(u.isSigner) || u.role === "authorized_signer" };
    if (!next["is_authorized_signer"]) next["is_tax_form_signer"] = false;
    const { error } = await db().from("investment_profile_relationships").update(next).eq("id", cur.id);
    if (error) fail(error.message);
    await logChanges(Object.entries(next).filter(([f, v]) => !sameValue(cur[f], v)).map(([f, v]) => ({ ...base, id: cur.id, field: f, from: cur[f] ?? null, to: v })));
    return { ok: true };
  }
  if (input.removeId) {
    const cur = await owned(input.removeId);
    const { error } = await db().from("investment_profile_relationships").update({ status: "removed" }).eq("id", cur.id);
    if (error) fail(error.message);
    await logChanges([{ ...base, id: cur.id, field: "status", from: cur.status, to: "removed" }]);
    await reconcileAfter([row.id], { actorUserId: actor.userId, trigger: "investor_record_updated" });
    return { ok: true };
  }
  fail("Nothing to change.");
}

/**
 * A fund manager or Harmonious enters the investor's distribution bank
 * details. They go through the existing payment-instruction workflow: masked,
 * pending Harmonious verification, never used to send money by themselves.
 */
export async function addDistributionDestination(userId: string, input: { onboardingId: string; destination: any; label?: string | null; instructionDocument?: { fileName: string; contentType?: string | null; base64: string } | null }) {
  const { row, role } = await assertOnboardingAccess(userId, input.onboardingId);
  if (role === "investor") forbid("add your own payment details from Distributions.");
  if (row.removed_at) fail("This investor has been removed from the Fund.");
  const { requestPaymentInstruction } = await import("@/lib/distributions.server");
  await requestPaymentInstruction(userId, { onboardingId: input.onboardingId, offeringId: row.offering_id, destination: input.destination, label: input.label ?? null, instructionDocument: input.instructionDocument ?? null });
  return { ok: true };
}

/* ---------------------------------------------------------------- remove */

export async function removeFromFund(userId: string, input: { onboardingId: string; reason?: string | null }) {
  const { actor, row, role } = await assertOnboardingAccess(userId, input.onboardingId);
  if (role === "investor") forbid("only the Fund team can remove an investor.");
  if (row.removed_at) return { removed: true };
  const blocker = removalBlocker(String(row.stage), Number(row.funded_amount_cents ?? 0));
  if (blocker) fail(blocker);
  // Only the Fund relationship is disabled. Person, profiles, other Funds and history remain.
  const { error } = await db().from("investor_onboardings").update({ removed_at: nowIso(), removed_by: actor.userId, removal_reason: input.reason ?? null, stage: "cancelled", last_activity_at: nowIso() }).eq("id", row.id);
  if (error) fail(error.message);
  await logChanges([{ offeringId: row.offering_id, onboardingId: row.id, table: "investor_onboardings", id: row.id, field: "removed_from_fund", from: row.stage, to: "removed", source: sourceFor(actor), actor: actor.userId }]);
  // A removed investor's unused invitation stops working, unless another live investment still uses it.
  if (row.invitation_id) {
    const { data: others } = await db().from("investor_onboardings").select("id").eq("invitation_id", row.invitation_id).neq("id", row.id).is("removed_at", null).limit(1);
    if (!(others ?? []).length) await db().from("fund_invitations").update({ status: "revoked", updated_at: nowIso() }).eq("id", row.invitation_id).eq("status", "pending");
  }
  // Their "can see this Fund" access ends too, unless something else still ties them to it.
  if (row.investor_user_id) await endFundAccessAfterRemoval(row.investor_user_id, row.offering_id, row.id, actor.userId, input.reason ?? null);
  await onbEvent(row.id, row.offering_id, "investor_removed_from_fund", actor, { reason: input.reason ?? null });
  await reconcileAfter([row.id], { actorUserId: actor.userId, trigger: "removed_from_fund" });
  return { removed: true };
}

async function endFundAccessAfterRemoval(investorUserId: string, offeringId: string, onboardingId: string, actorUserId: string, reason: string | null) {
  const d = db();
  const [{ data: access }, { data: others }, { data: apps }, { count: sigs }, { count: holdings }] = await Promise.all([
    d.from("investor_fund_access").select("id, user_id, offering_id, granted_by, created_at").eq("user_id", investorUserId).eq("offering_id", offeringId).maybeSingle(),
    d.from("investor_onboardings").select("stage, removed_at, merged_into_onboarding_id").eq("investor_user_id", investorUserId).eq("offering_id", offeringId).neq("id", onboardingId),
    d.from("investor_applications").select("status").eq("user_id", investorUserId).eq("offering_id", offeringId),
    d.from("fund_file_signatures").select("id", { count: "exact", head: true }).eq("signer_user_id", investorUserId).eq("offering_id", offeringId),
    d.from("investor_positions").select("id", { count: "exact", head: true }).eq("investor_user_id", investorUserId).eq("offering_id", offeringId),
  ]);
  if (!access) return;
  const { fundAccessShouldEnd } = await import("@/lib/fund-access-end");
  if (!fundAccessShouldEnd({ otherOnboardings: (others ?? []) as any[], applications: (apps ?? []) as any[], signatureCount: sigs ?? 0, holdingCount: holdings ?? 0 })) return;
  // Audit first (append-only), then remove the access row.
  const { error: auditErr } = await d.from("access_audit_events").insert({
    actor_user_id: actorUserId, target_user_id: investorUserId, action: "investor_fund_access.revoke", outcome: "applied",
    scope_type: "offering", scope_id: offeringId, previous_state: access, new_state: null,
    reason: reason ? `Removed from fund: ${reason}` : "Removed from fund", correlation_id: `remove_from_fund:${onboardingId}`,
  });
  if (auditErr) { console.error("[removeFromFund] access audit failed; access kept", auditErr.message); return; }
  const { error } = await d.from("investor_fund_access").delete().eq("id", (access as any).id);
  if (error) console.error("[removeFromFund] fund access not removed", error.message);
}

/* ---------------------------------------------------------------- views */

function personName(p: any) { return (p?.preferred_name || `${p?.legal_first_name ?? ""} ${p?.legal_last_name ?? ""}`.trim()) || null; }

export async function fundInvestorRecords(userId: string, offeringId: string) {
  // Read-only viewers (fund team or company members) see the roster without contact details.
  const { actor, readOnly, canAddInvestors } = await fundRosterViewer(userId, offeringId);
  const { fundAccessFor } = await import("./fund-access.server");
  const { canOpenInvestorPerspective } = await import("./investor-perspective");
  const canViewPerspective = canOpenInvestorPerspective(await fundAccessFor(db(), userId, offeringId));
  const { data: rows } = await db().from("investor_onboardings")
    .select("id, application_id, offering_id, person_id, investor_user_id, investment_profile_id, stage, requested_amount_cents, commitment_amount_cents, accepted_amount_cents, funded_amount_cents, funding_status, executed_snapshot, investment_date, entry_source, investor_confirmed_at, invitation_id, created_at, is_test_investor")
    .eq("offering_id", offeringId).is("removed_at", null).not("stage", "in", "(declined,cancelled)").order("created_at", { ascending: false });
  const list = (rows ?? []) as any[];
  // Signed, committed and received for the whole roster in a fixed number of reads.
  const amountsBy = await (await import("./investor-amounts.server")).investorAmountsFor(db(), list);
  const personIds = [...new Set(list.map((r) => r.person_id).filter(Boolean))];
  const userIds = [...new Set(list.filter((r) => !r.person_id).map((r) => r.investor_user_id).filter(Boolean))];
  const profileIds = [...new Set(list.map((r) => r.investment_profile_id).filter(Boolean))];
  const ids = list.map((r) => r.id);
  const [{ data: people }, { data: byUser }, { data: profiles }, { data: sugg }] = await Promise.all([
    personIds.length ? db().from("persons").select("id, legal_first_name, legal_last_name, preferred_name, email, address_line1, user_id").in("id", personIds) : { data: [] },
    userIds.length ? db().from("persons").select("id, legal_first_name, legal_last_name, preferred_name, email, address_line1, user_id").in("user_id", userIds) : { data: [] },
    profileIds.length ? db().from("investment_profiles").select("id, display_label, profile_type, legal_name").in("id", profileIds) : { data: [] },
    ids.length ? db().from("investor_record_suggestions").select("onboarding_id, source").in("onboarding_id", ids).eq("status", "open") : { data: [] },
  ]);
  const pMap = new Map(((people ?? []) as any[]).map((p) => [p.id, p]));
  const uMap = new Map(((byUser ?? []) as any[]).map((p) => [p.user_id, p]));
  const prMap = new Map(((profiles ?? []) as any[]).map((p) => [p.id, p]));
  const entityIds = ((profiles ?? []) as any[]).filter((p) => isEntityProfile(p.profile_type)).map((p) => p.id);
  const { data: rels } = entityIds.length
    ? await db().from("investment_profile_relationships").select("profile_id, role, is_authorized_signer, persons:person_id(legal_first_name, legal_last_name, preferred_name, email, phone)").in("profile_id", entityIds).neq("status", "removed")
    : { data: [] };
  const hideContact = readOnly && !canAddInvestors;
  const contactsBy = new Map<string, { name: string; role: string; email: string | null; phone: string | null }[]>();
  for (const c of (rels ?? []) as any[]) {
    const n = personName(c.persons); if (!n) continue;
    const list = contactsBy.get(c.profile_id) ?? [];
    if (!list.some((x) => x.name === n)) list.push({ name: n, role: c.is_authorized_signer ? "Signer" : String(c.role ?? "Contact").replace(/_/g, " "), email: hideContact ? null : (c.persons?.email ?? null), phone: hideContact ? null : (c.persons?.phone ?? null) });
    contactsBy.set(c.profile_id, list);
  }
  return {
    isStaff: actor.isStaff,
    readOnly,
    canAddInvestors,
    canViewPerspective,
    items: list.map((r) => {
      const p = r.person_id ? pMap.get(r.person_id) : uMap.get(r.investor_user_id);
      const pr = prMap.get(r.investment_profile_id);
      const open = ((sugg ?? []) as any[]).filter((s) => s.onboarding_id === r.id);
      const status = recordStatus({
        hasEmail: Boolean(p?.email), hasName: Boolean(personName(p)), hasProfile: Boolean(pr), hasAmount: Number(investmentAmountCents(r) ?? 0) > 0,
        hasAddress: Boolean(p?.address_line1), entrySource: r.entry_source, investorConfirmed: Boolean(r.investor_confirmed_at),
        openConflicts: actor.isStaff ? open.filter((s) => s.source !== "fund_manager").length : 0, openReviews: open.filter((s) => s.source === "fund_manager").length,
      });
      return {
        onboardingId: r.id, applicationId: r.application_id ?? null, offeringId: r.offering_id, name: personName(p) ?? pr?.display_label ?? (readOnly && !canAddInvestors ? null : p?.email) ?? "Investor", nameMissing: !personName(p), email: readOnly && !canAddInvestors ? null : (p?.email ?? null),
        profileLabel: pr?.display_label ?? null, profileType: pr ? PROFILE_TYPE_LABELS[formProfileType(pr.profile_type)] : null,
        entityName: pr && isEntityProfile(pr.profile_type) ? (pr.legal_name || pr.display_label || null) : null,
        contacts: pr ? (contactsBy.get(pr.id) ?? []) : [],
        contactName: personName(p) ?? null, contactEmail: hideContact ? null : (p?.email ?? null),
        amountCents: investmentAmountCents(r), commitmentCents: r.commitment_amount_cents, investmentDate: (r.investment_date as string | null) ?? null,
        amounts: amountsBy.get(String(r.id)) ?? null,
        ...(actor.isStaff ? { acceptedCents: r.accepted_amount_cents } : {}),
        stage: r.stage, hasAccount: Boolean(r.investor_user_id), invited: Boolean(r.invitation_id),
        isTestInvestor: r.is_test_investor === true,
        recordStatus: status, recordStatusLabel: RECORD_STATUS_LABELS[status],
        claimState: claimState({ hasAccount: Boolean(r.investor_user_id), entrySource: r.entry_source }),
        claimStateLabel: CLAIM_STATE_LABELS[claimState({ hasAccount: Boolean(r.investor_user_id), entrySource: r.entry_source })],
        investorConfirmed: Boolean(r.investor_confirmed_at),
        enteredBy: r.entry_source,
      };
    }),
  };
}

export async function investorRecordDetail(userId: string, onboardingId: string) {
  const { actor, row } = await assertOnboardingAccess(userId, onboardingId);
  // Resolve the fund-team read independently of investor ownership. A manager
  // can view their own record here without changing investor-only write/signing
  // paths or the separate prohibition on approving their own investment.
  if (!canManageFundRecords(actor, row.offering_id)) forbid("this view is for the Fund team.");
  const role = actor.isStaff ? "staff" as const : "manager" as const;
  const staff = role === "staff";
  const [{ data: person }, { data: profile }, { data: rel }, { data: changes }, { data: sugg }, { data: offering }] = await Promise.all([
    row.person_id ? db().from("persons").select("*").eq("id", row.person_id).maybeSingle() : db().from("persons").select("*").eq("user_id", row.investor_user_id).maybeSingle(),
    row.investment_profile_id ? db().from("investment_profiles").select("id, profile_type, display_label, legal_name, details, entry_source, tax_id_last4, tax_id_type, phone, address_line1, address_line2, city, region, postal_code, country").eq("id", row.investment_profile_id).maybeSingle() : { data: null },
    row.investment_profile_id ? db().from("investment_profile_relationships").select("id, person_id, role, ownership_percent, is_authorized_signer, is_tax_form_signer, status, persons:person_id(legal_first_name, legal_last_name, email, phone, date_of_birth, tax_id_last4, user_id, citizenship_country, address_line1, city, region, postal_code, country, kyc_status, aml_status)").eq("profile_id", row.investment_profile_id).neq("status", "removed") : { data: [] },
    db().from("investor_record_changes").select("field, source, subject_table, created_at, manager_visible, old_value, new_value").eq("onboarding_id", row.id).order("created_at", { ascending: false }).limit(100),
    db().from("investor_record_suggestions").select("*").eq("onboarding_id", row.id).in("status", ["open", "review_later"]).order("created_at", { ascending: false }),
    db().from("offerings").select("id, name").eq("id", row.offering_id).maybeSingle(),
  ]);
  // Independent reads run together instead of one after another.
  const [{ result }, reviewSet, directEdits, questionnaireDef, outsideStates] = await Promise.all([
    computeReadinessFor(row),
    (async () => (await import("@/lib/related-person.server")).relationshipsUnderReview(((rel ?? []) as any[]).map((r) => r.id)))(),
    staff ? Promise.resolve(true) : investorEditWindow(row),
    (async () => (await import("@/lib/investor-onboarding.server")).publishedQuestionnaire(row.offering_id, row.created_at ?? null))(),
    (async () => (await import("@/lib/prior-signed-documents.server")).outsideSubscriptionStates(db(), [row.id]))(),
  ]);
  const signingLabel = onboardingSigningLabel(row.stage, Boolean(row.executed_snapshot), {
    outsideSigned: outsideStates.get(row.id)?.complete === true,
    approvedToFund: Boolean(row.approved_to_fund_at),
    countersignPending: (result.items ?? []).some(i => i.key === "signature" && i.status === "needs_fund_manager"),
    nextAction: result.nextAction?.label ?? null,
  });
  const readiness = {
    ready: Boolean((result as any).closeReady), label: (result as any).closeReady ? "Ready to Close" : "Not Ready to Close",
    nextAction: (result as any).nextAction?.label ?? null,
    stages: ((result as any).stages ?? []).map((s: any) => ({ key: s.stage, label: s.title, status: s.status })),
  };
  const [personExclusive, profileExclusive] = staff ? [true, true] : await Promise.all([exclusiveRecord(row, "person_id"), row.investment_profile_id ? exclusiveRecord(row, "investment_profile_id") : Promise.resolve(false)]);
  const directContact = staff || personExclusive;
  const directProfileContact = staff || profileExclusive;
  const profileDirect = staff || (directEdits && profileExclusive);
  const screeningEvidence = staff && person?.id ? (((await db().from("person_kyc_requests").select("id, mode, status, aml_status, id_status, document_type, result_summary, created_at").eq("person_id", person.id).order("created_at", { ascending: false }).limit(10)).data ?? []) as any[]).map((r) => ({
    id: r.id as string, mode: r.mode as string, status: r.status as string, amlStatus: (r.aml_status ?? null) as string | null, idStatus: (r.id_status ?? null) as string | null,
    documentType: (r.document_type ?? null) as string | null, createdAt: r.created_at as string,
    checkedOn: (r.result_summary?.checkedOn ?? null) as string | null, note: (r.result_summary?.note ?? r.result_summary?.info ?? null) as string | null,
    fieldsLoaded: Array.isArray(r.result_summary?.fields) ? r.result_summary.fields.length : 0,
    // A tentative result recorded before the person's current approved screening is history, not the live status.
    superseded: person.aml_status === "approved" && !!r.aml_status && r.aml_status !== "approved" && (!person.aml_screened_at || new Date(r.created_at) <= new Date(person.aml_screened_at)),
  })) : [];
  // General record boundary: tax IDs, KYC/AML status fields, ID images and DOB stay out of this payload. Full KYC evidence is available only through the separately authorized exact-fund manager review functions.
  const safePerson = person ? {
    firstName: person.legal_first_name, middleName: person.legal_middle_name, lastName: person.legal_last_name, preferredName: person.preferred_name,
    email: person.email, phone: person.phone, citizenship: person.citizenship_country,
    addressLine1: person.address_line1, addressLine2: person.address_line2, city: person.city, region: person.region, postalCode: person.postal_code, country: person.country,
    mailingAddress: person.mailing_address ?? null, hasAccount: Boolean(person.user_id), enteredBy: person.entry_source,
    ...(staff ? { dateOfBirth: person.date_of_birth, taxIdOnFile: Boolean(person.tax_id_last4 || person.tax_id_reference), kycStatus: person.kyc_status ?? null, amlStatus: person.aml_status ?? null, identityVerifiedAt: person.identity_verified_at ?? null, screeningEvidence } : {}),
    verificationLabel: person.identity_verified_at ? "Identity verification complete" : person.kyc_status === "pending" ? "Verification pending" : "Verification not started",
  } : null;
  return {
    viewer: role, fund: offering,
    overview: { name: personName(person) ?? profile?.display_label ?? profile?.legal_name ?? "Investor", stage: row.stage, signingLabel, enteredBy: row.entry_source, investorConfirmedAt: row.investor_confirmed_at, removed: Boolean(row.removed_at), investorUserId: actor.isStaff ? row.investor_user_id ?? null : null },
    person: safePerson,
    profile: profile ? { phone: profile.phone ?? null, addressLine1: profile.address_line1 ?? null, addressLine2: profile.address_line2 ?? null, city: profile.city ?? null, region: profile.region ?? null, postalCode: profile.postal_code ?? null, country: profile.country ?? null, id: profile.id, type: formProfileType(profile.profile_type), typeLabel: PROFILE_TYPE_LABELS[formProfileType(profile.profile_type)], label: profile.display_label, legalName: profile.legal_name, details: profile.details ?? {}, taxIdLast4: profile.tax_id_last4 ?? null, taxIdType: profile.tax_id_type ?? null } : null,
    related: ((rel ?? []) as any[]).map((r) => ({ underReview: reviewSet.has(r.id), id: r.id, personId: r.person_id ?? null, name: `${r.persons?.legal_first_name ?? ""} ${r.persons?.legal_last_name ?? ""}`.trim(), role: r.role, ownershipPercent: r.ownership_percent, signer: r.is_authorized_signer, status: r.status,
      // Managers see whether DOB/SSN are on file, never the values; Harmonious also sees the last four.
      email: r.persons?.email ?? null, phone: r.persons?.phone ?? null, hasAccount: Boolean(r.persons?.user_id),
      phoneOnFile: Boolean(r.persons?.phone), citizenship: r.persons?.citizenship_country ?? null, citizenshipOnFile: Boolean(r.persons?.citizenship_country), addressOnFile: Boolean(r.persons?.address_line1 && r.persons?.city), address: [r.persons?.address_line1, r.persons?.city, r.persons?.region, r.persons?.postal_code, r.persons?.country].filter(Boolean).join(", ") || null,
      dobOnFile: Boolean(r.persons?.date_of_birth), ssnOnFile: Boolean(r.persons?.tax_id_last4), ...(staff ? { dateOfBirth: r.persons?.date_of_birth ?? null, ssnLast4: r.persons?.tax_id_last4 ?? null } : {}),
      kycStatus: r.persons?.kyc_status ?? "not_started", amlStatus: r.persons?.aml_status ?? "not_started",
      taxFormSigner: Boolean(r.is_tax_form_signer), responsibleParty: (profile?.details as any)?.responsiblePartyRelationshipId === r.id })),
    investment: {
      amountCents: row.requested_amount_cents, commitmentCents: row.commitment_amount_cents, investmentDate: row.investment_date, unitCount: row.unit_count,
      sourceReferral: row.source_referral, managerNotes: row.manager_notes, fundedCents: row.funded_amount_cents,
      ...(staff ? { acceptedCents: row.accepted_amount_cents, internalNotes: row.internal_notes } : {}),
    },
    readiness,
    questionnaire: await (async () => {
      const q = questionnaireDef;
      const answers = (row.questionnaire_responses ?? {}) as Record<string, unknown>;
      return {
        items: ((q?.questions ?? []) as any[]).map((x) => ({ key: x.key as string, label: x.label as string, answer: answers[x.key] == null ? null : String(answers[x.key]) })),
        source: (row.questionnaire_source ?? null) as "harmonious" | "didit" | "fund_team" | null,
        submittedAt: (row.questionnaire_submitted_at ?? null) as string | null,
        diditSession: row.questionnaire_didit_session_id ? `••••${String(row.questionnaire_didit_session_id).slice(-6)}` : null,
      };
    })(),
    activity: activityFor((changes ?? []) as any[], staff ? "staff" : "manager"),
    suggestions: staff ? ((sugg ?? []) as any[]).map((s) => ({ id: s.id, field: s.field, current: s.current_value, proposed: s.proposed_value, source: s.source, status: s.status, at: s.created_at })) : [],
    pendingReviewCount: (sugg ?? []).length,
    contactEditMode: directContact ? "direct" as const : "suggest" as const,
    contactEmailMode: staff || (personExclusive && !person?.user_id) ? "direct" as const : "suggest" as const,
    detailsEditMode: directEdits ? "direct" as const : "suggest" as const,
    amountReasonRequired: staff && (Boolean(row.executed_snapshot) || !(await investorEditWindow(row))),
    profileEditMode: profileDirect && row.investment_profile_id ? "direct" as const : "locked" as const,
    taxIdEditMode: !row.removed_at && row.investment_profile_id && (profileDirect || (profile && !profile.tax_id_last4 && role === "manager")) ? "direct" as const : "locked" as const,
    profileContactEditMode: directProfileContact && row.investment_profile_id ? "direct" as const : "suggest" as const,
    investorHasAccount: Boolean(row.investor_user_id),
    claimState: claimState({ hasAccount: Boolean(row.investor_user_id), entrySource: row.entry_source }),
    actor: { isStaff: actor.isStaff },
  };
}

/* ------------------------------------------------------- suggestions */

const APPLY_TABLES: Record<string, string> = { persons: "persons", investment_profiles: "investment_profiles", investor_onboardings: "investor_onboardings" };

/** Non-authoritative source (document / provider / bulk) proposes a value. Never applied automatically. */
export async function proposeUpdate(userId: string, input: { onboardingId: string; subjectTable: string; field: string; proposed: unknown; source: EntrySource; sourceRef?: string | null }) {
  const { actor, row, role } = await assertOnboardingAccess(userId, input.onboardingId);
  if (role !== "staff") forbid("Harmonious authority is required.");
  if (!APPLY_TABLES[input.subjectTable]) fail("Unsupported field.");
  const subjectId = input.subjectTable === "persons" ? row.person_id : input.subjectTable === "investment_profiles" ? row.investment_profile_id : row.id;
  const { data: cur } = await db().from(input.subjectTable).select(input.field).eq("id", subjectId).maybeSingle();
  const current = (cur as any)?.[input.field] ?? null;
  if (sameValue(current, input.proposed)) return { created: false };
  const { data: inserted } = await db().from("investor_record_suggestions").insert({ offering_id: row.offering_id, onboarding_id: row.id, subject_table: input.subjectTable, subject_id: subjectId, field: input.field, current_value: current, proposed_value: input.proposed, source: input.source, source_ref: input.sourceRef ?? null, proposed_by: actor.userId }).select("id").single();
  return { created: true, id: (inserted as any)?.id as string | undefined };
}

export async function resolveSuggestion(userId: string, input: { id: string; action: "accept" | "reject" | "review_later" | "update"; value?: string | null | undefined }) {
  const { data: s } = await db().from("investor_record_suggestions").select("*").eq("id", input.id).maybeSingle();
  if (!s) fail("That suggestion was not found.");
  const { actor, role } = await assertOnboardingAccess(userId, s.onboarding_id);
  if (role !== "staff") forbid("only Harmonious reviewers can resolve information conflicts.");
  if (s.status === "accepted" || s.status === "rejected") return { status: s.status };
  if (s.field === "account_link" && input.action === "accept") return linkPreparedAccount(userId, s.id);
  if (s.field === "account_link" && input.action === "update") fail("Account links can only be accepted or rejected.");
  if (s.field === "tax_id_verification_conflict" && ["accept", "update"].includes(input.action)) fail("Review the original verification and correct the number using the protected tax-number form. This notice cannot replace a tax number.");
  // Update: the reviewer corrects the suggested value and applies the correction. The original
  // suggestion stays as proposed; the change log records the corrected value and who applied it.
  let applied: unknown = s.proposed_value;
  if (input.action === "update") {
    const { normalizeEditedSuggestion } = await import("@/lib/investor-suggestion-edit");
    const r = normalizeEditedSuggestion(s.field, input.value ?? "");
    if (!r.ok) fail(r.error);
    applied = r.value;
  }
  if (input.action === "accept" || input.action === "update") {
    const table = APPLY_TABLES[s.subject_table]; if (!table) fail("Unsupported field.");
    const { data: cur } = await db().from(table).select(s.field).eq("id", s.subject_id).maybeSingle();
    const { error } = await db().from(table).update({ [s.field]: applied }).eq("id", s.subject_id);
    if (error) fail(error.message);
    await logChanges([{ offeringId: s.offering_id, onboardingId: s.onboarding_id, table, id: s.subject_id, field: s.field, from: (cur as any)?.[s.field] ?? null, to: applied, source: "harmonious", actor: actor.userId }]);
    await reconcileAfter([s.onboarding_id], { actorUserId: actor.userId, trigger: "conflict_resolved" });
  }
  const status = input.action === "accept" || input.action === "update" ? "accepted" : input.action === "reject" ? "rejected" : "review_later";
  await db().from("investor_record_suggestions").update({ status, resolved_by: actor.userId, resolved_at: nowIso() }).eq("id", s.id);
  return { status };
}

/* ---------------------------------------------------------------- bulk */

export async function bulkPreview(userId: string, input: { offeringId: string; csv: string }) {
  const actor = await fundActor(userId, input.offeringId);
  const rows = parseCsv(input.csv).slice(0, 500);
  if (!rows.length) fail("The file has no investor rows.");
  const emails = [...new Set(rows.map((r) => normEmail(r.email)).filter(Boolean))];
  const { data: ps } = emails.length ? await db().from("persons").select("id").in("email", emails) : { data: [] };
  // Email is a signal, not identity: also surface same-legal-name People for review.
  const lastNames = [...new Set(rows.map((r) => String(r.last_name ?? "").trim()).filter(Boolean))].slice(0, 500);
  const { data: byName } = lastNames.length ? await db().from("persons").select("id").in("legal_last_name", lastNames).limit(2000) : { data: [] };
  const people = await loadCandidates([...new Set([...(ps ?? []), ...(byName ?? [])].map((p: any) => p.id))], input.offeringId);
  const preview = classifyBulk(rows, people);
  // Staff see matches as masked emails only; managers additionally never see existing names.
  const { data: staged, error } = await db().from("investor_bulk_imports").insert({ offering_id: input.offeringId, created_by: actor.userId, status: "previewed", rows: preview, summary: bulkSummary(preview) }).select("id").single();
  if (error) fail(error.message);
  return {
    importId: staged.id as string, summary: bulkSummary(preview),
    rows: preview.map((r) => ({ index: r.index, cls: r.cls, errors: r.errors, name: `${r.input.first_name ?? ""} ${r.input.last_name ?? ""}`.trim(), email: r.input.email ?? "", amount: r.input.amount ?? "",
      conflicts: r.conflicts.map((c) => ({ field: c.field, current: actor.isStaff ? c.current : "(existing value)", proposed: c.proposed })) })),
  };
}

export async function bulkCommit(userId: string, input: { importId: string; decisions?: Record<string, "keep" | "use_imported" | "later"> }) {
  const { data: imp } = await db().from("investor_bulk_imports").select("*").eq("id", input.importId).maybeSingle();
  if (!imp) fail("That import was not found.");
  const actor = await fundActor(userId, imp.offering_id);
  if (imp.created_by !== actor.userId && !actor.isStaff) forbid("only the person who prepared this import can commit it.");
  if (imp.status !== "previewed") fail("This import has already been handled.");
  const rows = imp.rows as BulkPreviewRow[];
  const results: { index: number; ok: boolean; message?: string; onboardingId?: string }[] = [];
  const reviewRows = rows.filter((r) => r.cls === "needs_review" && r.personId);
  for (const r of [...committable(rows), ...reviewRows]) {
    try {
      const type = (r.input.profile_type || "individual").toLowerCase();
      const created = await createInvestor(userId, {
        offeringId: imp.offering_id, personId: r.personId, source: "bulk",
        person: { firstName: r.input.first_name, lastName: r.input.last_name, email: r.input.email, phone: r.input.phone ?? null, addressLine1: r.input.address ?? null },
        profile: { type, legalName: r.input.entity_name || null },
        investment: { amountCents: parseAmountCents(r.input.amount), commitmentCents: parseAmountCents(r.input.commitment) },
      });
      // Conflicting values are never overwritten silently.
      for (const c of r.conflicts) {
        const d = input.decisions?.[`${r.index}:${c.field}`] ?? "later";
        if (d === "keep") continue;
        const table = c.field === "address" ? "persons" : "persons"; const field = c.field === "address" ? "address_line1" : c.field;
        if (d === "use_imported" && actor.isStaff) {
          await db().from(table).update({ [field]: c.proposed }).eq("id", r.personId);
          await logChanges([{ offeringId: imp.offering_id, onboardingId: created.onboardingId, table, id: r.personId!, field, from: c.current, to: c.proposed, source: "harmonious", actor: actor.userId }]);
        } else {
          await db().from("investor_record_suggestions").insert({ offering_id: imp.offering_id, onboarding_id: created.onboardingId, subject_table: table, subject_id: r.personId, field, current_value: c.current, proposed_value: c.proposed, source: "bulk", source_ref: imp.id, proposed_by: actor.userId });
        }
      }
      results.push({ index: r.index, ok: true, onboardingId: created.onboardingId });
    } catch (e) { results.push({ index: r.index, ok: false, message: (e as Error).message }); }
  }
  await db().from("investor_bulk_imports").update({ status: "committed", committed_at: nowIso(), summary: { ...imp.summary, results } }).eq("id", imp.id);
  return { results };
}

export async function bulkCancel(userId: string, importId: string) {
  const { data: imp } = await db().from("investor_bulk_imports").select("offering_id, status").eq("id", importId).maybeSingle();
  if (!imp) fail("That import was not found.");
  await fundActor(userId, imp.offering_id);
  if (imp.status === "previewed") await db().from("investor_bulk_imports").update({ status: "cancelled" }).eq("id", importId);
  return { cancelled: true };
}

/* ------------------------------------------------ claim & confirmation */

async function completePreparedClaim(userId: string, personId: string) {
  const { error } = await db().from("persons").update({ user_id: userId, updated_at: nowIso() }).eq("id", personId).is("user_id", null);
  if (error) return { claimed: false };
  await db().from("investment_profiles").update({ owner_user_id: userId }).eq("person_id", personId).is("owner_user_id", null);
  {
    const { data: mine } = await db().from("investment_profiles").select("id").eq("person_id", personId).eq("owner_user_id", userId);
    await (await import("@/lib/payout-details-claim.server")).attachPayoutDetailsToAccount(userId, ((mine ?? []) as any[]).map((r) => r.id));
  }
  // Documents a manager or Harmonious uploaded before the investor had an account now belong to them.
  await db().from("investor_documents").update({ user_id: userId }).eq("prepared_for_person_id", personId);
  const { data: onbs } = await db().from("investor_onboardings").update({ investor_user_id: userId }).eq("person_id", personId).is("investor_user_id", null).select("id, offering_id");
  const rows = (onbs ?? []) as any[];
  await logChanges(rows.map((o) => ({ offeringId: o.offeringId, onboardingId: o.id, table: "persons", id: personId, field: "claimed", from: null, to: "account_linked", source: "investor" as EntrySource, actor: userId })));
  // A previous sign-in may have opened review items before the access shell was recognized.
  if (rows.length) {
    const { data: suggestions } = await db().from("investor_record_suggestions").select("id, proposed_value").in("onboarding_id", rows.map((o) => o.id)).eq("field", "account_link").in("status", ["open", "review_later"]);
    for (const s of (suggestions ?? []) as any[]) {
      if (String(s.proposed_value?.userId ?? "") !== userId) continue;
      await db().from("investor_record_suggestions").update({ status: "accepted", resolved_by: null, resolved_at: nowIso() }).eq("id", s.id).in("status", ["open", "review_later"]);
    }
  }
  return { claimed: true };
}

/**
 * On verified sign-in, continue records Harmonious or a Fund Manager prepared.
 * Links only when exactly one unclaimed Person has this verified email and the
 * user has no Person yet. An access-created shell with no investments may merge
 * into that one prepared Person; every other ambiguous match goes to review.
 */
export async function claimPreparedRecords(userId: string): Promise<{ claimed: boolean; review?: boolean; reviewOfferingIds?: string[] }> {
  const { data: me } = await db().auth.admin.getUserById(userId);
  const email = normEmail(me?.user?.email);
  const { data: unclaimed } = email ? await db().from("persons").select("id, email").is("user_id", null).is("merged_into_person_id", null).ilike("email", literalEmailPattern(email)).limit(5) : { data: [] };
  const list = ((unclaimed ?? []) as any[]).filter((p) => emailConnects(p.email, { email, verified: Boolean(me?.user?.email_confirmed_at) }));
  const { data: own } = list.length ? await db().from("persons").select("id, email, entry_source, kyc_status, aml_status").eq("user_id", userId).is("merged_into_person_id", null).maybeSingle() : { data: null };
  const plan = planClaim({ emailVerified: Boolean(email && me?.user?.email_confirmed_at), unclaimedCandidateIds: list.map((p) => p.id), ownPersonId: (own as any)?.id ?? null });
  if (plan.kind === "none") return { claimed: false };
  if (plan.kind === "review" && email && own && list.length === 1 && own.entry_source === "access_grant" && normEmail(own.email) === email && own.kyc_status !== "approved" && own.aml_status !== "approved") {
    // The access trigger can create a Person immediately before this first claim.
    // Only that investment-free shell is merged; the prepared Person keeps its history and name.
    const { data: ownInvestments } = await db().from("investor_onboardings").select("id").eq("person_id", own.id).is("removed_at", null).limit(1);
    if (!(ownInvestments ?? []).length) {
      const personId = String(list[0]!.id);
      const merged = await db().rpc("merge_persons", { _keep: personId, _drop: own.id, _actor: null, _rule: "verified_email_access_shell" });
      if (!merged.error) {
        await db().from("profiles").update({ person_id: personId }).eq("user_id", userId).eq("person_id", own.id);
        return completePreparedClaim(userId, personId);
      }
    }
  }
  if (plan.kind === "review" && email) {
    // Exact duplicates (same email + legal name + DOB) merge automatically; anything else stays a review item.
    const { sweepDuplicates } = await import("./person-merge.server");
    const r = await sweepDuplicates(null, email).catch(() => ({ merged: 0 }));
    if (r.merged) return claimPreparedRecords(userId);
  }
  if (plan.kind === "review") {
    // Never merge and never duplicate: open one Harmonious resolution item per prepared investment.
    const { data: onb } = await db().from("investor_onboardings").select("id, offering_id").in("person_id", plan.candidateIds).is("investor_user_id", null).is("removed_at", null).limit(10);
    const rows = (onb ?? []) as any[];
    for (const o of rows) {
      const { data: exists } = await db().from("investor_record_suggestions").select("id").eq("onboarding_id", o.id).eq("field", "account_link").in("status", ["open", "review_later"]).limit(1);
      if (!(exists ?? []).length) await db().from("investor_record_suggestions").insert({ offering_id: o.offering_id, onboarding_id: o.id, subject_table: "persons", subject_id: (own as any)?.id ?? null, field: "account_link", current_value: null, proposed_value: { userId, email, reason: (own as any)?.id ? "account_already_has_person" : "multiple_prepared_people", candidates: plan.candidateIds.length }, source: "provider", proposed_by: null });
    }
    return { claimed: false, review: true, reviewOfferingIds: [...new Set(rows.map((o) => o.offering_id as string))] };
  }
  return completePreparedClaim(userId, plan.personId);
}

/**
 * Harmonious resolves an ambiguous match for one prepared investment by
 * explicitly linking it to the signed-in account. Staff-only, one investment
 * at a time, logged; never deletes or merges Person records.
 */
export async function linkPreparedAccount(staffUserId: string, suggestionId: string) {
  const { data: s } = await db().from("investor_record_suggestions").select("*").eq("id", suggestionId).maybeSingle();
  if (!s || s.field !== "account_link") fail("That resolution item was not found.");
  const { actor, role, row } = await assertOnboardingAccess(staffUserId, s.onboarding_id);
  if (role !== "staff") forbid("only Harmonious can link an investor account to a prepared investment.");
  if (s.status === "accepted" || s.status === "rejected") return { status: s.status as string };
  const userId = String((s.proposed_value as any)?.userId ?? "");
  if (!userId) fail("This item has no account to link.");
  if (row.investor_user_id && row.investor_user_id !== userId) fail("This investment already belongs to a different account.");
  const { data: dup } = await db().from("investor_onboardings").select("id").eq("offering_id", row.offering_id).eq("investor_user_id", userId).neq("id", row.id).not("stage", "in", "(closed,declined,cancelled)").limit(1);
  if ((dup ?? []).length) fail("This account already has an open investment in this Fund. Resolve that one first.");
  const { data: own } = await db().from("persons").select("id").eq("user_id", userId).maybeSingle();
  const changes: Change[] = [];
  if (own && row.person_id && own.id !== row.person_id) {
    // Account already has its own Person: move only this investment (and its prepared profile) onto it.
    await db().from("investor_onboardings").update({ person_id: own.id, investor_user_id: userId }).eq("id", row.id);
    if (row.investment_profile_id) await db().from("investment_profiles").update({ person_id: own.id, owner_user_id: userId }).eq("id", row.investment_profile_id).is("owner_user_id", null);
    changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investor_onboardings", id: row.id, field: "person_id", from: row.person_id, to: own.id, source: "harmonious", actor: actor.userId });
  } else if (row.person_id) {
    const { error } = await db().from("persons").update({ user_id: userId, updated_at: nowIso() }).eq("id", row.person_id).is("user_id", null);
    if (error) fail(error.message);
    await db().from("investor_onboardings").update({ investor_user_id: userId }).eq("id", row.id);
    if (row.investment_profile_id) await db().from("investment_profiles").update({ owner_user_id: userId }).eq("id", row.investment_profile_id).is("owner_user_id", null);
  } else fail("This investment has no prepared person to link.");
  if (row.investment_profile_id) {
    const { data: pr } = await db().from("investment_profiles").select("id").eq("id", row.investment_profile_id).eq("owner_user_id", userId).maybeSingle();
    if (pr) await (await import("@/lib/payout-details-claim.server")).attachPayoutDetailsToAccount(userId, [pr.id]);
  }
  changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "persons", id: own?.id ?? row.person_id, field: "claimed", from: null, to: "account_linked_by_harmonious", source: "harmonious", actor: actor.userId });
  await logChanges(changes);
  await db().from("investor_record_suggestions").update({ status: "accepted", resolved_by: actor.userId, resolved_at: nowIso() }).eq("id", s.id);
  await reconcileAfter([row.id], { actorUserId: actor.userId, trigger: "account_link_resolved" });
  return { status: "accepted" };
}

const INVESTOR_EDITABLE = ["preferred_name", "phone", "address_line1", "address_line2", "city", "region", "postal_code", "country", "mailing_address"];
const FIELD_NAMES: Record<string, string> = {
  legal_first_name: "First name", legal_last_name: "Last name", preferred_name: "Preferred name", email: "Email", phone: "Phone",
  address_line1: "Address", address_line2: "Address line 2", city: "City", region: "State / region", postal_code: "Postal code", country: "Country",
  requested_amount_cents: "Investment amount", commitment_amount_cents: "Commitment amount",
};

export async function prefillForInvestor(userId: string, onboardingId: string) {
  const { row, role } = await assertOnboardingAccess(userId, onboardingId);
  if (role !== "investor") forbid("only the investor can confirm their information.");
  if (row.entry_source === "investor") return { needed: false, fields: [] };
  const [{ data: person }, { data: changes }] = await Promise.all([
    row.person_id ? db().from("persons").select("*").eq("id", row.person_id).maybeSingle() : { data: null },
    db().from("investor_record_changes").select("field, source").eq("onboarding_id", row.id).order("created_at", { ascending: true }),
  ]);
  const supplier = new Map<string, string>(); for (const c of (changes ?? []) as any[]) supplier.set(c.field, c.source);
  const fields = Object.keys(FIELD_NAMES).map((f) => ({
    key: f, label: FIELD_NAMES[f]!, value: f in (row as any) ? row[f] : person?.[f] ?? null,
    suppliedBy: supplier.get(f) ?? null, editable: INVESTOR_EDITABLE.includes(f),
  }));
  return { needed: !row.investor_confirmed_at, confirmedAt: row.investor_confirmed_at, fields };
}

export async function confirmInvestorInformation(userId: string, input: { onboardingId: string; corrections?: Record<string, string> }) {
  const { row, role } = await assertOnboardingAccess(userId, input.onboardingId);
  if (role !== "investor") forbid("only the investor can confirm their information.");
  const changes: Change[] = [];
  if (row.person_id && input.corrections) {
    const { data: cur } = await db().from("persons").select("*").eq("id", row.person_id).maybeSingle();
    const apply: Record<string, unknown> = {};
    for (const [f, v] of Object.entries(input.corrections)) {
      if (!INVESTOR_EDITABLE.includes(f) || sameValue(cur?.[f], v)) continue;
      apply[f] = v;
      changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "persons", id: row.person_id, field: f, from: cur?.[f] ?? null, to: v, source: "investor", actor: userId });
    }
    if (Object.keys(apply).length) await db().from("persons").update({ ...apply, updated_at: nowIso() }).eq("id", row.person_id);
  }
  await db().from("investor_onboardings").update({ investor_confirmed_at: nowIso(), last_activity_at: nowIso() }).eq("id", row.id);
  changes.push({ offeringId: row.offering_id, onboardingId: row.id, table: "investor_onboardings", id: row.id, field: "investor_confirmed", from: null, to: true, source: "investor", actor: userId });
  await logChanges(changes);
  await reconcileAfter([row.id], { actorUserId: userId, trigger: "investor_confirmed_information" });
  return { confirmed: true, corrected: changes.length - 1 };
}

export { planIncoming };


/**
 * A trustee/owner/signer fills their OWN blank details from their own login.
 * Exact-person only: the relationship's person must be linked to this login.
 * Blanks only (non-staff actor); existing values need Harmonious. Signed investments lock it.
 */
export async function saveMyOwnPartyDetails(userId: string, input: { onboardingId: string } & RelatedPersonDetails) {
  const { data: row } = await db().from("investor_onboardings").select("id, offering_id, investment_profile_id, removed_at").eq("id", input.onboardingId).maybeSingle();
  if (!row || row.removed_at || !row.investment_profile_id) forbid("this investment isn't available.");
  const { data: mine } = await db().from("persons").select("id").eq("user_id", userId);
  const ids = ((mine ?? []) as any[]).map((p) => p.id);
  if (!ids.length) forbid("you aren't listed on this investment.");
  const { data: rel } = await db().from("investment_profile_relationships").select("id, person_id").eq("profile_id", row!.investment_profile_id).in("person_id", ids).eq("status", "active").limit(1).maybeSingle();
  let personId: string | undefined = (rel as any)?.person_id;
  if (!personId) {
    // The investing person themselves (e.g. an individual or IRA account holder) is the
    // profile's own person, which has no separate trustee/owner relationship row.
    const { data: prof } = await db().from("investment_profiles").select("person_id").eq("id", row!.investment_profile_id).maybeSingle();
    const own = (prof as any)?.person_id as string | undefined;
    if (own && ids.includes(own)) personId = own;
  }
  if (!personId) forbid("you aren't listed on this investment.");
  if (!(await investorEditWindow(row, { allowAfterFunding: true }))) forbid("this investment is already signed; ask Harmonious to change your details.");
  const actor = { ...(await onboardingActor(userId)), isStaff: false };
  const { onboardingId: _o, ...details } = input;
  delete (details as any).email;
  const n = await writeRelatedPersonDetails(personId!, details, actor, { offeringId: row!.offering_id, onboardingId: row!.id, source: "investor" });
  if (n) await reconcileAfter([row!.id], { actorUserId: userId, trigger: "own_party_details" });
  return { ok: true, saved: n };
}
