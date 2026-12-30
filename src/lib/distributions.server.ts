/**
 * Fund Administration Phase D - server-only distribution and
 * outbound payment engine.
 *
 * This layer owns NO money truth of its own. It reads and writes through the
 * authoritative systems already built:
 *
 *   allocation_runs / capital_accounts      economic entitlement
 *   commitment_events / investor_positions  commitment and contributed capital
 *   bank_transactions                       cash actually seen at the bank
 *   bank_reconciliations                    classification, review, approval
 *   journal_entries / journal_lines         posted general ledger
 *   compliance_holds                        blocking compliance state
 *
 * The rule the whole phase turns on: money is only PAID when the provider
 * confirmation correlates, the bank activity reconciles and the journal posts.
 * Not when a screen says so, and never on a provider callback alone.
 */
import { investorDateOptions, investorTimingLabel, normalizePayoutDates, payoutDateChoiceError, payoutGroupError } from "@/lib/distribution-payout-timing";
import { selectFinalApprovalLines } from "@/lib/distribution-final-approval";
import {
  destinationSyncPlan,
  LOCKED_DISTRIBUTION_STATUSES,
  PAID_PAYMENT_STATES,
  type DestinationSyncBinding,
  type SyncInstruction,
  type SyncLine,
} from "@/lib/distribution-destination-sync";
import { currentLineLogin, identityEvidenceWithLoginCheck, identityEvidenceWithRecentClear, missingInfoItems, recordedAmlEvidence } from "@/lib/distribution-info-request";
import { taxDocumentEvidence, type DistributionTaxForm } from "@/lib/distribution-tax-evidence";
import { pendingTaxUpload, type TaxUpload } from "@/lib/tax-upload-state";
import { taxFormsForProfiles } from "@/lib/w9-reuse.server";
import { ownInvestmentError, managerReapprovalStage, basisStaleness, staleBasisOverrideError, payoutSentDateError, periodRefusesDate, payoutDestinationBlockers } from "@/lib/distributions-model";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { onboardingActor, type OnboardingActor } from "@/lib/investor-onboarding.server";
import { commitmentAsOf, type CommitmentEvent } from "@/lib/allocation-model";
import { assertNoHold } from "@/lib/compliance-holds.functions";
import { capabilitiesFor, hasOperationsEntry } from "@/lib/ops-capabilities";
import { ledgerBookForOffering } from "@/lib/accounting.server";
import { recordedReceivedCents } from "@/lib/funding-status";
import { countsInFundTotals, investmentAmountCents } from "@/lib/investment-amounts";
import {
  advanceReconciliationJournal,
  prepareReconciliationJournal,
  reverseAndCorrectReconciliation,
} from "@/lib/reconciliation.server";
import {
  batchTransitionError,
  calculateEntitlements,
  canActOnDistribution,
  capitalAccountEffect,
  changedDestinationFields,
  complianceGateBlockers,
  currentDistributionBatchId,
  investorPaymentLabel,
  matchAdvancesSettlement,
  matchOutbound,
  operationsStage,
  OPERATIONS_STAGE_LABELS,
  reversalRequestError,
  snapshotHash,
  staffCapabilityError,
  type BankCandidate,
  type DistributionAction,
  type EconomicSnapshot,
  type EvidenceState,
  checkBatchBalance,
  coolingOffSatisfied,
  coolingOffUntil,
  correlateProviderEvent,
  amountEntryChain,
  confirmationHoldFilters,
  enteredAmountError,
  managerBankEntryHighRisk,
  destinationFingerprint,
  destinationAccountKey,
  destinationMissingError,
  sameAccountOpenEntries,
  currentBankAccounts,
  distributionBucket,
  distributionCalculationIncludesOnboarding,
  distributionCalculationIncludesPosition,
  DISTRIBUTION_CALCULATION_POSITION_STATUSES,
  DISTRIBUTION_TREATMENT,
  DISTRIBUTION_TYPE_LABELS,
  executionBlockers,
  instructionChangeBlockers,
  investorSafeLine,
  isHighRiskChange,
  makerCheckerError,
  managerSafeLine,
  manualAdjustmentError,
  maskTail,
  paymentInstructionTransitionError,
  paymentTransitionError,
  pendingDistributionsNeedingRevalidation,
  selfReportEffect,
  type ApprovalChainEntry,
  type BatchStatus,
  type DestinationFields,
  type DistributionActorRole,
  type DistributionType,
  type EntitlementInput,
  type PaymentInstructionStatus,
} from "@/lib/distributions-model";

const db = () => supabaseAdmin as any;
const nowIso = () => new Date().toISOString();
const today = () => nowIso().slice(0, 10);

function forbid(message: string): never {
  throw new Error(`Forbidden: ${message}`);
}
/** Maker-checker check; a Super Admin may waive only a self-involvement conflict, with a recorded reason. */
async function chainCheck(chain: any[], step: any, userId: string, ids: Array<string | null | undefined>): Promise<string | null> {
  const err = makerCheckerError(chain, { step, actor: { userId, role: "harmonious" } });
  if (!err) return null;
  const masked = chain.map((c: any) => (c.userId === userId ? { ...c, userId: "__other__" } : c));
  if (makerCheckerError(masked, { step, actor: { userId, role: "harmonious" } })) return err;
  const { selfApprove } = await import("@/lib/self-approval.server");
  return (await selfApprove(userId, `distribution_${step}`, ids.map((x) => (x ? String(x) : null)))) ? null : err;
}

function fail(message: string): never {
  throw new Error(message);
}

// ------------------------------------------------------------- authority

type DistributionActor = OnboardingActor & { capabilities: string[] };

/**
 * Authority is resolved from authoritative role records on every call. Being
 * "staff" grants read visibility only; every action needs its own granular
 * Operations capability (see DISTRIBUTION_CAPABILITY).
 */
async function actorFor(userId: string): Promise<DistributionActor> {
  const base = await onboardingActor(userId);
  const { data: roles } = await db().from("user_roles").select("role").eq("user_id", userId);
  const list = ((roles ?? []) as { role: string }[]).map((r) => String(r.role));
  const capabilities = hasOperationsEntry(list) ? capabilitiesFor(list, { moneyPath: true }) : [];
  return {
    ...base,
    capabilities,
    isStaff: capabilities.includes("capital:see") || capabilities.includes("accounting:see"),
  };
}

async function assertStaff(userId: string, action: DistributionAction | "see" = "see") {
  const actor = await actorFor(userId);
  if (!actor.isStaff) forbid("Harmonious distribution authority is required.");
  if (action !== "see") {
    const error = staffCapabilityError(actor.capabilities, action);
    if (error) forbid(error);
  }
  return actor;
}

export async function roleForOffering(
  userId: string,
  offeringId: string,
): Promise<{ actor: DistributionActor; role: DistributionActorRole }> {
  const actor = await actorFor(userId);
  if (actor.isStaff) return { actor, role: "harmonious" };
  if (actor.managedOfferingIds.includes(offeringId)) return { actor, role: "manager" };
  return { actor, role: "investor" };
}

async function assertCan(userId: string, offeringId: string, action: DistributionAction) {
  const { actor, role } = await roleForOffering(userId, offeringId);
  const verdict = canActOnDistribution(role, action);
  if (!verdict.allowed) forbid(verdict.reason ?? "you do not have authority for this action.");
  if (role === "harmonious") {
    const error = staffCapabilityError(actor.capabilities, action);
    if (error) forbid(error);
  }
  return { actor, role };
}

/** Read access to one fund's distribution records: Harmonious, or that fund's own manager. */
async function assertSee(userId: string, offeringId: string) {
  const { actor, role } = await roleForOffering(userId, offeringId);
  if (role !== "harmonious" && role !== "manager") forbid("you do not have authority over this fund's distributions.");
  return { actor, role };
}

/** The "preparer cannot check their own work" rule becomes a separate, logged self-approval. */
async function selfStep(userId: string, action: string, ids: Array<string | null | undefined>, reason?: string) {
  const { selfApprove } = await import("@/lib/self-approval.server");
  return selfApprove(userId, action, ids, reason);
}

async function recordEvent(entry: {
  offeringId?: string | null;
  batchId?: string | null;
  distributionLineId?: string | null;
  paymentId?: string | null;
  instructionId?: string | null;
  instructionChangeId?: string | null;
  providerEventId?: string | null;
  bankTransactionId?: string | null;
  reconciliationId?: string | null;
  journalEntryId?: string | null;
  event: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  reason?: string | null;
  detail?: Record<string, unknown>;
  actorUserId: string;
  actorRole: string;
}) {
  await db().from("distribution_events").insert({
    offering_id: entry.offeringId ?? null,
    batch_id: entry.batchId ?? null,
    distribution_line_id: entry.distributionLineId ?? null,
    payment_id: entry.paymentId ?? null,
    instruction_id: entry.instructionId ?? null,
    instruction_change_id: entry.instructionChangeId ?? null,
    provider_event_id: entry.providerEventId ?? null,
    bank_transaction_id: entry.bankTransactionId ?? null,
    reconciliation_id: entry.reconciliationId ?? null,
    journal_entry_id: entry.journalEntryId ?? null,
    event: entry.event,
    from_status: entry.fromStatus ?? null,
    to_status: entry.toStatus ?? null,
    reason: entry.reason ?? null,
    detail: entry.detail ?? {},
    actor_user_id: entry.actorUserId,
    actor_role: entry.actorRole,
  });
}

async function raiseException(input: {
  offeringId?: string | null;
  batchId?: string | null;
  distributionLineId?: string | null;
  paymentId?: string | null;
  providerEventId?: string | null;
  instructionChangeId?: string | null;
  kind: string;
  severity?: string;
  owner?: string;
  detail: string;
  raisedBy: string;
}) {
  const { data } = await db()
    .from("distribution_exceptions")
    .insert({
      offering_id: input.offeringId ?? null,
      batch_id: input.batchId ?? null,
      distribution_line_id: input.distributionLineId ?? null,
      payment_id: input.paymentId ?? null,
      provider_event_id: input.providerEventId ?? null,
      instruction_change_id: input.instructionChangeId ?? null,
      kind: input.kind,
      severity: input.severity ?? "blocking",
      owner: input.owner ?? "harmonious",
      detail: input.detail,
      raised_by: input.raisedBy,
    })
    .select("id")
    .maybeSingle();
  return data?.id ? String(data.id) : null;
}

// ------------------------------------------------- payment instructions

function splitDestination(fields: DestinationFields) {
  const secured = {
    accountNumber: fields.accountNumber ?? null,
    routingNumber: fields.routingNumber ?? null,
    swift: fields.swift ?? null,
    custodianAccount: fields.custodianAccount ?? null,
  };
  return {
    secured,
    maskedAccount: maskTail(fields.accountNumber ?? fields.custodianAccount ?? null),
    maskedRouting: maskTail(fields.routingNumber ?? fields.swift ?? null),
  };
}

function destinationFromRow(row: any): DestinationFields {
  const secured = (row?.secured_details ?? {}) as Record<string, string | null>;
  return {
    method: String(row?.method ?? "wire"),
    beneficiaryName: row?.beneficiary_name ?? null,
    bankName: row?.bank_name ?? null,
    accountNumber: secured['accountNumber'] ?? null,
    routingNumber: secured['routingNumber'] ?? null,
    swift: secured['swift'] ?? null,
    custodianAccount: secured['custodianAccount'] ?? null,
    country: row?.country ?? null,
    currency: row?.currency ?? "USD",
  };
}

/** Server-only: the account key is built from the full number and never leaves the server. */
function accountRow(row: any) {
  return {
    id: String(row.id), method: String(row.method ?? "wire"), status: String(row.status ?? ""), version: Number(row.version ?? 1),
    accountKey: destinationAccountKey(destinationFromRow(row)), maskedRouting: row.masked_routing ?? null,
    profileId: row.investment_profile_id ? String(row.investment_profile_id) : null,
  };
}

/** Bank details in use, masked, each with the other methods saved for that same account. */
export function maskedCurrentAccounts(rows: any[]) {
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  return currentBankAccounts(rows.map(accountRow)).map((a) => ({ ...maskedInstruction(byId.get(a.id))!, otherMethods: a.otherMethods }));
}

/** The masked view a browser is allowed to receive. */
export function maskedInstruction(row: any) {
  if (!row) return null;
  return {
    id: String(row.id),
    version: Number(row.version ?? 1),
    method: String(row.method ?? "wire"),
    label: row.label ?? null,
    beneficiaryName: row.beneficiary_name ?? null,
    bankName: row.bank_name ?? null,
    country: row.country ?? null,
    currency: row.currency ?? "USD",
    maskedAccount: row.masked_account ?? null,
    maskedRouting: row.masked_routing ?? null,
    status: String(row.status ?? "draft"),
    verificationStatus: String(row.verification_status ?? "unverified"),
    effectiveDate: row.effective_date ?? null,
    coolingOffUntil: row.cooling_off_until ?? null,
    hasDocument: Boolean(row.instruction_document_path),
    documentName: row.instruction_document_name ?? null,
    documentUploadedAt: row.instruction_document_uploaded_at ?? null,
  };
}

export type InstructionDocumentInput = {
  fileName: string;
  contentType?: string | null | undefined;
  base64: string;
};

const MAX_INSTRUCTION_DOC_BYTES = 15 * 1024 * 1024;
const ALLOWED_DOC_MIMES = new Set(["application/pdf", "image/png", "image/jpeg", "image/jpg", "image/webp", "image/heic", "image/heif"]);
const ALLOWED_DOC_EXTS = /\.(pdf|png|jpe?g|webp|heic|heif)$/i;

export function validateInstructionDocument(doc: InstructionDocumentInput): { bytes: Buffer; safeName: string; contentType: string } {
  const safeName = doc.fileName.replace(/[^\w.\- ]+/g, "_").trim().slice(0, 120) || "wire-instructions.pdf";
  const mime = String(doc.contentType ?? "").trim().toLowerCase();
  if (!ALLOWED_DOC_MIMES.has(mime) && !ALLOWED_DOC_EXTS.test(safeName)) {
    fail("Upload a PDF or image file (PDF, PNG, JPG, WEBP or HEIC) for the official bank wire instructions.");
  }
  const bytes = Buffer.from(doc.base64, "base64");
  if (!bytes.length) fail("The uploaded bank wire instructions file is empty.");
  if (bytes.length > MAX_INSTRUCTION_DOC_BYTES) fail("Bank wire instructions files must be 15 MB or smaller.");
  const contentType = ALLOWED_DOC_MIMES.has(mime) ? mime : safeName.toLowerCase().endsWith(".pdf") ? "application/pdf" : "application/octet-stream";
  return { bytes, safeName, contentType };
}

async function assertOwnsProfile(userId: string, profileId: string | null) {
  if (!profileId) return;
  const { data } = await db()
    .from("investment_profiles")
    .select("id, owner_user_id")
    .eq("id", profileId)
    .maybeSingle();
  if (!data) fail("That investment profile was not found.");
  if (String(data.owner_user_id ?? "") !== userId) {
    forbid("that investment profile is not yours.");
  }
}

/**
 * Request a payment destination. A new or changed destination is always a
 * high-risk event: it enters verification and Harmonious review, never
 * straight into use.
 */
export async function requestPaymentInstruction(
  userId: string,
  input: {
    investorUserId?: string | null;
    investmentProfileId?: string | null;
    offeringId?: string | null;
    /** Names one investment in the fund; lets a manager or Harmonious enter details for an investor with no account yet. */
    onboardingId?: string | null;
    destination: DestinationFields;
    label?: string | null;
    instructionDocument?: InstructionDocumentInput | null;
  },
) {
  const actor = await actorFor(userId);
  let ownerId: string | null = String(input.investorUserId ?? userId);
  let namedProfileId: string | null = input.investmentProfileId ?? null;
  let namedEntry = false;
  if (input.onboardingId) {
    if (!input.offeringId) fail("Choose the fund this investor belongs to.");
    const { data: ob } = await db().from("investor_onboardings").select("id, investor_user_id, investment_profile_id")
      .eq("id", input.onboardingId).eq("offering_id", input.offeringId).is("removed_at", null).is("merged_into_onboarding_id", null).maybeSingle();
    if (!ob) forbid("that investor is not a current investor in this fund.");
    if (!actor.isStaff && String(ob.investor_user_id ?? "") !== actor.userId) {
      const { fundMembershipAllows, fundAccessDb } = await import("@/lib/fund-access.server");
      if (!(await fundMembershipAllows(await fundAccessDb(), actor.userId, input.offeringId!, "manager"))) {
        forbid("you can only enter payment details for investors in a fund you manage.");
      }
      namedEntry = true;
    }
    ownerId = ob.investor_user_id ? String(ob.investor_user_id) : null;
    namedProfileId = ob.investment_profile_id ? String(ob.investment_profile_id) : null;
    if (!ownerId && !namedProfileId) fail("This investor's record has no investing profile yet, so bank details can't be saved for them.");
  }
  const scoped = (q: any) => ownerId ? q.eq("investor_user_id", ownerId) : q.is("investor_user_id", null).eq("investment_profile_id", namedProfileId).eq("offering_id", input.offeringId);

  // A fund manager may add a first distribution destination for an investor in a
  // fund they manage. It still needs Harmonious verification, and changing an
  // approved destination stays with the investor or Harmonious.
  let managerEntry = namedEntry;
  if (!namedEntry && !input.onboardingId && !actor.isStaff && ownerId !== actor.userId && input.offeringId) {
    const { fundMembershipAllows, fundAccessDb } = await import("@/lib/fund-access.server");
    const fm = await fundMembershipAllows(await fundAccessDb(), actor.userId, input.offeringId, "manager");
    const { data: inv } = fm
      ? await db().from("investor_onboardings").select("id").eq("offering_id", input.offeringId).eq("investor_user_id", ownerId).is("removed_at", null).limit(1)
      : { data: [] as any[] };
    managerEntry = !!fm && (inv ?? []).length > 0;
  }

  if (!actor.isStaff && !managerEntry) {
    if (ownerId !== actor.userId) {
      forbid("you can only manage your own payment details.");
    }
    await assertOwnsProfile(actor.userId, input.investmentProfileId ?? null);
    // Phase D deliberately does not grant delegated transaction authority.
    const { data: delegated } = await db()
      .from("delegations")
      .select("id")
      .eq("delegate_user_id", actor.userId)
      .eq("status", "active")
      .limit(1);
    if ((delegated ?? []).length > 0 && ownerId !== actor.userId) {
      forbid("delegated authority does not extend to changing payment details.");
    }
  }

  const missing = destinationMissingError(input.destination);
  if (missing) fail(missing);

  const profileId = namedProfileId;
  const { data: current } = await scoped(db()
    .from("investor_payment_instructions")
    .select("*"))
    .eq("status", "approved")
    .order("version", { ascending: false })
    .limit(50);

  const previous =
    ((current ?? []) as any[]).find(
      (r) => String(r.investment_profile_id ?? "") === String(profileId ?? ""),
    ) ?? null;

  const fingerprint = destinationFingerprint(input.destination);
  if (previous && String(previous.fingerprint) === fingerprint) {
    fail("Those payment details are already on file and approved.");
  }

  const changedFields = changedDestinationFields(
    previous ? destinationFromRow(previous) : null,
    input.destination,
  );
  // A manager replacing details on file always takes the waiting period and Harmonious verification.
  const highRisk = managerBankEntryHighRisk(managerEntry, Boolean(previous), isHighRiskChange(changedFields));

  const { data: latest } = await scoped(db()
    .from("investor_payment_instructions")
    .select("version"))
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  const version = Number(latest?.version ?? 0) + 1;

  const { secured, maskedAccount, maskedRouting } = splitDestination(input.destination);

  // Wire and ACH into one account are the same bank details: a new save replaces the
  // investor's earlier unconfirmed entries for that account instead of piling up beside them.
  const accountKey = destinationAccountKey(input.destination);
  const { data: openRows } = await scoped(db().from("investor_payment_instructions").select("*"))
    .is("revoked_at", null).order("version", { ascending: false }).limit(50);
  const replaced = sameAccountOpenEntries(((openRows ?? []) as any[]).map((r) => ({ ...accountRow(r), row: r })), accountKey, profileId).map((r) => r.row as any);
  const carried = replaced.find((r) => r.instruction_document_path) ?? null;
  const carriedOffering = replaced.find((r) => r.offering_id)?.offering_id ?? null;

  let uploadedDoc: { path: string; name: string; uploadedAt: string } | null = null;
  if (input.instructionDocument) {
    const { bytes, safeName, contentType } = validateInstructionDocument(input.instructionDocument);
    const scopeFolder = ownerId ?? profileId ?? "investor";
    const path = `payout-instructions/${scopeFolder}/${crypto.randomUUID()}/${safeName}`;
    const up = await db().storage.from("payment-documents").upload(path, bytes, { contentType, upsert: false });
    if (up.error) fail("The bank wire instructions file couldn't be uploaded. Please try again.");
    uploadedDoc = { path, name: safeName, uploadedAt: nowIso() };
  }

  const { data: created, error } = await db()
    .from("investor_payment_instructions")
    .insert({
      investor_user_id: ownerId,
      investment_profile_id: profileId,
      offering_id: input.offeringId ?? carriedOffering ?? null,
      version,
      supersedes_id: previous?.id ?? null,
      method: input.destination.method,
      label: input.label ?? null,
      beneficiary_name: input.destination.beneficiaryName ?? null,
      bank_name: input.destination.bankName ?? null,
      country: input.destination.country ?? null,
      currency: input.destination.currency ?? "USD",
      secured_details: secured,
      masked_account: maskedAccount,
      masked_routing: maskedRouting,
      fingerprint,
      status: "pending_verification",
      verification_status: "unverified",
      cooling_off_until: highRisk ? coolingOffUntil(nowIso()) : null,
      created_by: actor.userId,
      ...(uploadedDoc ? {
        instruction_document_path: uploadedDoc.path,
        instruction_document_name: uploadedDoc.name,
        instruction_document_uploaded_at: uploadedDoc.uploadedAt,
      } : carried ? {
        instruction_document_path: carried.instruction_document_path,
        instruction_document_name: carried.instruction_document_name,
        instruction_document_uploaded_at: carried.instruction_document_uploaded_at,
      } : {}),
    })
    .select("*")
    .single();
  if (error) fail(error.message);

  if (replaced.length) {
    const ids = replaced.map((r) => String(r.id));
    await db().from("investor_payment_instructions").update({ status: "superseded", superseded_at: nowIso() }).in("id", ids).in("status", ["pending_verification", "pending_review"]);
    await db().from("payment_instruction_changes").update({ status: "cancelled" }).in("instruction_id", ids).eq("status", "requested");
    for (const r of replaced) {
      await recordEvent({
        offeringId: input.offeringId ?? carriedOffering ?? null, instructionId: String(r.id), event: "payment_instruction_superseded",
        fromStatus: String(r.status), toStatus: "superseded", reason: "Replaced by a newer save of the same bank account.",
        detail: { replacedBy: String(created.id), sameAccount: true, earlierMethod: r.method, newMethod: created.method },
        actorUserId: actor.userId, actorRole: actor.isStaff ? "harmonious" : managerEntry ? "fund_manager" : "investor",
      });
    }
  }

  const change = await db()
    .from("payment_instruction_changes")
    .insert({
      instruction_id: created.id,
      previous_instruction_id: previous?.id ?? null,
      investor_user_id: ownerId,
      investment_profile_id: profileId,
      offering_id: input.offeringId ?? null,
      change_kind: previous ? "destination_change" : "new_destination",
      risk_level: highRisk ? "high" : "standard",
      old_masked: previous?.masked_account ?? null,
      new_masked: maskedAccount,
      changed_fields: changedFields,
      status: "requested",
      cooling_off_until: highRisk ? coolingOffUntil(nowIso()) : null,
      harmonious_notified_at: nowIso(),
      requested_by: actor.userId,
    })
    .select("*")
    .single();

  await recordEvent({
    offeringId: input.offeringId ?? null,
    instructionId: String(created.id),
    instructionChangeId: String(change.data?.id ?? change.id ?? ""),
    event: "payment_instruction_requested",
    toStatus: "pending_verification",
    detail: { changedFields, highRisk, newMasked: maskedAccount, enteredByManager: managerEntry, investorHasAccount: Boolean(ownerId), hasInstructionDocument: Boolean(uploadedDoc) },
    actorUserId: actor.userId,
    actorRole: actor.isStaff ? "harmonious" : managerEntry ? "fund_manager" : "investor",
  });

  // Any pending distribution on the previous destination must be revalidated.
  if (previous) {
    const { data: lines } = await db()
      .from("distribution_lines")
      .select("id, payment_instruction_id, approval_state, payment_state")
      .eq("payment_instruction_id", previous.id);
    const affected = pendingDistributionsNeedingRevalidation(
      ((lines ?? []) as any[]).map((l) => ({
        id: String(l.id),
        paymentInstructionId: l.payment_instruction_id ? String(l.payment_instruction_id) : null,
        approvalState: String(l.approval_state),
        paymentState: String(l.payment_state),
      })),
      String(previous.id),
    );
    for (const lineId of affected) {
      await db()
        .from("distribution_lines")
        .update({ destination_verified: false, approval_state: "revalidation_required" })
        .eq("id", lineId);
      await raiseException({
        distributionLineId: lineId,
        kind: "destination_change_pending",
        detail: "The investor's payment details changed; this distribution needs re-approval.",
        raisedBy: actor.userId,
      });
      await recordEvent({
        distributionLineId: lineId,
        instructionId: String(created.id),
        event: "distribution_revalidation_required",
        reason: "Payment destination changed.",
        actorUserId: actor.userId,
        actorRole: actor.isStaff ? "harmonious" : "investor",
      });
    }
  }

  return {
    instruction: maskedInstruction(created),
    changeId: String((change.data ?? change).id),
    highRisk,
    changedFields,
    enteredForInvestor: managerEntry,
  };
}

/** Step-up authentication on the change request. */
export async function recordInstructionStepUp(userId: string, changeId: string, method: string) {
  const actor = await actorFor(userId);
  const { data: change } = await db()
    .from("payment_instruction_changes")
    .select("*")
    .eq("id", changeId)
    .maybeSingle();
  if (!change) fail("That change request was not found.");
  if (!actor.isStaff && String(change.investor_user_id) !== actor.userId) {
    forbid("that change request is not yours.");
  }
  await db()
    .from("payment_instruction_changes")
    .update({ stepup_verified_at: nowIso(), stepup_method: method, status: "stepup_verified" })
    .eq("id", changeId);
  await recordEvent({
    instructionChangeId: changeId,
    instructionId: change.instruction_id,
    event: "payment_instruction_stepup",
    toStatus: "stepup_verified",
    detail: { method },
    actorUserId: actor.userId,
    actorRole: actor.isStaff ? "harmonious" : "investor",
  });
  return { ok: true };
}

/** Harmonious records independent verification of the destination. */
export async function verifyPaymentInstruction(
  userId: string,
  input: { changeId: string; method: string; independentNoticeChannel: string },
) {
  const actor = await assertStaff(userId, "review");
  const { data: change } = await db()
    .from("payment_instruction_changes")
    .select("*")
    .eq("id", input.changeId)
    .maybeSingle();
  if (!change) fail("That change request was not found.");
  if (!change.stepup_verified_at) fail("Step-up authentication must be completed first.");

  await db()
    .from("payment_instruction_changes")
    .update({
      status: "verified",
      independent_notice_sent_at: nowIso(),
      independent_notice_channel: input.independentNoticeChannel,
      harmonious_notified_at: change.harmonious_notified_at ?? nowIso(),
    })
    .eq("id", change.id);

  await db()
    .from("investor_payment_instructions")
    .update({
      verification_status: "verified",
      verification_method: input.method,
      verified_by: actor.userId,
      verified_at: nowIso(),
      status: "pending_review",
    })
    .eq("id", change.instruction_id);

  await recordEvent({
    instructionChangeId: change.id,
    instructionId: change.instruction_id,
    event: "payment_instruction_verified",
    toStatus: "verified",
    detail: { method: input.method, channel: input.independentNoticeChannel },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { ok: true };
}

/** Harmonious reviews, then a different person approves the new destination. */
export async function reviewPaymentInstruction(userId: string, changeId: string) {
  const actor = await assertStaff(userId, "review");
  const { data: change } = await db()
    .from("payment_instruction_changes")
    .select("*")
    .eq("id", changeId)
    .maybeSingle();
  if (!change) fail("That change request was not found.");
  if (String(change.requested_by ?? "") === actor.userId && change.risk_level === "high" && !(await (await import("@/lib/self-approval.server")).selfApprove(actor.userId, "payment_instruction_review", [changeId]))) {
    fail("The person who requested this change cannot also review it.");
  }
  await db()
    .from("payment_instruction_changes")
    .update({ status: "harmonious_review", reviewed_by: actor.userId, reviewed_at: nowIso() })
    .eq("id", changeId);
  await recordEvent({
    instructionChangeId: changeId,
    instructionId: change.instruction_id,
    event: "payment_instruction_reviewed",
    toStatus: "harmonious_review",
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { ok: true };
}

export async function approvePaymentInstruction(
  userId: string,
  input: { changeId: string; waiveCoolingOff?: boolean; waiverReason?: string | null },
) {
  const actor = await assertStaff(userId, "final_approve");
  const { data: change } = await db()
    .from("payment_instruction_changes")
    .select("*")
    .eq("id", input.changeId)
    .maybeSingle();
  if (!change) fail("That change request was not found.");

  const { data: instruction } = await db()
    .from("investor_payment_instructions")
    .select("*")
    .eq("id", change.instruction_id)
    .maybeSingle();
  if (!instruction) fail("That payment destination was not found.");

  const blockers = instructionChangeBlockers({
    stepupVerifiedAt: change.stepup_verified_at ?? null,
    verificationStatus: String(instruction.verification_status ?? "unverified"),
    independentNoticeSentAt: change.independent_notice_sent_at ?? null,
    harmoniousNotifiedAt: change.harmonious_notified_at ?? null,
    reviewedBy: change.reviewed_by ?? null,
    requestedBy: change.requested_by ?? null,
    approverUserId: actor.userId,
  });
  if (blockers.length > 0) fail(blockers.join(" "));

  const transitionError = paymentInstructionTransitionError(
    String(instruction.status) as PaymentInstructionStatus,
    "approved",
  );
  if (transitionError) fail(transitionError);

  if (input.waiveCoolingOff) {
    const check = coolingOffSatisfied({
      coolingOffUntil: instruction.cooling_off_until ?? null,
      nowIso: nowIso(),
      waivedBy: actor.userId,
      waiverReason: input.waiverReason ?? null,
      requestedBy: change.requested_by ?? null,
    });
    if (!check.satisfied) fail(check.reason ?? "The cooling-off period cannot be waived.");
  }

  await db()
    .from("investor_payment_instructions")
    .update({
      status: "approved",
      approved_by: actor.userId,
      approved_at: nowIso(),
      effective_date: today(),
      cooling_off_waived_by: input.waiveCoolingOff ? actor.userId : null,
      cooling_off_waiver_reason: input.waiveCoolingOff ? (input.waiverReason ?? null) : null,
    })
    .eq("id", instruction.id);

  if (instruction.supersedes_id) {
    await db()
      .from("investor_payment_instructions")
      .update({ status: "superseded", superseded_at: nowIso() })
      .eq("id", instruction.supersedes_id);
  }

  await db()
    .from("payment_instruction_changes")
    .update({ status: "approved", approved_by: actor.userId, approved_at: nowIso() })
    .eq("id", change.id);

  await recordEvent({
    instructionChangeId: change.id,
    instructionId: instruction.id,
    event: "payment_instruction_approved",
    toStatus: "approved",
    detail: { waivedCoolingOff: Boolean(input.waiveCoolingOff) },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { ok: true };
}

export async function myPaymentInstructions(userId: string) {
  const actor = await actorFor(userId);
  const { data } = await db()
    .from("investor_payment_instructions")
    .select("*")
    .eq("investor_user_id", actor.userId)
    .order("version", { ascending: false });
  return { instructions: maskedCurrentAccounts((data ?? []) as any[]) };
}

/** Short-lived link to view the uploaded bank wire instructions copy. Owner, exact-fund manager or Harmonious staff only. */
export async function payoutInstructionDocumentUrl(userId: string, instructionId: string) {
  const actor = await actorFor(userId);
  const { data: row } = await db()
    .from("investor_payment_instructions")
    .select("id, investor_user_id, investment_profile_id, offering_id, instruction_document_path, instruction_document_name")
    .eq("id", instructionId)
    .maybeSingle();
  if (!row) fail("Those bank details were not found.");
  if (!row.instruction_document_path) fail("No bank wire instructions file is attached to these details.");
  const isOwner = Boolean(row.investor_user_id && String(row.investor_user_id) === actor.userId);
  if (!isOwner && !actor.isStaff) {
    let allowed = false;
    const { fundMembershipAllows, fundAccessDb } = await import("@/lib/fund-access.server");
    const fdb = await fundAccessDb();
    if (row.offering_id) {
      allowed = await fundMembershipAllows(fdb, actor.userId, String(row.offering_id), "manager");
    } else if (row.investor_user_id || row.investment_profile_id) {
      let q = db().from("investor_onboardings").select("offering_id").is("removed_at", null).limit(50);
      q = row.investor_user_id ? q.eq("investor_user_id", row.investor_user_id) : q.eq("investment_profile_id", row.investment_profile_id);
      const { data: obs } = await q;
      for (const ob of (obs ?? []) as any[]) {
        if (ob.offering_id && await fundMembershipAllows(fdb, actor.userId, String(ob.offering_id), "manager")) { allowed = true; break; }
      }
    }
    if (!allowed) forbid("you do not have access to this bank instructions file.");
  }
  const { data: signed, error } = await db().storage.from("payment-documents").createSignedUrl(String(row.instruction_document_path), 600);
  if (error || !signed?.signedUrl) fail("That bank instructions file could not be opened. Please try again.");
  return { url: signed.signedUrl, fileName: String(row.instruction_document_name ?? "wire-instructions") };
}

// ------------------------------------------------------ economic inputs

async function commitmentStateFor(positionIds: string[]) {
  const map = new Map<string, ReturnType<typeof commitmentAsOf>>();
  if (positionIds.length === 0) return map;
  const { data } = await db()
    .from("commitment_events")
    .select("position_id, event_type, amount_cents, effective_date")
    .in("position_id", positionIds);
  const grouped = new Map<string, CommitmentEvent[]>();
  for (const row of (data ?? []) as any[]) {
    const key = String(row.position_id);
    grouped.set(key, [
      ...(grouped.get(key) ?? []),
      {
        eventType: row.event_type,
        amountCents: Number(row.amount_cents),
        effectiveDate: String(row.effective_date),
      },
    ]);
  }
  for (const id of positionIds) map.set(id, commitmentAsOf(grouped.get(id) ?? []));
  return map;
}

/** Latest finalized capital account per position - authoritative, not recomputed. */
async function capitalAccountsFor(offeringId: string) {
  const { data } = await db()
    .from("capital_accounts")
    .select("position_id, ending_capital_cents, ownership_pct, period_end, finalized_at, class_id")
    .eq("offering_id", offeringId)
    .order("period_end", { ascending: false });
  const map = new Map<string, any>();
  for (const row of (data ?? []) as any[]) {
    const key = String(row.position_id ?? "");
    if (!key || map.has(key)) continue;
    map.set(key, row);
  }
  return map;
}

/** Cash the fund actually has, from posted ledger lines on the cash account. */
async function availableCashCents(offeringId: string) {
  const { data: book } = await db()
    .from("ledger_books")
    .select("id")
    .eq("offering_id", offeringId)
    .eq("domain", "fund_accounting")
    .maybeSingle();
  if (!book?.id) return 0;
  const { data: account } = await db()
    .from("chart_of_accounts")
    .select("id")
    .eq("book_id", book.id)
    .eq("code", "1000")
    .maybeSingle();
  if (!account?.id) return 0;
  const { data: lines } = await db()
    .from("journal_lines")
    .select("debit_cents, credit_cents, journal_entries!inner(status)")
    .eq("account_id", account.id)
    .eq("journal_entries.status", "posted");
  return ((lines ?? []) as any[]).reduce(
    (sum, l) => sum + Number(l.debit_cents ?? 0) - Number(l.credit_cents ?? 0),
    0,
  );
}

// -------------------------------------------------------------- batches

/**
 * Propose a distribution. Investor amounts are derived from the fund's
 * approved economics - nobody types them in.
 */
export async function proposeDistribution(
  userId: string,
  input: {
    offeringId: string;
    distributionType: DistributionType;
    declaredAmountCents: number;
    reserveCents?: number;
    title?: string | null;
    purpose?: string | null;
    sourceProceeds?: string | null;
    recordDate?: string | null;
    effectiveDate?: string | null;
    paymentDate?: string | null;
    allocationRunId?: string | null;
    useWaterfall?: boolean;
    investorConfirmationRequired?: boolean;
  },
) {
  const { actor, role } = await assertCan(userId, input.offeringId, "prepare");

  const [{ data: positions }, { data: onboardings }, capitalAccounts] = await Promise.all([
    db()
      .from("investor_positions")
      .select("id, investor_user_id, investment_profile_id, display_name, class_id, status, is_gp")
      .eq("offering_id", input.offeringId)
      .in("status", [...DISTRIBUTION_CALCULATION_POSITION_STATUSES]),
    db()
      .from("investor_onboardings")
      .select("id, position_id, person_id, investor_user_id, investment_profile_id, stage, removed_at, merged_into_onboarding_id, is_test_investor, funding_status, funded_amount_cents, accepted_amount_cents, commitment_amount_cents, requested_amount_cents")
      .eq("offering_id", input.offeringId)
      .is("removed_at", null)
      .is("merged_into_onboarding_id", null)
      .eq("is_test_investor", false),
    capitalAccountsFor(input.offeringId),
  ]);

  const rows = ((positions ?? []) as any[]).filter((r) =>
    distributionCalculationIncludesPosition(r.status == null ? null : String(r.status)),
  );
  const coveredPositionIds = new Set(rows.map((r) => String(r.id)));
  const coveredProfileIds = new Set(rows.map((r) => r.investment_profile_id).filter(Boolean).map(String));
  const extraOnboardings = ((onboardings ?? []) as any[]).filter((o) => {
    if (!countsInFundTotals(o)) return false;
    if (o.position_id && coveredPositionIds.has(String(o.position_id))) return false;
    if (!o.position_id && o.investment_profile_id && coveredProfileIds.has(String(o.investment_profile_id))) return false;
    const received = recordedReceivedCents(o.funding_status, Number(o.funded_amount_cents ?? 0)) ?? 0;
    return distributionCalculationIncludesOnboarding({ ...o, receivedCents: received });
  });
  if (rows.length === 0 && extraOnboardings.length === 0) fail("This fund has no investors to distribute to.");
  const commitments = await commitmentStateFor(rows.map((r) => String(r.id)));

  let waterfall = new Map<string, number>();
  if (input.allocationRunId) {
    const { data: run } = await db()
      .from("allocation_runs")
      .select("id, status, offering_id")
      .eq("id", input.allocationRunId)
      .maybeSingle();
    if (!run) fail("That allocation run was not found.");
    if (String(run.offering_id) !== input.offeringId) fail("That allocation run belongs to another fund.");
    if (!["approved", "finalized"].includes(String(run.status))) {
      fail("A distribution must start from an approved allocation run.");
    }
    const { data: allocLines } = await db()
      .from("allocation_lines")
      .select("position_id, ending_capital_cents, ownership_pct")
      .eq("run_id", input.allocationRunId);
    waterfall = new Map(
      ((allocLines ?? []) as any[]).map((l) => [
        String(l.position_id),
        Number(l.ending_capital_cents ?? 0),
      ]),
    );
    // Pilot M11: ownership comes from the selected run's capital accounts, not "latest".
    const { data: runAccounts } = await db()
      .from("capital_accounts")
      .select("position_id, ending_capital_cents, ownership_pct, period_end, finalized_at, class_id")
      .eq("allocation_run_id", input.allocationRunId);
    if ((runAccounts ?? []).length) {
      capitalAccounts.clear();
      for (const a of (runAccounts ?? []) as any[]) if (a.position_id) capitalAccounts.set(String(a.position_id), a);
    }
  }
  const basisAsOf = [...capitalAccounts.values()].map((a: any) => String(a.period_end ?? "")).filter(Boolean).sort().at(-1) ?? null;
  const { data: activityRows } = await db()
    .from("commitment_events")
    .select("event_type, amount_cents, effective_date")
    .eq("offering_id", input.offeringId)
    .gt("effective_date", basisAsOf ?? "1900-01-01");
  const { data: priorDists } = await db()
    .from("distribution_batches")
    .select("effective_date, total_gross_cents, status")
    .eq("offering_id", input.offeringId)
    .in("status", ["approved", "executing", "completed"])
    .gt("effective_date", basisAsOf ?? "1900-01-01");
  const staleness = basisStaleness({
    basisAsOf,
    effectiveDate: input.effectiveDate ?? today(),
    activity: [
      ...((activityRows ?? []) as any[]).map((r) => ({ date: String(r.effective_date), type: String(r.event_type), amountCents: Number(r.amount_cents ?? 0) })),
      ...((priorDists ?? []) as any[]).map((r) => ({ date: String(r.effective_date), type: "distribution", amountCents: Number(r.total_gross_cents ?? 0) })),
    ],
  });

  let extraNames = new Map<string, string>();
  if (extraOnboardings.length > 0) {
    const profIds = [...new Set(extraOnboardings.map((o) => o.investment_profile_id).filter(Boolean).map(String))];
    const persIds = [...new Set(extraOnboardings.map((o) => o.person_id).filter(Boolean).map(String))];
    const none = { data: [] as any[] };
    const [profs, pers] = await Promise.all([
      profIds.length ? db().from("investment_profiles").select("id, display_label, legal_name").in("id", profIds) : none,
      persIds.length ? db().from("persons").select("id, preferred_name, legal_first_name, legal_last_name").in("id", persIds) : none,
    ]);
    const profById = new Map(((profs.data ?? []) as any[]).map((p) => [String(p.id), String(p.display_label || p.legal_name || "").trim()]));
    const persById = new Map(((pers.data ?? []) as any[]).map((p) => [
      String(p.id),
      String(p.preferred_name || [p.legal_first_name, p.legal_last_name].filter(Boolean).join(" ")).trim(),
    ]));
    extraNames = new Map(extraOnboardings.map((o) => [
      String(o.id),
      (o.investment_profile_id ? profById.get(String(o.investment_profile_id)) : "") ||
      (o.person_id ? persById.get(String(o.person_id)) : "") ||
      "Investor",
    ]));
  }

  const entitlementInput: EntitlementInput[] = [
    ...rows.map((r) => {
      const account = capitalAccounts.get(String(r.id));
      const commitment = commitments.get(String(r.id));
      return {
        positionId: String(r.id),
        investorUserId: r.investor_user_id ? String(r.investor_user_id) : null,
        investmentProfileId: r.investment_profile_id ? String(r.investment_profile_id) : null,
        displayName: r.display_name ?? null,
        classId: r.class_id ? String(r.class_id) : null,
        commitmentCents: Number(commitment?.currentCommitmentCents ?? 0),
        contributedCents: Number(commitment?.contributedCents ?? 0),
        capitalAccountCents: Number(account?.ending_capital_cents ?? 0),
        ownershipBps: Math.round(Number(account?.ownership_pct ?? 0) * 100),
        waterfallCents: waterfall.get(String(r.id)) ?? null,
      };
    }),
    ...extraOnboardings.map((o) => ({
      positionId: null,
      investorUserId: o.investor_user_id ? String(o.investor_user_id) : null,
      investmentProfileId: o.investment_profile_id ? String(o.investment_profile_id) : null,
      displayName: extraNames.get(String(o.id)) ?? "Investor",
      classId: null,
      commitmentCents: investmentAmountCents(o) ?? 0,
      contributedCents: recordedReceivedCents(o.funding_status, Number(o.funded_amount_cents ?? 0)) ?? 0,
      capitalAccountCents: 0,
      ownershipBps: 0,
      waterfallCents: null,
    })),
  ];

  const entitlement = calculateEntitlements({
    declaredAmountCents: input.declaredAmountCents - Math.max(0, input.reserveCents ?? 0),
    distributionType: input.distributionType,
    lines: entitlementInput,
    useWaterfall: input.useWaterfall === true && waterfall.size > 0,
  });
  if (entitlement.error) fail(entitlement.error);

  const { data: lastBatch } = await db()
    .from("distribution_batches")
    .select("batch_number")
    .eq("offering_id", input.offeringId)
    .order("batch_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const batchNumber = Number(lastBatch?.batch_number ?? 0) + 1;

  const { data: batch, error } = await db()
    .from("distribution_batches")
    .insert({
      offering_id: input.offeringId,
      batch_number: batchNumber,
      version: 1,
      title: input.title ?? `Distribution #${batchNumber}`,
      purpose: input.purpose ?? null,
      distribution_type: input.distributionType,
      allocation_run_id: input.allocationRunId ?? null,
      basis_source: input.allocationRunId
        ? `allocation_run:${input.allocationRunId}`
        : rows.length === 0
          ? "investor_onboardings"
          : "latest_capital_accounts",
      basis_as_of: basisAsOf,
      basis_stale: staleness.stale,
      basis_stale_detail: { reason: staleness.reason, laterActivity: staleness.laterActivity },
      source_proceeds: input.sourceProceeds ?? null,
      record_date: input.recordDate ?? null,
      effective_date: input.effectiveDate ?? today(),
      payment_date: input.paymentDate ?? null,
      declared_amount_cents: input.declaredAmountCents,
      reserve_cents: Math.max(0, input.reserveCents ?? 0),
      status: "draft",
      prepared_by: actor.userId,
      prepared_at: nowIso(),
      recipient_count: entitlement.lines.length,
    })
    .select("*")
    .single();
  if (error) fail(error.message);

  const treatment = DISTRIBUTION_TREATMENT[input.distributionType];

  let totalGross = 0;
  let totalNet = 0;

  for (const line of entitlement.lines) {
    // Fund distributions are reported on K-1s: nothing is withheld.
    const netCents = line.grossCents;

    const instruction = line.investorUserId
      ? (
          await db()
            .from("investor_payment_instructions")
            .select("*")
            .eq("investor_user_id", line.investorUserId)
            .eq("status", "approved")
            .order("version", { ascending: false })
            .limit(1)
            .maybeSingle()
        ).data
      : line.investmentProfileId
        ? (
            // Details a manager or Harmonious entered before the investor created an account.
            await db()
              .from("investor_payment_instructions")
              .select("*")
              .is("investor_user_id", null)
              .eq("investment_profile_id", line.investmentProfileId)
              .eq("offering_id", input.offeringId)
              .eq("status", "approved")
              .order("version", { ascending: false })
              .limit(1)
              .maybeSingle()
          ).data
        : null;

    const { error: lineError } = await db()
      .from("distribution_lines")
      .insert({
        batch_id: batch.id,
        offering_id: input.offeringId,
        position_id: line.positionId,
        investment_profile_id: line.investmentProfileId,
        investor_user_id: line.investorUserId,
        display_name: line.displayName,
        investor_class_id: line.classId,
        distribution_type: input.distributionType,
        entitlement_basis: line.basis,
        entitlement_detail: {
          basis: line.basis,
          ownershipSource: input.allocationRunId ?? "capital_account",
        },
        commitment_cents: line.commitmentCents,
        contributed_cents: line.contributedCents,
        capital_account_cents: line.capitalAccountCents,
        gross_cents: line.grossCents,
        withholding_cents: 0,
        withholding_status: "client_responsible",
        withholding_suggested_cents: 0,
        fee_cents: 0,
        net_cents: netCents,
        characterization: {
          character: treatment.defaultCharacter,
          source: "distribution_type_default",
          taxReportable: treatment.taxReportable,
        },
        payment_method: instruction?.method ?? null,
        payment_instruction_id: instruction?.id ?? null,
        payment_instruction_version: instruction?.version ?? null,
        destination_verified: instruction?.verification_status === "verified",
        investor_confirmation_required: Boolean(input.investorConfirmationRequired),
        approval_state: "draft",
        effective_date: input.effectiveDate ?? today(),
      });
    if (lineError) fail("Could not save the distribution investor lines.");

    totalGross += line.grossCents;
    totalNet += netCents;
  }

  const balance = checkBatchBalance({
    lines: [{ grossCents: totalGross, withholdingCents: 0, feeCents: 0, netCents: totalNet }],
    declaredAmountCents: input.declaredAmountCents,
    reserveCents: Math.max(0, input.reserveCents ?? 0),
  });

  await db()
    .from("distribution_batches")
    .update({
      total_gross_cents: totalGross,
      total_withholding_cents: 0,
      total_fee_cents: 0,
      total_net_cents: totalNet,
      balances: balance.balances,
      balance_detail: balance,
    })
    .eq("id", batch.id);

  await recordEvent({
    offeringId: input.offeringId,
    batchId: String(batch.id),
    event: "distribution_prepared",
    toStatus: "draft",
    detail: {
      declaredAmountCents: input.declaredAmountCents,
      totalGross,
      totalNet,
      balances: balance.balances,
      recipients: entitlement.lines.length,
    },
    actorUserId: actor.userId,
    actorRole: role,
  });

  return { batchId: String(batch.id), balance, recipients: entitlement.lines.length };
}

// ------------------------------------------------ D1 compliance evidence

const CLEAR_STATUSES = ["cleared", "clear", "passed", "approved", "verified", "accepted", "received", "valid", "on_file", "reviewed"];
const BLOCKED_STATUSES = ["rejected", "failed", "blocked", "declined", "hit", "confirmed_match"];

function evidenceFrom(status: string | null | undefined): EvidenceState {
  if (!status) return "unknown";
  const v = String(status).toLowerCase();
  if (CLEAR_STATUSES.includes(v)) return "clear";
  if (BLOCKED_STATUSES.includes(v)) return "blocked";
  if (v === "expired") return "expired";
  return "unknown";
}

async function taxEvidenceForLine(line: any, batch: any, preloadedForms?: DistributionTaxForm[]): Promise<EvidenceState> {
  const d = db();
  const profileId = line.investment_profile_id ? String(line.investment_profile_id) : null;
  let taxQuery = d.from("investor_tax_profiles").select("documentation_status, documentation_expires_on").order("updated_at", { ascending: false }).limit(1);
  taxQuery = profileId ? taxQuery.eq("investment_profile_id", profileId) : taxQuery.eq("investor_user_id", line.investor_user_id ?? "00000000-0000-0000-0000-000000000000");
  let onboardingQuery = d.from("investor_onboardings")
    .select("id, offering_id, investment_profile_id, investor_user_id, person_id")
    .eq("offering_id", batch.offering_id).is("removed_at", null)
    .order("updated_at", { ascending: false }).limit(1);
  if (profileId) onboardingQuery = onboardingQuery.eq("investment_profile_id", profileId);
  else if (line.investor_user_id) onboardingQuery = onboardingQuery.eq("investor_user_id", line.investor_user_id);
  else onboardingQuery = onboardingQuery.eq("id", "00000000-0000-0000-0000-000000000000");
  const [{ data: tax }, loadedForms, { data: onboarding }] = await Promise.all([
    taxQuery.maybeSingle(),
    preloadedForms !== undefined ? Promise.resolve(preloadedForms) : profileId ? taxFormsForProfiles(d, [profileId]) : Promise.resolve([]),
    onboardingQuery.maybeSingle(),
  ]);
  const forms = loadedForms;
  const { data: uploadRows } = onboarding
    ? await d.from("investor_documents")
      .select("id, onboarding_id, investment_profile_id, user_id, prepared_for_person_id, doc_kind, review_status, file_name")
      .eq("onboarding_id", onboarding.id).eq("doc_kind", "tax_form").order("uploaded_at", { ascending: false })
    : { data: [] };
  const completedOutside = onboarding
    ? pendingTaxUpload(((uploadRows ?? []) as TaxUpload[]).filter((row) => row.review_status === "completed_outside"), onboarding)
    : null;
  const profileState: EvidenceState = !tax
    ? "missing"
    : tax.documentation_expires_on && String(tax.documentation_expires_on) < today()
      ? "expired"
      : evidenceFrom(tax.documentation_status);
  return taxDocumentEvidence({ profileState, profileId, forms, completedOutside, today: today() });
}

async function activeLineHolds(line: any, batch: any): Promise<{ scope: string; reason: string }[]> {
  const { data, error } = await db()
    .from("compliance_holds")
    .select("scope, reason")
    .eq("status", "active")
    .or(
      [
        `offering_id.eq.${batch.offering_id}`,
        line.investor_user_id ? `subject_user_id.eq.${line.investor_user_id}` : null,
      ]
        .filter(Boolean)
        .join(","),
    );
  if (error || !data) fail("Compliance holds could not be verified. Retry before continuing.");
  return data;
}

/**
 * Reads the authoritative identity, AML, sanctions and tax records for one
 * line. Anything that has no authoritative record comes back "unknown", which
 * the gate turns into REVIEW_REQUIRED - never an assumed pass.
 */
async function identityEvidenceForLine(line: any, batch: any, taxForms?: DistributionTaxForm[]) {
  const out = { kyc: "unknown" as EvidenceState, aml: "unknown" as EvidenceState, sanctions: "unknown" as EvidenceState, taxDocument: "missing" as EvidenceState };
  const profileId = line.investment_profile_id ? String(line.investment_profile_id) : null;
  if (profileId || line.investor_user_id) {
    let onboardingQuery = db()
      .from("investor_onboardings")
      .select("person_id")
      .eq("offering_id", batch.offering_id)
      .is("removed_at", null)
      .not("person_id", "is", null)
      .order("updated_at", { ascending: false })
      .limit(1);
    onboardingQuery = profileId
      ? onboardingQuery.eq("investment_profile_id", profileId)
      : onboardingQuery.eq("investor_user_id", line.investor_user_id);
    const { data: onboarding } = await onboardingQuery.maybeSingle();
    if (onboarding?.person_id) {
      const [{ data: checks }, { data: person }, { data: loginChecks }] = await Promise.all([
        db()
          .from("identity_check_results")
          .select("check_kind, harmonious_status, evaluated_at")
          .eq("person_id", onboarding.person_id)
          .order("evaluated_at", { ascending: false }),
        db()
          .from("persons")
          .select("kyc_status, kyc_verified_at, identity_verified_at, aml_status, aml_screened_at")
          .eq("id", onboarding.person_id)
          .maybeSingle(),
        // Same lookup as the investor record: the person record or the person's own login.
        import("@/lib/distribution-identity.server").then(async (m) => ({ data: (await m.loginChecksByPerson([String(onboarding.person_id)])).get(String(onboarding.person_id)) ?? [] })),
      ]);
      const latest = (kind: string) => ((checks ?? []) as any[]).find((c) => String(c.check_kind) === kind);
      const identity = latest("identity");
      out.kyc = identityEvidenceWithLoginCheck(
        identityEvidenceWithRecentClear(
          evidenceFrom(identity?.harmonious_status),
          person?.kyc_status,
          person?.kyc_verified_at ?? person?.identity_verified_at,
        ),
        (loginChecks ?? []) as any[],
      );
      out.aml = recordedAmlEvidence(
        evidenceFrom(latest("aml")?.harmonious_status),
        person?.aml_status,
        person?.aml_screened_at,
      );
      // The AML screening is the sanctions-list screening; a sanctions hold overrides it below.
      out.sanctions = out.aml;
    }
  }
  for (const hold of await activeLineHolds(line, batch)) {
    if (hold.reason === "sanctions_concern") out.sanctions = "blocked";
    if (hold.reason === "aml_concern") out.aml = "blocked";
  }
  out.taxDocument = await taxEvidenceForLine(line, batch, taxForms);
  return out;
}

/**
 * An investor who was asked to confirm their information and has not confirmed has their
 * payment wait, unless Harmonious released the hold with a reason. Fails closed.
 */
async function informationConfirmationHold(line: any, batch: any): Promise<string | null> {
  const offeringId = String(batch.offering_id);
  const filters = confirmationHoldFilters(line);
  if (!filters.length) return "This payment is not linked to an investor record, so its information confirmation cannot be checked.";
  const { data: obs, error } = await db().from("investor_onboardings").select("id").eq("offering_id", offeringId).is("removed_at", null).or(filters.join(","));
  if (error) fail("The investor's information confirmation could not be checked. Retry before continuing.");
  const ids = ((obs ?? []) as any[]).map((o) => String(o.id));
  if (!ids.length) return null;
  const { data: open, error: openError } = await db().from("investor_information_confirmations").select("id")
    .eq("offering_id", offeringId).in("onboarding_id", ids).is("confirmed_at", null).is("hold_overridden_at", null).limit(1);
  if (openError) fail("The investor's information confirmation could not be checked. Retry before continuing.");
  if (!open?.length) return null;
  const { CONFIRMATION_HOLD_MESSAGE } = await import("@/lib/investor-info-confirmation");
  return CONFIRMATION_HOLD_MESSAGE;
}

async function openMaterialAccountingExceptions(offeringId: string) {
  const { count } = await db()
    .from("accounting_exceptions")
    .select("id", { count: "exact", head: true })
    .eq("offering_id", offeringId)
    .eq("is_material", true)
    .neq("status", "resolved");
  return Number(count ?? 0);
}

function economicSnapshotFor(batch: any, lines: any[]): EconomicSnapshot {
  return {
    allocationRunId: batch.allocation_run_id ?? null,
    navVersionId: batch.nav_version_id ?? null,
    distributionType: String(batch.distribution_type ?? "ordinary"),
    calculatedAt: nowIso(),
    lines: lines.map((l) => {
      const isRoc = String(l.distribution_type ?? batch.distribution_type) === "return_of_capital";
      const detail = (l.entitlement_detail ?? {}) as Record<string, any>;
      return {
        lineId: String(l.id),
        investorUserId: l.investor_user_id ?? null,
        investmentProfileId: l.investment_profile_id ?? null,
        positionId: l.position_id ?? null,
        grossCents: Number(l.gross_cents),
        returnOfCapitalCents: isRoc ? Number(l.gross_cents) : (typeof detail['returnOfCapitalCents'] === "number" ? detail['returnOfCapitalCents'] : null),
        incomeGainCents: isRoc ? 0 : (typeof detail['incomeGainCents'] === "number" ? detail['incomeGainCents'] : null),
        withholdingCents: Number(l.withholding_cents),
        feeCents: Number(l.fee_cents ?? 0),
        netCents: Number(l.net_cents),
        capitalAccountSource: l.capital_account_cents != null ? `capital_account_cents:${l.capital_account_cents}` : null,
      };
    }),
  };
}

async function batchRow(batchId: string) {
  const { data } = await db().from("distribution_batches").select("*").eq("id", batchId).maybeSingle();
  if (!data) fail("That distribution was not found.");
  return data;
}

function approvalChain(batch: any): ApprovalChainEntry[] {
  const chain: ApprovalChainEntry[] = [];
  if (batch.prepared_by) {
    chain.push({ step: "prepared", userId: String(batch.prepared_by), at: batch.prepared_at ?? "" });
  }
  if (batch.requested_by) {
    chain.push({ step: "requested", userId: String(batch.requested_by), at: batch.requested_at ?? "" });
  }
  if (batch.reviewed_by) {
    chain.push({ step: "reviewed", userId: String(batch.reviewed_by), at: batch.reviewed_at ?? "" });
  }
  if (batch.manager_approved_by) {
    chain.push({
      step: "manager_approved",
      userId: String(batch.manager_approved_by),
      at: batch.manager_approved_at ?? "",
    });
  }
  if (batch.final_approved_by) {
    chain.push({
      step: "final_approved",
      userId: String(batch.final_approved_by),
      at: batch.final_approved_at ?? "",
    });
  }
  if (batch.executed_by) {
    chain.push({ step: "executed", userId: String(batch.executed_by), at: batch.executed_at ?? "" });
  }
  return chain;
}

async function moveBatch(
  batch: any,
  to: BatchStatus,
  patch: Record<string, unknown>,
  actorUserId: string,
  actorRole: string,
  event: string,
  reason?: string | null,
) {
  const error = batchTransitionError(String(batch.status) as BatchStatus, to);
  if (error) fail(error);
  await db()
    .from("distribution_batches")
    .update({ status: to, ...patch })
    .eq("id", batch.id);
  await recordEvent({
    offeringId: batch.offering_id,
    batchId: String(batch.id),
    event,
    fromStatus: String(batch.status),
    toStatus: to,
    reason: reason ?? null,
    actorUserId,
    actorRole,
  });
  return { status: to };
}

export async function requestDistribution(userId: string, batchId: string) {
  const batch = await batchRow(batchId);
  const { actor, role } = await assertCan(userId, String(batch.offering_id), "request");
  return moveBatch(
    batch,
    "proposed",
    { requested_by: actor.userId, requested_at: nowIso() },
    actor.userId,
    role,
    "distribution_requested",
  );
}

export async function reviewDistribution(userId: string, batchId: string) {
  const batch = await batchRow(batchId);
  const { actor, role: reviewRole } = await assertCan(userId, String(batch.offering_id), "review");
  if (!batch.balances) fail("This distribution does not balance to the cent and cannot be reviewed.");
  // A review is recorded once and never by the person who prepared or requested it.
  if (String(batch.status) !== "proposed" || batch.reviewed_by) {
    fail("This distribution has already been reviewed.");
  }
  const chainError = await chainCheck(approvalChain(batch), "reviewed", actor.userId, [batch.id]);
  if (chainError) fail(chainError);
  const moved = await moveBatch(
    batch,
    "harmonious_review",
    { reviewed_by: actor.userId, reviewed_at: nowIso() },
    actor.userId,
    reviewRole,
    "distribution_reviewed",
  );
  // The review is already saved. Email delivery is best-effort and never changes approval authority.
  const notification = await emailManagersApprovalNeeded(batch, actor.userId, reviewRole);
  return { ...moved, notification };
}

/**
 * Tells every exact-fund manager that a distribution needs their approval, and keeps a record of it.
 * A correction sends one fresh notice per manager per day and total. Never approves, notifies investors or pays.
 */
async function emailManagersApprovalNeeded(batch: any, actorUserId: string, actorRole: string, corrected?: string) {
  const { notifyFundReview } = await import("./fund-review-notify.server");
  const notification = await notifyFundReview("distribution", String(batch.id), corrected ? { corrected } : {});
  const n = notification as { recipients?: number; eligible?: number; failed?: number; suppressed?: number; skipped?: number };
  await recordEvent({
    offeringId: batch.offering_id,
    batchId: String(batch.id),
    event: corrected ? "distribution_manager_correction_emailed" : "distribution_manager_approval_emailed",
    detail: { emailed: n.recipients ?? 0, eligible: n.eligible ?? 0, failed: n.failed ?? 0, suppressed: n.suppressed ?? 0, skipped: n.skipped ?? 0 },
    actorUserId,
    actorRole,
  }).catch(() => console.error("[distribution] manager notice record unavailable"));
  return notification;
}

/** Retry the current review's manager notice only; never repeat or bypass review. */
export async function sendDistributionManagerReview(userId: string, batchId: string) {
  const batch = await batchRow(batchId);
  const { actor, role } = await assertCan(userId, String(batch.offering_id), "request");
  if (!batch.reviewed_by || !["harmonious_review", "manager_approval"].includes(String(batch.status)) || batch.manager_approved_by || batch.final_approved_by) {
    fail("A recorded Harmonious review and pending manager approval are required before emailing fund managers.");
  }
  const notification = await emailManagersApprovalNeeded(batch, actor.userId, role);
  return { notification };
}

export async function managerApproveDistribution(userId: string, batchId: string) {
  const batch = await batchRow(batchId);
  const { actor, role } = await roleForOffering(userId, String(batch.offering_id));
  const verdict = canActOnDistribution(role, "manager_approve");
  if (!verdict.allowed) forbid(verdict.reason ?? "you cannot approve this distribution.");
  if (String(batch.status) === "harmonious_review") {
    await moveBatch(batch, "manager_approval", {}, actor.userId, role, "distribution_sent_to_manager");
    batch.status = "manager_approval";
  }
  if (String(batch.status) !== "manager_approval") {
    fail("This distribution is not waiting on manager approval.");
  }
  await db()
    .from("distribution_batches")
    .update({ manager_approved_by: actor.userId, manager_approved_at: nowIso() })
    .eq("id", batch.id);
  await recordEvent({
    offeringId: batch.offering_id,
    batchId: String(batch.id),
    event: "distribution_manager_approved",
    toStatus: "manager_approval",
    actorUserId: actor.userId,
    actorRole: role,
  });
  // The approval stands whatever happens to the emails; each outcome is recorded per investor.
  const info = await sendDistributionInfoRequests(String(batch.id), { userId: actor.userId, role }).catch((error) => {
    console.error("[distribution-info-request] could not send after approval", batch.id, error);
    return { needed: 0, sent: 0 };
  });
  return { ok: true, informationNeeded: info.needed, informationRequested: info.sent };
}

/** The investor confirms their own details where the workflow requires it. */
/**
 * The investor confirms their own payout details for one distribution line: the bank account on file
 * (for cash) and the brokerage/custodian account (for shares). This completes Verify for that line.
 * Bank-detail changes still go through the payout-instruction controls (step-up, cooling-off); approvals are unchanged.
 */
export async function investorConfirmDistribution(userId: string, lineId: string, shareDestination?: string | null) {
  const actor = await actorFor(userId);
  const { data: line } = await db().from("distribution_lines").select("*").eq("id", lineId).maybeSingle();
  if (!line) fail("That distribution was not found.");
  if (String(line.investor_user_id ?? "") !== actor.userId) {
    forbid("that distribution belongs to another investor.");
  }
  const batch = await batchRow(String(line.batch_id));
  if (["approved", "executing", "completed", "superseded", "cancelled"].includes(String(batch.status)) || String(line.approval_state ?? "") === "approved") {
    fail("This distribution is already approved; your details can no longer be changed here.");
  }
  const kind = String(batch.distribution_kind ?? "cash");
  const needsCash = kind !== "shares" && Number(line.cash_cents ?? line.net_cents ?? 0) > 0;
  const needsShares = kind !== "cash" && Number(line.shares_allocated ?? 0) > 0;
  const patch: Record<string, unknown> = { investor_confirmed_at: nowIso() };
  if (needsCash) {
    const { data: instr } = await db().from("investor_payment_instructions").select("id, version, method, status, verification_status, cooling_off_until")
      .eq("investor_user_id", actor.userId).eq("offering_id", line.offering_id)
      .in("status", ["active", "approved", "verified"]).is("revoked_at", null).is("superseded_at", null)
      .order("version", { ascending: false }).limit(1);
    const i = (instr ?? [])[0] as any;
    if (!i) fail("Add your payout bank account below first. It becomes usable once its safety checks finish.");
    // Pilot-readiness fix: only an independently verified destination may be bound to a payout line.
    if (String(i.verification_status ?? "") !== "verified") fail("Your payout bank account has not been verified by Harmonious yet. It can be used once verification finishes.");
    if (i.cooling_off_until && new Date(i.cooling_off_until) > new Date()) fail("Your new bank account is still in its safety waiting period. Try again after it ends.");
    Object.assign(patch, { payment_instruction_id: i.id, payment_instruction_version: i.version, payment_method: i.method, destination_verified: true });
  }
  if (needsShares) {
    const d = String(shareDestination ?? "").trim();
    if (d.length < 4) fail("Enter the brokerage or custodian account where your shares should go.");
    patch["share_destination"] = d.slice(0, 200);
  }
  await db().from("distribution_lines").update(patch).eq("id", lineId);
  await recordEvent({
    offeringId: line.offering_id,
    batchId: line.batch_id,
    distributionLineId: lineId,
    event: "distribution_investor_confirmed",
    actorUserId: actor.userId,
    actorRole: "investor",
  });
  return { ok: true, ...selfReportEffect() };
}

/** Whether a bank transfer is already recorded for a line. */
async function linePaid(lineId: string) {
  const { data, error } = await db().from("distribution_payments").select("id").eq("distribution_line_id", lineId).in("status", ["submitted", "confirmed"]).limit(1);
  if (error) fail("Could not check this payment.");
  return (data ?? []).length > 0;
}

/**
 * Record which of the fund's set dates one investor is planned for. A plan only:
 * it never approves, schedules or makes a payment. `byInvestor` callers must own the line.
 */
export async function choosePayoutDate(userId: string, input: { lineId: string; date: string | null; byInvestor: boolean }) {
  const { data: line } = await db().from("distribution_lines").select("id, batch_id, offering_id, investor_user_id, net_cents, payout_date_choice").eq("id", input.lineId).maybeSingle();
  if (!line) fail("That distribution was not found.");
  const batch = await batchRow(String(line.batch_id));
  let actorRole = "investor";
  if (input.byInvestor) {
    const actor = await actorFor(userId);
    if (String(line.investor_user_id ?? "") !== actor.userId) forbid("that distribution belongs to another investor.");
    if (!["approved", "executing"].includes(String(batch.status))) fail("A payment date can be chosen once this distribution is approved.");
  } else {
    actorRole = (await assertCan(userId, String(batch.offering_id), "prepare")).role;
    if (["completed", "cancelled", "superseded"].includes(String(batch.status))) fail("This distribution is no longer open for changes.");
  }
  const current = (line.payout_date_choice as string | null) ?? null;
  if (input.date === null) {
    if (input.byInvestor) fail("Pick one of the fund's payment dates.");
    if (await linePaid(String(line.id))) fail("This payment is already recorded, so its date can no longer change.");
  } else {
    const problem = payoutDateChoiceError({
      timing: batch.payout_timing ?? null,
      dates: (batch.payout_dates as string[] | null) ?? [],
      investorsChoose: batch.investors_choose_date !== false,
      byInvestor: input.byInvestor,
      date: input.date,
      currentChoice: current,
      today: today(),
      paid: await linePaid(String(line.id)),
    });
    if (problem) fail(problem);
  }
  if (current === input.date) return { ok: true, unchanged: true };
  const { error } = await db().from("distribution_lines").update({
    payout_date_choice: input.date, payout_date_chosen_at: nowIso(), payout_date_chosen_by: userId,
    // A date the fund team sets replaces an earlier "pay now" mark; an investor's own pick never does.
    ...(input.byInvestor ? {} : { payout_group: null }),
  }).eq("id", line.id);
  if (error) fail("Could not save the payment date.");
  await recordEvent({
    offeringId: line.offering_id, batchId: line.batch_id, distributionLineId: String(line.id),
    event: "distribution_payout_date_chosen", detail: { from: current, to: input.date, byInvestor: input.byInvestor },
    actorUserId: userId, actorRole,
  });
  return { ok: true, unchanged: false };
}

/**
 * Put the ticked investors in a payment group: pay now, pay on a date, or back in the general list.
 * A plan for people to follow. It never approves, schedules or makes a payment, and every existing
 * check still applies when each payment is recorded.
 */
export async function setPayoutGroup(userId: string, input: { lineIds: string[]; action: "now" | "date" | "clear"; date?: string | null | undefined }) {
  const ids = [...new Set(input.lineIds.map(String))].slice(0, 500);
  const { data: found } = ids.length
    ? await db().from("distribution_lines").select("id, batch_id, offering_id, net_cents, payout_date_choice, payout_group").in("id", ids)
    : { data: [] as any[] };
  const lines = (found ?? []) as any[];
  if (lines.length === 0) fail("Tick at least one investor first.");
  const batchIds = [...new Set(lines.map((l) => String(l.batch_id)))];
  if (batchIds.length !== 1) fail("Pick investors from one distribution at a time.");
  const batch = await batchRow(batchIds[0]!);
  const { role } = await assertCan(userId, String(batch.offering_id), "prepare");
  if (["completed", "cancelled", "superseded"].includes(String(batch.status))) fail("This distribution is no longer open for changes.");
  const dates = (batch.payout_dates as string[] | null) ?? [];
  const problem = payoutGroupError({ action: input.action, date: input.date, today: today(), timing: batch.payout_timing ?? null, dates, count: lines.length });
  if (problem) fail(problem);
  const { data: pays, error: payError } = await db().from("distribution_payments").select("distribution_line_id").in("distribution_line_id", lines.map((l) => l.id)).in("status", ["submitted", "confirmed"]);
  if (payError) fail("Could not check these payments.");
  const paid = new Set(((pays ?? []) as any[]).map((p) => String(p.distribution_line_id)));
  const open = lines.filter((l) => !paid.has(String(l.id)));
  if (open.length === 0) fail("These payments are already recorded, so their group can no longer change.");
  const date = input.action === "date" ? String(input.date) : null;
  const group = input.action === "now" ? "now" : null;
  // On a set-dates distribution a new date joins the fund's dates so it is offered everywhere else too.
  let addedDate = false;
  if (date && batch.payout_timing === "set_dates" && !dates.includes(date)) {
    const { error } = await db().from("distribution_batches").update({ payout_dates: normalizePayoutDates([...dates, date]) }).eq("id", batch.id);
    if (error) fail("Could not add that date to this distribution.");
    addedDate = true;
  }
  const changed = open.filter((l) => ((l.payout_date_choice as string | null) ?? null) !== date || ((l.payout_group as string | null) ?? null) !== group);
  if (changed.length) {
    const { error } = await db().from("distribution_lines").update({
      payout_group: group, payout_date_choice: date, payout_date_chosen_at: nowIso(), payout_date_chosen_by: userId,
    }).in("id", changed.map((l) => l.id));
    if (error) fail("Could not save the payment group.");
    for (const l of changed) {
      await recordEvent({
        offeringId: String(batch.offering_id), batchId: String(batch.id), distributionLineId: String(l.id),
        event: "distribution_payout_group_set",
        detail: { action: input.action, fromGroup: l.payout_group ?? null, fromDate: l.payout_date_choice ?? null, toGroup: group, toDate: date, addedDate },
        actorUserId: userId, actorRole: role,
      });
    }
  }
  return { ok: true, changed: changed.length, alreadyPaid: lines.length - open.length, addedDate };
}

/** A documented, approved correction to one investor's economics. */
export async function adjustDistributionLine(
  userId: string,
  input: {
    lineId: string;
    newGrossCents: number;
    reason: string;
    evidencePath: string;
    requestedByUserId: string;
  },
) {
  const { data: line } = await db()
    .from("distribution_lines")
    .select("*")
    .eq("id", input.lineId)
    .maybeSingle();
  if (!line) fail("That distribution line was not found.");
  const batch = await batchRow(String(line.batch_id));
  const { actor, role: adjustRole } = await assertCan(userId, String(batch.offering_id), "correct");
  const ownAdjust = ownInvestmentError(actor.userId, line.investor_user_id);
  if (ownAdjust) forbid(ownAdjust);
  if (["approved", "executing", "completed", "superseded"].includes(String(batch.status)) || String(line.approval_state ?? "") === "approved") {
    fail("An approved distribution is immutable; issue a superseding version instead.");
  }

  const error = manualAdjustmentError({
    reason: input.reason,
    evidencePath: input.evidencePath,
    approvedByUserId: actor.userId,
    requestedByUserId: input.requestedByUserId,
  });
  if (error) fail(error);

  const delta = Number(input.newGrossCents) - Number(line.gross_cents);
  await db()
    .from("distribution_lines")
    .update({
      gross_cents: input.newGrossCents,
      net_cents: Number(input.newGrossCents) - Number(line.withholding_cents) - Number(line.fee_cents),
      entitlement_basis: "manual",
      manual_adjustment_cents: delta,
      manual_adjustment_reason: input.reason,
      manual_adjustment_evidence: input.evidencePath,
      manual_adjustment_approved_by: actor.userId,
      manual_adjustment_approved_at: nowIso(),
    })
    .eq("id", input.lineId);

  await refreshBatchTotals(String(line.batch_id));
  await recordEvent({
    offeringId: line.offering_id,
    batchId: line.batch_id,
    distributionLineId: input.lineId,
    event: "distribution_line_adjusted",
    reason: input.reason,
    detail: { deltaCents: delta, evidence: input.evidencePath },
    actorUserId: actor.userId,
    actorRole: adjustRole,
  });
  return { ok: true, deltaCents: delta };
}

/**
 * A fund manager (or Harmonious preparer) enters one investor's amount before approval.
 * The calculated amount is kept, the reason is recorded, and the person who entered it
 * cannot give the final approval. Nothing is sent or paid.
 */
export async function enterInvestorAmount(userId: string, input: { lineId: string; newGrossCents: number; reason: string }) {
  const { data: line } = await db().from("distribution_lines").select("*").eq("id", input.lineId).maybeSingle();
  if (!line) fail("That distribution line was not found.");
  const batch = await batchRow(String(line.batch_id));
  const { actor, role } = await assertCan(userId, String(batch.offering_id), "prepare");
  if (String(line.approval_state ?? "") === "approved") fail("This investor's amount already has final approval and cannot be changed.");
  const problem = enteredAmountError({
    role, batchStatus: String(batch.status), distributionKind: String(batch.distribution_kind ?? "cash"), reason: input.reason,
    newGrossCents: input.newGrossCents, withholdingCents: Number(line.withholding_cents ?? 0), feeCents: Number(line.fee_cents ?? 0),
  });
  if (problem) fail(problem);
  const detail = (line.entitlement_detail ?? {}) as Record<string, any>;
  const originalGrossCents = Number(detail["enteredAmount"]?.originalGrossCents ?? Number(line.gross_cents) - Number(line.manual_adjustment_cents ?? 0));
  const delta = input.newGrossCents - originalGrossCents;
  const { error } = await db().from("distribution_lines").update({
    gross_cents: input.newGrossCents,
    ...(line.cash_cents != null ? { cash_cents: input.newGrossCents } : {}),
    net_cents: input.newGrossCents - Number(line.withholding_cents ?? 0) - Number(line.fee_cents ?? 0),
    entitlement_basis: "manual",
    entitlement_detail: { ...detail, enteredAmount: { by: actor.userId, role, at: nowIso(), originalGrossCents, originalBasis: detail["enteredAmount"]?.originalBasis ?? line.entitlement_basis } },
    manual_adjustment_cents: delta,
    manual_adjustment_reason: input.reason.trim(),
    manual_adjustment_approved_by: null,
    manual_adjustment_approved_at: null,
  }).eq("id", input.lineId);
  if (error) fail("Could not save that amount.");
  const totals = await refreshBatchTotals(String(line.batch_id));
  await recordEvent({
    offeringId: line.offering_id, batchId: line.batch_id, distributionLineId: input.lineId,
    event: "distribution_amount_entered", reason: input.reason.trim(),
    detail: { fromCents: Number(line.gross_cents), toCents: input.newGrossCents, originalCents: originalGrossCents },
    actorUserId: actor.userId, actorRole: role,
  });
  // An approval given on the old amounts is set aside and kept in history; a manager approves the corrected amounts.
  const reopenTo = managerReapprovalStage({ managerApproved: Boolean(batch.manager_approved_by), batchStatus: String(batch.status), fromCents: Number(line.gross_cents), toCents: input.newGrossCents });
  if (reopenTo) {
    const { error: reopenError } = await db().from("distribution_batches")
      .update({ manager_approved_by: null, manager_approved_at: null, status: reopenTo })
      .eq("id", batch.id).eq("status", String(batch.status));
    if (reopenError) fail("The amount was saved, but the earlier manager approval could not be set aside. Try again.");
    await recordEvent({
      offeringId: batch.offering_id, batchId: String(batch.id), distributionLineId: input.lineId,
      event: "distribution_manager_approval_set_aside", fromStatus: String(batch.status), toStatus: reopenTo,
      reason: "An investor's amount changed after the fund manager approved.",
      detail: { previousApprover: String(batch.manager_approved_by), previousApprovedAt: batch.manager_approved_at ?? null, fromCents: Number(line.gross_cents), toCents: input.newGrossCents },
      actorUserId: actor.userId, actorRole: role,
    });
    batch.manager_approved_by = null;
    batch.status = reopenTo;
  }
  // Corrected amounts on a distribution a manager still has to approve get their own notice.
  const { distributionAwaitsManager } = await import("./fund-review-notify.server");
  if (distributionAwaitsManager(batch)) {
    const after = await batchRow(String(line.batch_id));
    await emailManagersApprovalNeeded(after, actor.userId, role, `${nowIso().slice(0, 10)}:${Number(after.total_gross_cents ?? 0)}`);
  }
  return { ok: true, balances: totals.balances, problems: totals.problems, managerMustApproveAgain: Boolean(reopenTo) };
}

export async function refreshBatchTotals(batchId: string) {
  const batch = await batchRow(batchId);
  const { data: lines } = await db()
    .from("distribution_lines")
    .select("gross_cents, withholding_cents, fee_cents, net_cents")
    .eq("batch_id", batchId);
  const balance = checkBatchBalance({
    lines: ((lines ?? []) as any[]).map((l) => ({
      grossCents: Number(l.gross_cents),
      withholdingCents: Number(l.withholding_cents),
      feeCents: Number(l.fee_cents),
      netCents: Number(l.net_cents),
    })),
    declaredAmountCents: Number(batch.declared_amount_cents),
    reserveCents: Number(batch.reserve_cents ?? 0),
  });
  await db()
    .from("distribution_batches")
    .update({
      total_gross_cents: balance.totalGrossCents,
      total_withholding_cents: balance.totalWithholdingCents,
      total_fee_cents: balance.totalFeeCents,
      total_net_cents: balance.totalNetCents,
      balances: balance.balances,
      balance_detail: balance,
      recipient_count: (lines ?? []).length,
    })
    .eq("id", batchId);
  return balance;
}

/** Second authorized Harmonious human. This is the gate before any money moves. */
/** Pilot M11: an independent reviewer approves using an older basis, with a reason. */
export async function approveStaleBasis(userId: string, batchId: string, reason: string) {
  const batch = await batchRow(batchId);
  const { actor, role: staleRole } = await assertCan(userId, String(batch.offering_id), "review");
  if (!batch.basis_stale) fail("This distribution's basis is current; no override is needed.");
  if (["approved", "executing", "completed", "superseded", "cancelled"].includes(String(batch.status))) fail("This distribution is no longer open for changes.");
  const staleSelf = Boolean(batch.prepared_by) && String(batch.prepared_by) === actor.userId;
  const err = staleBasisOverrideError({ reason, userId: actor.userId, preparedBy: staleSelf ? null : batch.prepared_by ? String(batch.prepared_by) : null });
  if (err) fail(err);
  if (staleSelf) await selfStep(actor.userId, "distribution_stale_basis", [batchId], reason);
  await db().from("distribution_batches").update({ basis_override_by: actor.userId, basis_override_at: nowIso(), basis_override_reason: reason.trim() }).eq("id", batchId);
  await recordEvent({ offeringId: batch.offering_id, batchId, event: "distribution_stale_basis_approved", reason: reason.trim(), detail: batch.basis_stale_detail, actorUserId: actor.userId, actorRole: staleRole });
  return { ok: true };
}

export async function finalApproveDistribution(
  userId: string,
  batchId: string,
  selection?: { lineIds?: string[] | null | undefined; paymentDate?: string | null | undefined },
) {
  const batch = await batchRow(batchId);
  if (batch.basis_stale && !batch.basis_override_by) {
    fail(`${(batch.basis_stale_detail as any)?.reason ?? "STALE ALLOCATION BASIS: capital activity exists after the basis date."} Select a newer basis or have a reviewer approve the older one with a reason.`);
  }
  const { actor, role } = await assertCan(userId, String(batch.offering_id), "final_approve");
  // Commercial fee review must not block prepared work. Final money-path checks remain below.

  const balance = await refreshBatchTotals(batchId);
  if (!balance.balances) {
    fail(`This distribution does not balance: ${balance.problems.join(" ")}`);
  }

  const { data: allLineRows } = await db().from("distribution_lines").select("*").eq("batch_id", batch.id);
  const allLines = (allLineRows ?? []) as any[];
  const candidates = allLines.map((l) => ({
    line: l,
    id: String(l.id),
    netCents: Number(l.net_cents ?? 0),
    bankReady: Boolean(l.destination_verified && l.payment_instruction_id),
    paid: ["submitted", "confirmed"].includes(String(l.payment_state)),
    choice: (l.payout_date_choice as string | null) ?? null,
    group: (l.payout_group as string | null) ?? null,
    approved: String(l.approval_state ?? "") === "approved",
  }));
  const picked = selectFinalApprovalLines({
    timing: (batch.payout_timing as string | null) ?? null,
    dates: (batch.payout_dates as string[] | null) ?? [],
    today: nowIso(),
    lines: candidates,
    lineIds: selection?.lineIds,
    paymentDate: selection?.paymentDate,
  });
  if (picked.missingIds.length) fail("Some selected investors are not part of this distribution. Refresh and try again.");
  const approvalLines = picked.lines.map((c) => c.line);
  if (approvalLines.length === 0) {
    if (picked.skipped.length) fail("None of the investors scheduled for that payment date has confirmed bank details yet.");
    if (picked.alreadyApproved.length) fail("The selected investors already have final approval.");
    fail(selection?.paymentDate ? "No unpaid investors are scheduled for that payment date." : "There are no investors left to approve.");
  }
  const selectedIds = approvalLines.map((l) => String(l.id));
  const selectionScoped = Boolean(selection?.paymentDate || selection?.lineIds?.length);

  // Whoever entered an investor's amount by hand counts as a preparer for that line.
  const chainError = await chainCheck([...approvalChain(batch), ...amountEntryChain(approvalLines)], "final_approved", actor.userId, [batch.id, ...selectedIds]);
  if (chainError) fail(chainError);

  const identityBlockers: string[] = [];
  for (const l of approvalLines) {
    const ev = await identityEvidenceForLine(l, batch);
    const gate = complianceGateBlockers({
      ...ev,
      taxDocumentRequired: true,
      destinationVerified: true,
      coolingOffSatisfied: true,
      openAccountingExceptions: 0,
      availableCashCents: Number.MAX_SAFE_INTEGER,
      netPaymentCents: 0,
      batchBalances: true,
    });
    for (const g of gate) identityBlockers.push(`${l.display_name ?? "Investor"}: ${g.reason}`);
  }
  if (identityBlockers.length > 0) fail(identityBlockers.join(" "));
  // Every cash payee in this approval group needs an approved, verified destination.
  const noDestination = payoutDestinationBlockers(String(batch.distribution_kind ?? "cash"), approvalLines);
  if (noDestination.length > 0) {
    fail(`PAYMENT DESTINATION REQUIRED: ${noDestination.map((l) => l.display_name ?? "Investor").join(", ")} must confirm an approved, verified payout destination before final approval.`);
  }

  const groupSnapshot = economicSnapshotFor(batch, approvalLines);
  const groupHash = snapshotHash(groupSnapshot);
  const approvedAfter = new Set([
    ...allLines.filter((l) => String(l.approval_state ?? "") === "approved").map((l) => String(l.id)),
    ...selectedIds,
  ]);
  const complete = allLines.length > 0 && allLines.every((l) => approvedAfter.has(String(l.id)));
  const completeSnapshot = complete ? economicSnapshotFor(batch, allLines) : null;
  const completeHash = completeSnapshot ? snapshotHash(completeSnapshot) : null;
  const hasPayments = allLines.some((l) => ["submitted", "confirmed"].includes(String(l.payment_state)));
  const finalStatus = hasPayments ? "executing" : "approved";

  if (String(batch.status) !== "final_approval" && !["approved", "executing"].includes(String(batch.status))) {
    const move = batchTransitionError(String(batch.status) as BatchStatus, "final_approval");
    if (move) fail(move);
    await db().from("distribution_batches").update({ status: "final_approval" }).eq("id", batch.id);
    batch.status = "final_approval";
  }

  if (complete) {
    await db()
      .from("distribution_batches")
      .update({
        ...(hasPayments ? { status: "executing" as const } : { status: "approved" as const }),
        final_approved_by: actor.userId,
        final_approved_at: nowIso(),
        economic_snapshot: batch.economic_snapshot_hash ? batch.economic_snapshot : completeSnapshot,
        economic_snapshot_hash: batch.economic_snapshot_hash ?? completeHash,
        economic_snapshot_at: batch.economic_snapshot_at ?? nowIso(),
      })
      .eq("id", batch.id);
  }
  await db()
    .from("distribution_lines")
    .update({ approval_state: "approved", payment_state: "ready" })
    .eq("batch_id", batch.id)
    .in("id", selectedIds);
  // The final approval is the approval of any amount entered by hand in this group.
  await db()
    .from("distribution_lines")
    .update({ manual_adjustment_approved_by: actor.userId, manual_adjustment_approved_at: nowIso() })
    .eq("batch_id", batch.id).in("id", selectedIds).eq("entitlement_basis", "manual").is("manual_adjustment_approved_by", null);

  if (selectionScoped) {
    for (const l of approvalLines) {
      await recordEvent({
        offeringId: batch.offering_id,
        batchId: String(batch.id),
        distributionLineId: String(l.id),
        event: "distribution_line_final_approved",
        toStatus: "approved",
        detail: {
          economicSnapshotHash: groupHash,
          paymentDate: selection?.paymentDate ?? null,
          approvalGroupLineIds: selectedIds,
        },
        actorUserId: actor.userId,
        actorRole: role,
      });
    }
  }
  await recordEvent({
    offeringId: batch.offering_id,
    batchId: String(batch.id),
    event: !selectionScoped ? "distribution_final_approved" : selection?.paymentDate ? "distribution_date_final_approved" : "distribution_group_final_approved",
    fromStatus: String(batch.status),
    toStatus: complete ? finalStatus : "final_approval",
    detail: selectionScoped ? {
      economicSnapshotHash: complete ? completeHash : groupHash,
      paymentDate: selection?.paymentDate ?? null,
      lineIds: selectedIds,
      skipped: picked.skipped.map((c) => String(c.line.display_name ?? "Investor")),
    } : { economicSnapshotHash: batch.economic_snapshot_hash ?? completeHash },
    actorUserId: actor.userId,
    actorRole: role,
  });
  return {
    status: complete ? finalStatus : "partially_approved",
    approvedCount: approvalLines.length,
    remaining: allLines.length - approvedAfter.size,
    skipped: picked.skipped.map((c) => String(c.line.display_name ?? "Investor")),
    paymentDate: selection?.paymentDate ?? null,
  };
}

export async function supersedeDistribution(userId: string, batchId: string, reason: string) {
  const batch = await batchRow(batchId);
  const { actor, role: supersedeRole } = await assertCan(userId, String(batch.offering_id), "correct");
  if (!reason || reason.trim().length < 8) fail("A correction needs a written reason.");

  const { data: created, error } = await db()
    .from("distribution_batches")
    .insert({
      offering_id: batch.offering_id,
      batch_number: batch.batch_number,
      version: Number(batch.version) + 1,
      supersedes_id: batch.id,
      title: batch.title,
      purpose: batch.purpose,
      distribution_type: batch.distribution_type,
      allocation_run_id: batch.allocation_run_id,
      source_proceeds: batch.source_proceeds,
      record_date: batch.record_date,
      effective_date: batch.effective_date,
      declared_amount_cents: batch.declared_amount_cents,
      reserve_cents: batch.reserve_cents,
      status: "draft",
      prepared_by: actor.userId,
      prepared_at: nowIso(),
    })
    .select("id")
    .single();
  if (error) fail(error.message);

  await db()
    .from("distribution_batches")
    .update({ status: "superseded", superseded_at: nowIso() })
    .eq("id", batch.id);

  await recordEvent({
    offeringId: batch.offering_id,
    batchId: String(batch.id),
    event: "distribution_superseded",
    fromStatus: String(batch.status),
    toStatus: "superseded",
    reason,
    detail: { replacementBatchId: String(created.id) },
    actorUserId: actor.userId,
    actorRole: supersedeRole,
  });
  return { supersededBy: String(created.id) };
}

export async function cancelDistribution(userId: string, batchId: string, reason: string) {
  const batch = await batchRow(batchId);
  const { actor, role: cancelRole } = await assertCan(userId, String(batch.offering_id), "cancel");
  if (!reason || reason.trim().length < 4) fail("Canceling a distribution needs a reason.");
  return moveBatch(
    batch,
    "cancelled",
    { cancelled_at: nowIso(), cancel_reason: reason },
    actor.userId,
    cancelRole,
    "distribution_cancelled",
    reason,
  );
}

// ------------------------------------------------------------- execution

async function finalApprovalForLine(line: any, batch: any): Promise<{ userId: string; at: string; snapshotHash: string | null } | null> {
  // Older fully approved batches may not have a line-level state; their batch approval remains authoritative.
  if (batch.final_approved_by && ["approved", "executing", "completed"].includes(String(batch.status))) {
    return {
      userId: String(batch.final_approved_by),
      at: String(batch.final_approved_at ?? ""),
      snapshotHash: batch.economic_snapshot_hash ? String(batch.economic_snapshot_hash) : null,
    };
  }
  if (String(line.approval_state ?? "") !== "approved") return null;
  const { data: events } = await db().from("distribution_events")
    .select("actor_user_id, created_at, detail")
    .eq("distribution_line_id", line.id)
    .eq("event", "distribution_line_final_approved")
    .order("created_at", { ascending: false })
    .limit(1);
  const event = ((events ?? []) as any[])[0];
  if (event?.actor_user_id) {
    const detail = (event.detail ?? {}) as Record<string, unknown>;
    const snapshotHash = detail["economicSnapshotHash"];
    return {
      userId: String(event.actor_user_id),
      at: String(event.created_at ?? ""),
      snapshotHash: typeof snapshotHash === "string" ? snapshotHash : null,
    };
  }
  if (batch.final_approved_by) {
    return {
      userId: String(batch.final_approved_by),
      at: String(batch.final_approved_at ?? ""),
      snapshotHash: batch.economic_snapshot_hash ? String(batch.economic_snapshot_hash) : null,
    };
  }
  return null;
}

async function executionFactsForLine(line: any, batch: any) {
  const instruction = line.payment_instruction_id
    ? (
        await db()
          .from("investor_payment_instructions")
          .select("*")
          .eq("id", line.payment_instruction_id)
          .maybeSingle()
      ).data
    : null;

  const holds = (await activeLineHolds(line, batch)).filter((hold) =>
    ["distributions", "account_activity", "service_delivery"].includes(hold.scope),
  );

  const cash = await availableCashCents(String(batch.offering_id));
  const finalApproval = await finalApprovalForLine(line, batch);

  return {
    instruction,
    finalApproval,
    facts: {
      batchStatus: String(batch.status) as BatchStatus,
      batchBalances: Boolean(batch.balances),
      economicAllocationApproved: line.entitlement_basis !== "manual" || Boolean(line.manual_adjustment_approved_by),
      managerApprovalRequired: true,
      managerApprovedBy: batch.manager_approved_by ? String(batch.manager_approved_by) : null,
      finalApprovedBy: finalApproval?.userId ?? null,
      lineFinalApproved: Boolean(finalApproval),
      investorConfirmationRequired: Boolean(line.investor_confirmation_required),
      investorConfirmedAt: line.investor_confirmed_at ?? null,
      destinationStatus: (instruction?.status ?? null) as PaymentInstructionStatus | null,
      destinationVerified: instruction?.verification_status === "verified",
      destinationCoolingOffUntil: instruction?.cooling_off_until ?? null,
      destinationWaivedBy: instruction?.cooling_off_waived_by ?? null,
      destinationWaiverReason: instruction?.cooling_off_waiver_reason ?? null,
      destinationRequestedBy: instruction?.created_by ?? null,
      availableCashCents: cash,
      netPaymentCents: Number(line.net_cents),
      activeHolds: ((holds ?? []) as any[]).map((h) => String(h.reason ?? h.scope)),
      nowIso: nowIso(),
    },
  };
}

/** Read-only: exactly why a payment can or cannot be sent. */
export async function distributionExecutionCheck(userId: string, lineId: string) {
  const { data: line } = await db().from("distribution_lines").select("*").eq("id", lineId).maybeSingle();
  if (!line) fail("That distribution line was not found.");
  const batch = await batchRow(String(line.batch_id));
  await assertSee(userId, String(batch.offering_id));
  const { facts, instruction } = await executionFactsForLine(line, batch);
  return {
    blockers: executionBlockers(facts),
    destination: maskedInstruction(instruction),
    netCents: Number(line.net_cents),
  };
}

/**
 * Transmit one approved payment. Uses the exact approved record: the amount
 * and destination are read from the frozen line, never from the caller.
 */
export async function executeDistributionPayment(
  userId: string,
  input: { lineId: string; provider?: string; providerPaymentId?: string | null; externalReference?: string | null; sentOn?: string | null },
) {
  // D1: this records a bank transfer a person already initiated outside the
  // application. The application never sends money.
  if (input.provider && input.provider !== "manual_bank") {
    fail("Only a manually initiated bank transfer can be recorded. No payment provider is connected.");
  }
  const externalReference = (input.externalReference ?? input.providerPaymentId ?? "").trim();
  if (externalReference.length < 3) {
    fail("Enter the bank's reference for the transfer you initiated outside Harmonious.");
  }
  const { data: line } = await db()
    .from("distribution_lines")
    .select("*")
    .eq("id", input.lineId)
    .maybeSingle();
  if (!line) fail("That distribution line was not found.");
  const batch = await batchRow(String(line.batch_id));
  const { actor, role: executeRole } = await assertCan(userId, String(batch.offering_id), "execute");
  const ownPayment = ownInvestmentError(actor.userId, line.investor_user_id);
  if (ownPayment) forbid(ownPayment);
  await assertNotParallelPilot(String(batch.offering_id));
  // Economic sent date: defaults to today for a real-time entry; staff may choose the actual date.
  const sentOn = input.sentOn ?? today();
  await assertPayoutDateOpen(String(batch.offering_id), sentOn);

  await assertNoHold(db(), "distributions", {
    offeringId: String(batch.offering_id),
    userId: line.investor_user_id ? String(line.investor_user_id) : null,
  });

  const { facts, instruction, finalApproval } = await executionFactsForLine(line, batch);
  const blockers = executionBlockers(facts);
  const ev = await identityEvidenceForLine(line, batch);
  const gate = complianceGateBlockers({
    ...ev,
    taxDocumentRequired: true,
    destinationVerified: facts.destinationVerified,
    coolingOffSatisfied: !blockers.some((b) => /cooling/i.test(b)),
    openAccountingExceptions: await openMaterialAccountingExceptions(String(batch.offering_id)),
    availableCashCents: facts.availableCashCents,
    netPaymentCents: facts.netPaymentCents,
    batchBalances: facts.batchBalances,
  });
  for (const g of gate) if (!blockers.includes(g.reason)) blockers.push(g.reason);
  const confirmationHold = await informationConfirmationHold(line, batch);
  if (confirmationHold) blockers.push(confirmationHold);
  if (!batch.economic_snapshot_hash && !finalApproval?.snapshotHash) blockers.push("The economic calculation was not frozen at approval.");
  if (
    instruction &&
    line.payment_instruction_version != null &&
    Number(instruction.version) !== Number(line.payment_instruction_version)
  ) {
    blockers.push("The destination changed after approval; the approval must be renewed.");
  }
  if (blockers.length > 0) {
    await raiseException({
      offeringId: batch.offering_id,
      batchId: String(batch.id),
      distributionLineId: String(line.id),
      kind: "destination_unverified",
      detail: blockers.join(" "),
      raisedBy: actor.userId,
    });
    fail(blockers.join(" "));
  }

  const chain = approvalChain(batch).filter((c) => c.step !== "final_approved");
  if (finalApproval) chain.push({ step: "final_approved", userId: finalApproval.userId, at: finalApproval.at });
  const chainError = await chainCheck(chain, "executed", actor.userId, [batch.id, line.id]);
  if (chainError) fail(chainError);

  const transitionError = paymentTransitionError(String(line.payment_state) as any, "submitted");
  if (transitionError) fail(transitionError);

  const { data: attempts } = await db()
    .from("distribution_payments")
    .select("id, attempt, status")
    .eq("distribution_line_id", line.id)
    .order("attempt", { ascending: false });
  const live = ((attempts ?? []) as any[]).find((a) =>
    ["submitted", "confirmed"].includes(String(a.status)),
  );
  if (live) fail("This distribution already has a live payment; it cannot be sent twice.");
  const attempt = Number((attempts ?? [])[0]?.attempt ?? 0) + 1;

  const submittedDestination = instruction
    ? {
        method: instruction.method,
        beneficiaryName: instruction.beneficiary_name,
        bankName: instruction.bank_name,
        maskedAccount: instruction.masked_account,
        fingerprint: instruction.fingerprint,
      }
    : {};

  const { data: payment, error } = await db()
    .from("distribution_payments")
    .insert({
      distribution_line_id: line.id,
      batch_id: batch.id,
      offering_id: batch.offering_id,
      attempt,
      provider: "manual_bank",
      provider_payment_id: input.providerPaymentId ?? null,
      external_reference: externalReference,
      recorded_as: "external_bank_action",
      idempotency_key: `distribution:${line.id}:${attempt}`,
      payment_instruction_id: instruction?.id ?? null,
      payment_instruction_version: instruction?.version ?? null,
      submitted_amount_cents: Number(line.net_cents),
      submitted_currency: String(line.currency ?? "USD"),
      submitted_destination: submittedDestination,
      submitted_destination_masked: instruction?.masked_account ?? null,
      approval_chain: [...chain, { step: "executed", userId: actor.userId, at: nowIso() }],
      status: "submitted",
      submitted_by: actor.userId,
      sent_on: sentOn,
    })
    .select("*")
    .single();
  if (error) fail(error.message);

  await db()
    .from("distribution_lines")
    .update({ payment_state: "submitted" })
    .eq("id", line.id);
  if (["approved", "final_approval"].includes(String(batch.status))) {
    await db()
      .from("distribution_batches")
      .update({
        ...(String(batch.status) === "approved" ? { status: "executing" } : {}),
        executed_by: actor.userId,
        executed_at: nowIso(),
        payment_status: "submitted",
      })
      .eq("id", batch.id);
  }

  await recordEvent({
    offeringId: batch.offering_id,
    batchId: String(batch.id),
    distributionLineId: String(line.id),
    paymentId: String(payment.id),
    instructionId: instruction?.id ?? null,
    event: "distribution_external_transfer_recorded",
    toStatus: "submitted",
    detail: {
      amountCents: Number(line.net_cents),
      destinationMasked: instruction?.masked_account ?? null,
      provider: payment.provider,
      attempt,
    },
    actorUserId: actor.userId,
    actorRole: executeRole,
  });

  return { paymentId: String(payment.id), attempt, amountCents: Number(line.net_cents) };
}

// -------------------------------------------------- provider confirmation

/**
 * Intake a provider or bank event. Replays are ignored, mismatches become
 * exceptions, and nothing here changes the intended amount or destination.
 */
export async function recordProviderEvent(input: {
  provider: string;
  providerEventId: string;
  providerPaymentId?: string | null;
  paymentId?: string | null;
  eventType: string;
  reportedAmountCents?: number | null;
  reportedCurrency?: string | null;
  reportedDestinationMasked?: string | null;
  reportedDirection?: string | null;
  payload?: Record<string, unknown>;
  actorUserId?: string | null;
}) {
  const { data: existing } = await db()
    .from("distribution_provider_events")
    .select("id, correlation_status")
    .eq("provider", input.provider)
    .eq("provider_event_id", input.providerEventId)
    .maybeSingle();
  if (existing) {
    return { duplicate: true, eventId: String(existing.id), status: String(existing.correlation_status) };
  }

  let payment: any = null;
  if (input.paymentId) {
    payment = (await db().from("distribution_payments").select("*").eq("id", input.paymentId).maybeSingle())
      .data;
  } else if (input.providerPaymentId) {
    payment = (
      await db()
        .from("distribution_payments")
        .select("*")
        .eq("provider", input.provider)
        .eq("provider_payment_id", input.providerPaymentId)
        .maybeSingle()
    ).data;
  }

  const correlation = payment
    ? correlateProviderEvent(
        {
          providerPaymentId: input.providerPaymentId ?? null,
          reportedAmountCents: input.reportedAmountCents ?? null,
          reportedCurrency: input.reportedCurrency ?? null,
          reportedDestinationMasked: input.reportedDestinationMasked ?? null,
          reportedDirection: input.reportedDirection ?? null,
          eventType: input.eventType,
        },
        {
          providerPaymentId: payment.provider_payment_id ?? input.providerPaymentId ?? null,
          submittedAmountCents: Number(payment.submitted_amount_cents),
          submittedCurrency: String(payment.submitted_currency ?? "USD"),
          submittedDestinationMasked: payment.submitted_destination_masked ?? null,
          offeringId: String(payment.offering_id),
        },
      )
    : { status: "unknown" as const, mismatches: ["No matching outbound payment."] };

  const { data: event } = await db()
    .from("distribution_provider_events")
    .insert({
      payment_id: payment?.id ?? null,
      provider: input.provider,
      provider_event_id: input.providerEventId,
      provider_payment_id: input.providerPaymentId ?? null,
      event_type: input.eventType,
      reported_amount_cents: input.reportedAmountCents ?? null,
      reported_currency: input.reportedCurrency ?? null,
      reported_destination_masked: input.reportedDestinationMasked ?? null,
      reported_direction: input.reportedDirection ?? null,
      payload: input.payload ?? {},
      correlation_status: correlation.status,
      correlation_detail: { mismatches: correlation.mismatches },
    })
    .select("*")
    .single();

  const actorUserId = input.actorUserId ?? null;

  if (!payment || correlation.status === "mismatch" || correlation.status === "unknown") {
    await raiseException({
      offeringId: payment?.offering_id ?? null,
      paymentId: payment?.id ?? null,
      providerEventId: String(event.id),
      distributionLineId: payment?.distribution_line_id ?? null,
      kind:
        correlation.mismatches.some((m) => m.includes("destination"))
          ? "provider_destination_mismatch"
          : correlation.mismatches.some((m) => m.includes("amount"))
            ? "provider_amount_mismatch"
            : "provider_unknown_event",
      detail: correlation.mismatches.join(" ") || "Unrecognized provider event.",
      raisedBy: actorUserId ?? "00000000-0000-0000-0000-000000000000",
    });
    return { duplicate: false, eventId: String(event.id), status: correlation.status, applied: false };
  }

  if (correlation.status === "confirmed") {
    await db()
      .from("distribution_payments")
      .update({ status: "confirmed", confirmed_at: nowIso() })
      .eq("id", payment.id);
    await db()
      .from("distribution_lines")
      .update({ payment_state: "confirmed", reconciliation_state: "pending" })
      .eq("id", payment.distribution_line_id);
  } else {
    const to = correlation.status === "returned" ? "returned" : "failed";
    await db()
      .from("distribution_payments")
      .update({ status: to, failed_at: nowIso(), failure_reason: input.eventType })
      .eq("id", payment.id);
    await db().from("distribution_lines").update({ payment_state: to }).eq("id", payment.distribution_line_id);
    await raiseException({
      offeringId: payment.offering_id,
      paymentId: String(payment.id),
      distributionLineId: payment.distribution_line_id,
      providerEventId: String(event.id),
      kind: to === "returned" ? "payment_returned" : "payment_failed",
      detail: `The provider reported ${input.eventType}. The original payment record is preserved.`,
      raisedBy: actorUserId ?? "00000000-0000-0000-0000-000000000000",
    });
  }

  await recordEvent({
    offeringId: payment.offering_id,
    batchId: payment.batch_id,
    distributionLineId: payment.distribution_line_id,
    paymentId: String(payment.id),
    providerEventId: String(event.id),
    event: `provider_${correlation.status}`,
    toStatus: correlation.status,
    detail: { eventType: input.eventType, mismatches: correlation.mismatches },
    actorUserId: actorUserId ?? "00000000-0000-0000-0000-000000000000",
    actorRole: "provider",
  });

  return { duplicate: false, eventId: String(event.id), status: correlation.status, applied: true };
}

// ----------------------------------------------------------- reconciliation

/**
 * Step 1 of outbound reconciliation (the reconciler). Evaluates the selected
 * bank transaction against every plausible candidate using independent
 * authoritative fields; amount alone never matches. Nothing is approved here.
 */
export async function reconcileDistributionPayment(
  userId: string,
  input: { paymentId: string; bankTransactionId: string },
) {
  const actor = await assertStaff(userId, "reconcile");
  const { data: payment } = await db()
    .from("distribution_payments")
    .select("*")
    .eq("id", input.paymentId)
    .maybeSingle();
  if (!payment) fail("That payment was not found.");
  if (!["submitted", "confirmed"].includes(String(payment.status))) {
    fail("Only a recorded or bank-confirmed payment can be reconciled.");
  }
  if (payment.reconciliation_id) fail("This payment already has a reconciliation.");

  const chainError = await chainCheck(paymentChain(payment), "reconciled", actor.userId, [payment.id, payment.batch_id]);
  if (chainError) fail(chainError);

  const { data: selected } = await db()
    .from("bank_transactions")
    .select("*")
    .eq("id", input.bankTransactionId)
    .maybeSingle();
  if (!selected) fail("That bank transaction was not found.");

  const { data: batch } = await db()
    .from("distribution_batches")
    .select("source_bank_account_id")
    .eq("id", payment.batch_id)
    .maybeSingle();
  const { data: others } = await db()
    .from("bank_transactions")
    .select("*")
    .eq("offering_id", payment.offering_id)
    .in("amount_cents", [Number(payment.submitted_amount_cents), -Number(payment.submitted_amount_cents)])
    .limit(50);
  const { data: taken } = await db()
    .from("distribution_payments")
    .select("bank_transaction_id")
    .not("bank_transaction_id", "is", null)
    .neq("id", payment.id);
  const takenIds = new Set(((taken ?? []) as any[]).map((t) => String(t.bank_transaction_id)));

  const toCandidate = (t: any): BankCandidate => ({
    id: String(t.id),
    offeringId: t.offering_id ?? null,
    bankAccountId: t.bank_account_id ?? null,
    amountCents: Number(t.amount_cents),
    direction: t.direction ?? null,
    currency: t.currency ?? null,
    counterpartyFingerprint: t.counterparty_fingerprint ?? null,
    reference: t.reference ?? t.name ?? t.description ?? null,
    postedOn: t.posted_on ?? null,
    alreadyMatched:
      takenIds.has(String(t.id)) ||
      Boolean(t.matched_application_id || t.matched_invoice_id || t.matched_wire_request_id),
  });
  const pool = new Map<string, BankCandidate>();
  for (const t of (others ?? []) as any[]) pool.set(String(t.id), toCandidate(t));
  pool.set(String(selected.id), toCandidate(selected));

  const result = matchOutbound(
    {
      offeringId: String(payment.offering_id),
      sourceBankAccountId: batch?.source_bank_account_id ?? null,
      amountCents: Number(payment.submitted_amount_cents),
      currency: String(payment.submitted_currency ?? "USD"),
      destinationFingerprint: (payment.submitted_destination ?? {})['fingerprint'] ?? null,
      providerReference: payment.external_reference ?? payment.provider_payment_id ?? null,
      recordedAtIso: payment.sent_on ? `${payment.sent_on}T12:00:00Z` : String(payment.submitted_at ?? payment.created_at ?? nowIso()),
    },
    String(selected.id),
    [...pool.values()],
  );

  await db()
    .from("distribution_payments")
    .update({ match_outcome: result.outcome, match_evidence: result.evidence })
    .eq("id", payment.id);

  if (!matchAdvancesSettlement(result.outcome)) {
    await raiseException({
      offeringId: payment.offering_id,
      paymentId: String(payment.id),
      distributionLineId: payment.distribution_line_id,
      kind: "reconciliation_unmatched",
      detail: `${result.outcome}: ${result.reason}`,
      raisedBy: actor.userId,
    });
    await recordEvent({
      offeringId: payment.offering_id,
      batchId: payment.batch_id,
      distributionLineId: payment.distribution_line_id,
      paymentId: String(payment.id),
      bankTransactionId: String(selected.id),
      event: "distribution_match_rejected",
      detail: { outcome: result.outcome, reason: result.reason, evidence: result.evidence },
      actorUserId: actor.userId,
      actorRole: "harmonious",
    });
    fail(`This bank transaction cannot be matched (${result.outcome}): ${result.reason}`);
  }

  const { data: line } = await db()
    .from("distribution_lines")
    .select("*")
    .eq("id", payment.distribution_line_id)
    .maybeSingle();
  const book = await ledgerBookForOffering(actor.userId, String(payment.offering_id));
  const { data: accounts } = await db()
    .from("chart_of_accounts")
    .select("id, code")
    .eq("book_id", book.id)
    .in("code", ["1000", "3200"]);
  const byCode = new Map(((accounts ?? []) as any[]).map((a) => [String(a.code), a.id]));
  const cash = byCode.get("1000");
  const distributions = byCode.get("3200");
  if (!cash || !distributions) {
    fail("This fund's chart of accounts is missing the cash or distribution account.");
  }

  const { data: rec, error } = await db()
    .from("bank_reconciliations")
    .upsert(
      {
        bank_transaction_id: String(selected.id),
        offering_id: payment.offering_id,
        book_id: book.id,
        status: "harmonious_reviewed",
        transaction_type: "distribution",
        confidence: result.outcome === "EXACT" ? "high" : "medium",
        investor_user_id: line?.investor_user_id ?? null,
        investment_profile_id: line?.investment_profile_id ?? null,
        suggested_debit_account_id: distributions,
        suggested_credit_account_id: cash,
        classified_at: nowIso(),
        reconciled_by: actor.userId,
        reconciled_at: nowIso(),
        updated_at: nowIso(),
      },
      { onConflict: "bank_transaction_id" },
    )
    .select("*")
    .single();
  if (error) fail(error.message);

  await db()
    .from("distribution_payments")
    .update({
      bank_transaction_id: String(selected.id),
      reconciliation_id: rec.id,
      reconciled_by: actor.userId,
      reconciled_at: nowIso(),
    })
    .eq("id", payment.id);
  await db()
    .from("distribution_lines")
    .update({ reconciliation_state: "pending_approval" })
    .eq("id", payment.distribution_line_id);

  await recordEvent({
    offeringId: payment.offering_id,
    batchId: payment.batch_id,
    distributionLineId: payment.distribution_line_id,
    paymentId: String(payment.id),
    bankTransactionId: String(selected.id),
    reconciliationId: String(rec.id),
    event: "distribution_reconciliation_prepared",
    toStatus: "pending_approval",
    detail: { outcome: result.outcome, reason: result.reason, evidence: result.evidence },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { reconciliationId: String(rec.id), outcome: result.outcome, evidence: result.evidence };
}

/** Step 2 (a different person): approve the reconciliation and prepare the journal. */
export async function approveDistributionReconciliation(userId: string, paymentId: string) {
  const actor = await assertStaff(userId, "approve_reconciliation");
  const { data: payment } = await db()
    .from("distribution_payments")
    .select("*")
    .eq("id", paymentId)
    .maybeSingle();
  if (!payment) fail("That payment was not found.");
  if (!payment.reconciliation_id) fail("This payment has not been reconciled.");
  if (payment.reconciliation_approved_by) fail("This reconciliation is already approved.");
  if (!matchAdvancesSettlement(String(payment.match_outcome ?? "UNMATCHED") as any)) {
    fail("Only an EXACT or STRONG match can be approved.");
  }
  const chainError = await chainCheck(paymentChain(payment), "reconciliation_approved", actor.userId, [payment.id, payment.batch_id]);
  if (chainError) fail(chainError);

  await db()
    .from("bank_reconciliations")
    .update({
      status: "reconciled",
      approved_by_harmonious: actor.userId,
      harmonious_approved_at: nowIso(),
      updated_at: nowIso(),
    })
    .eq("id", payment.reconciliation_id);
  const journal = await prepareReconciliationJournal(actor.userId, String(payment.reconciliation_id));

  await db()
    .from("distribution_payments")
    .update({
      reconciliation_approved_by: actor.userId,
      reconciliation_approved_at: nowIso(),
      journal_entry_id: journal.entryId,
    })
    .eq("id", payment.id);
  await db()
    .from("distribution_lines")
    .update({ reconciliation_state: "reconciled", accounting_state: "prepared" })
    .eq("id", payment.distribution_line_id);

  await recordEvent({
    offeringId: payment.offering_id,
    batchId: payment.batch_id,
    distributionLineId: payment.distribution_line_id,
    paymentId: String(payment.id),
    bankTransactionId: payment.bank_transaction_id,
    reconciliationId: String(payment.reconciliation_id),
    journalEntryId: journal.entryId,
    event: "distribution_reconciled",
    toStatus: "reconciled",
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { reconciliationId: String(payment.reconciliation_id), journalEntryId: journal.entryId };
}

function paymentChain(payment: any): ApprovalChainEntry[] {
  const chain: ApprovalChainEntry[] = Array.isArray(payment.approval_chain)
    ? (payment.approval_chain as ApprovalChainEntry[])
    : [];
  const extra: ApprovalChainEntry[] = [];
  if (payment.submitted_by && !chain.some((c) => c.step === "executed")) {
    extra.push({ step: "executed", userId: String(payment.submitted_by), at: payment.submitted_at ?? "" });
  }
  if (payment.reconciled_by) extra.push({ step: "reconciled", userId: String(payment.reconciled_by), at: payment.reconciled_at ?? "" });
  if (payment.reconciliation_approved_by) {
    extra.push({ step: "reconciliation_approved", userId: String(payment.reconciliation_approved_by), at: payment.reconciliation_approved_at ?? "" });
  }
  if (payment.posted_by) extra.push({ step: "posted", userId: String(payment.posted_by), at: payment.posted_at ?? "" });
  if (payment.reversal_requested_by) {
    extra.push({ step: "reversal_requested", userId: String(payment.reversal_requested_by), at: payment.reversal_requested_at ?? "" });
  }
  return [...chain, ...extra];
}

/**
 * Accounting approval and posting. Only once the journal is POSTED does the
 * distribution reach the commitment ledger and the investor's capital account.
 */
export async function postDistributionPayment(userId: string, paymentId: string) {
  const actor = await assertStaff(userId, "post");
  const { data: payment } = await db()
    .from("distribution_payments")
    .select("*")
    .eq("id", paymentId)
    .maybeSingle();
  if (!payment) fail("That payment was not found.");
  if (!payment.reconciliation_id) fail("This payment has not been reconciled.");
  if (payment.posted_at) fail("This payment is already posted.");
  // The payout's economic date is required before it reaches the ledger.
  if (!payment.sent_on) fail("Record the payment's sent date before posting it.");
  await assertPayoutDateOpen(String(payment.offering_id), String(payment.sent_on));
  const postError = await chainCheck(paymentChain(payment), "posted", actor.userId, [payment.id, payment.batch_id]);
  if (postError) fail(postError);

  // Run 3 fix: mirror the capital-call two-person pattern and resume from the
  // journal's current state. The first caller reviews/approves the journal; a
  // different person posts it. Only posting reduces capital.
  const { data: journal } = payment.journal_entry_id
    ? await db().from("journal_entries").select("status, approved_by, reviewed_by").eq("id", payment.journal_entry_id).maybeSingle()
    : { data: null };
  const journalStatus = String(journal?.status ?? "draft");
  if (journalStatus === "draft" || journalStatus === "reviewed") {
    if (journalStatus === "draft") await advanceReconciliationJournal(actor.userId, String(payment.reconciliation_id), "reviewed");

    await advanceReconciliationJournal(actor.userId, String(payment.reconciliation_id), "approved");
    return { posted: false, awaitingPostingBy: "an authorized Harmonious approver", commitmentEventId: null };
  }
  if (journalStatus !== "approved") fail(`The payment journal is ${journalStatus}; it cannot be posted.`);

  const { data: line } = await db()
    .from("distribution_lines")
    .select("*")
    .eq("id", payment.distribution_line_id)
    .maybeSingle();

  const effect = capitalAccountEffect({
    paymentStatus: "confirmed",
    reconciled: true,
    journalPosted: true,
    netCents: Number(payment.submitted_amount_cents),
    grossCents: Number(line?.gross_cents ?? payment.submitted_amount_cents),
    distributionType: String(line?.distribution_type ?? "ordinary") as DistributionType,
  });

  // Pilot-readiness fix: posting is one database transaction. The journal post,
  // reconciliation status, capital-account event, payment settlement, read
  // projection, line state and batch completion either all commit or none do.
  const { data: posted, error: postFailure } = await (db() as any).rpc("post_distribution_payment_atomic", {
    _payment_id: payment.id,
    _actor: actor.userId,
    _apply_capital: Boolean(effect.applies),
    _reduce_capital_cents: effect.reduceCapitalCents,
    _gross_cents: Number(line?.gross_cents ?? payment.submitted_amount_cents),
  });
  if (postFailure) fail(`Posting failed and nothing was changed: ${postFailure.message}`);
  const commitmentEventId: string | null = (posted as any)?.commitmentEventId ? String((posted as any).commitmentEventId) : null;
  await recordEvent({
    offeringId: payment.offering_id,
    batchId: payment.batch_id,
    distributionLineId: payment.distribution_line_id,
    paymentId: String(payment.id),
    journalEntryId: payment.journal_entry_id,
    event: "distribution_posted",
    toStatus: "posted",
    detail: { reduceCapitalCents: effect.reduceCapitalCents },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { posted: true, commitmentEventId, reduceCapitalCents: effect.reduceCapitalCents };
}

/** Step 1 of a reversal: a requester records why, against the original references. */
export async function reverseDistributionPayment(userId: string, paymentId: string, reason: string) {
  const actor = await assertStaff(userId, "request_reversal");
  const { data: payment } = await db()
    .from("distribution_payments")
    .select("*")
    .eq("id", paymentId)
    .maybeSingle();
  if (!payment) fail("That payment was not found.");
  if (payment.reversal_requested_by) fail("A reversal has already been requested for this payment.");
  const error = reversalRequestError({
    reason,
    originalPaymentId: payment.id,
    originalJournalEntryId: payment.journal_entry_id,
    paymentStatus: String(payment.status),
    reconciled: Boolean(payment.reconciliation_approved_by),
  });
  if (error) fail(error);

  await db()
    .from("distribution_payments")
    .update({ reversal_requested_by: actor.userId, reversal_requested_at: nowIso(), reversal_reason: reason.trim() })
    .eq("id", payment.id);
  await recordEvent({
    offeringId: payment.offering_id,
    batchId: payment.batch_id,
    distributionLineId: payment.distribution_line_id,
    paymentId: String(payment.id),
    journalEntryId: payment.journal_entry_id ?? null,
    reconciliationId: payment.reconciliation_id ?? null,
    event: "distribution_reversal_requested",
    reason,
    detail: { originalPaymentId: payment.id, originalJournalEntryId: payment.journal_entry_id ?? null },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { requested: true };
}

/**
 * Step 2 (a different person): approve the reversal. Posted entries are never
 * rewritten; accounting reverses and reclassifies forward.
 */
export async function approveDistributionReversal(userId: string, paymentId: string) {
  const actor = await assertStaff(userId, "approve_reversal");
  const { data: payment } = await db()
    .from("distribution_payments")
    .select("*")
    .eq("id", paymentId)
    .maybeSingle();
  if (!payment) fail("That payment was not found.");
  if (!payment.reversal_requested_by) fail("No reversal has been requested.");
  if (payment.reversal_approved_by) fail("This reversal is already approved.");
  const chainError = await chainCheck(paymentChain(payment), "reversal_approved", actor.userId, [payment.id, payment.batch_id]);
  if (chainError) fail(chainError);
  const reason = String(payment.reversal_reason ?? "Reversal");

  if (payment.reconciliation_id && payment.posted_at) {
    await reverseAndCorrectReconciliation(actor.userId, String(payment.reconciliation_id), reason);
  }

  await db()
    .from("distribution_payments")
    .update({
      status: "reversed",
      failure_reason: reason,
      failed_at: nowIso(),
      reversal_approved_by: actor.userId,
      reversal_approved_at: nowIso(),
    })
    .eq("id", payment.id);
  await db()
    .from("distribution_lines")
    .update({ payment_state: "reversed", accounting_state: payment.posted_at ? "reversed" : "not_started" })
    .eq("id", payment.distribution_line_id);

  await raiseException({
    offeringId: payment.offering_id,
    paymentId: String(payment.id),
    distributionLineId: payment.distribution_line_id,
    kind: "payment_reversed",
    detail: reason,
    raisedBy: actor.userId,
  });
  await recordEvent({
    offeringId: payment.offering_id,
    batchId: payment.batch_id,
    distributionLineId: payment.distribution_line_id,
    paymentId: String(payment.id),
    journalEntryId: payment.journal_entry_id ?? null,
    reconciliationId: payment.reconciliation_id ?? null,
    event: "distribution_payment_reversed",
    toStatus: "reversed",
    reason,
    detail: { requestedBy: payment.reversal_requested_by, originalJournalEntryId: payment.journal_entry_id ?? null },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { reversed: true };
}

/** A failed or returned payment is reissued as a new attempt, never rewritten. */
export async function reissueDistributionPayment(userId: string, paymentId: string, reason: string) {
  const { data: original } = await db()
    .from("distribution_payments")
    .select("*")
    .eq("id", paymentId)
    .maybeSingle();
  if (!original) fail("That payment was not found.");
  const { actor, role: reissueRole } = await assertCan(userId, String(original.offering_id), "correct");
  if (!["failed", "returned", "reversed"].includes(String(original.status))) {
    fail("Only a failed, returned or reversed payment can be reissued.");
  }
  await db()
    .from("distribution_lines")
    .update({ payment_state: "ready" })
    .eq("id", original.distribution_line_id);
  await recordEvent({
    offeringId: original.offering_id,
    batchId: original.batch_id,
    distributionLineId: original.distribution_line_id,
    paymentId: String(original.id),
    event: "distribution_payment_reissue_authorised",
    reason,
    actorUserId: actor.userId,
    actorRole: reissueRole,
  });
  return { ok: true, note: "The original payment record is preserved; the next attempt is a new record." };
}

export async function resolveDistributionException(
  userId: string,
  input: { exceptionId: string; resolution: string },
) {
  if (!input.resolution || input.resolution.trim().length < 4) {
    fail("Closing an exception needs an explanation.");
  }
  const { data: exception } = await db()
    .from("distribution_exceptions")
    .select("*")
    .eq("id", input.exceptionId)
    .maybeSingle();
  if (!exception) fail("That exception was not found.");
  // An item with no fund on it stays with Harmonious.
  const { actor, role: resolveRole } = exception.offering_id
    ? await assertCan(userId, String(exception.offering_id), "resolve_exception")
    : { actor: await assertStaff(userId, "resolve_exception"), role: "harmonious" as const };
  await db()
    .from("distribution_exceptions")
    .update({
      status: "resolved",
      resolution: input.resolution,
      resolved_by: actor.userId,
      resolved_at: nowIso(),
    })
    .eq("id", input.exceptionId);
  await recordEvent({
    offeringId: exception.offering_id,
    batchId: exception.batch_id,
    distributionLineId: exception.distribution_line_id,
    event: "distribution_exception_resolved",
    toStatus: "resolved",
    reason: input.resolution,
    actorUserId: actor.userId,
    actorRole: resolveRole,
  });
  return { ok: true };
}

// ----------------------------------------------------------------- notices

export async function publishDistributionNotice(userId: string, lineId: string) {
  const actor = await assertStaff(userId, "prepare");
  const { data: line } = await db().from("distribution_lines").select("*").eq("id", lineId).maybeSingle();
  if (!line) fail("That distribution was not found.");
  if (String(line.accounting_state) !== "posted") {
    fail("A distribution notice is issued from posted records only.");
  }
  const batch = await batchRow(String(line.batch_id));

  const { data: existing } = await db()
    .from("distribution_notices")
    .select("id, version")
    .eq("distribution_line_id", lineId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();

  const commitment = line.position_id
    ? (await commitmentStateFor([String(line.position_id)])).get(String(line.position_id))
    : null;

  const { data: instruction } = line.payment_instruction_id
    ? await db()
        .from("investor_payment_instructions")
        .select("masked_account, method")
        .eq("id", line.payment_instruction_id)
        .maybeSingle()
    : { data: null };

  const content = {
    fundId: String(batch.offering_id),
    batchNumber: Number(batch.batch_number),
    investmentProfileId: line.investment_profile_id ?? null,
    distributionType: String(line.distribution_type),
    grossCents: Number(line.gross_cents),
    withholdingCents: Number(line.withholding_cents),
    feeCents: Number(line.fee_cents),
    netCents: Number(line.net_cents),
    paymentDate: batch.payment_date ?? line.effective_date ?? null,
    paymentMethod: instruction?.method ?? line.payment_method ?? null,
    destinationEnding: instruction?.masked_account ?? null,
    characterization: line.characterization ?? {},
    remainingCommitmentCents: Number(commitment?.remainingCommitmentCents ?? 0),
    contributedCents: Number(commitment?.contributedCents ?? 0),
  };

  const { data: notice, error } = await db()
    .from("distribution_notices")
    .insert({
      distribution_line_id: lineId,
      batch_id: batch.id,
      offering_id: batch.offering_id,
      investor_user_id: line.investor_user_id,
      investment_profile_id: line.investment_profile_id,
      version: Number(existing?.version ?? 0) + 1,
      supersedes_id: existing?.id ?? null,
      status: "published",
      content,
      published_by: actor.userId,
      published_at: nowIso(),
    })
    .select("id")
    .single();
  if (error) fail(error.message);

  if (existing?.id) {
    await db()
      .from("distribution_notices")
      .update({ status: "superseded", superseded_at: nowIso() })
      .eq("id", existing.id);
  }

  await recordEvent({
    offeringId: batch.offering_id,
    batchId: String(batch.id),
    distributionLineId: lineId,
    event: "distribution_notice_published",
    toStatus: "published",
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { noticeId: String(notice.id) };
}

// -------------------------------------------------------- investor views

/** Strictly the signed-in investor's own lines, never merged across profiles. */
export async function myDistributions(userId: string, filter?: { investmentProfileId?: string | null }) {
  const actor = await actorFor(userId);
  let query = db()
    .from("distribution_lines")
    .select("*")
    .eq("investor_user_id", actor.userId)
    .order("created_at", { ascending: false });
  if (filter?.investmentProfileId) {
    query = query.eq("investment_profile_id", filter.investmentProfileId);
  }
  const { data: lines } = await query;

  const batchIds = [...new Set(((lines ?? []) as any[]).map((l) => String(l.batch_id)))];
  const { data: batches } = batchIds.length
    ? await db().from("distribution_batches").select("*").in("id", batchIds)
    : { data: [] };
  const batchById = new Map(((batches ?? []) as any[]).map((b) => [String(b.id), b]));

  const instructionIds = [
    ...new Set(
      ((lines ?? []) as any[]).map((l) => l.payment_instruction_id).filter(Boolean).map(String),
    ),
  ];
  const { data: instructions } = instructionIds.length
    ? await db()
        .from("investor_payment_instructions")
        .select("id, masked_account")
        .in("id", instructionIds)
    : { data: [] };
  const maskedById = new Map(
    ((instructions ?? []) as any[]).map((i) => [String(i.id), i.masked_account ?? null]),
  );

  const { data: notices } = await db()
    .from("distribution_notices")
    .select("id, distribution_line_id, version, content, published_at")
    .eq("investor_user_id", actor.userId)
    .eq("status", "published");
  const noticeByLine = new Map(
    ((notices ?? []) as any[]).map((n) => [String(n.distribution_line_id), n]),
  );

  const lineIds = ((lines ?? []) as any[]).map((l) => String(l.id));
  const { data: linePayments } = lineIds.length
    ? await db()
        .from("distribution_payments")
        .select("distribution_line_id, attempt, status, bank_transaction_id, reconciliation_approved_by, posted_at, settled_at")
        .in("distribution_line_id", lineIds)
        .order("attempt", { ascending: true })
    : { data: [] };
  const latestPayment = new Map<string, any>();
  for (const p of (linePayments ?? []) as any[]) latestPayment.set(String(p.distribution_line_id), p);

  const visible = ((lines ?? []) as any[]).filter((l) => {
    const batch = batchById.get(String(l.batch_id));
    return batch && ["approved", "executing", "completed", "superseded"].includes(String(batch.status));
  });

  return {
    distributions: visible.map((l) => {
      const batch = batchById.get(String(l.batch_id));
      return {
        ...investorSafeLine(l, maskedById.get(String(l.payment_instruction_id ?? "")) ?? null),
        fundName: null as string | null,
        batchNumber: Number(batch?.batch_number ?? 0),
        title: batch?.title ?? null,
        paymentDate: batch?.payment_date ?? null,
        // Plain timing wording only; the manager's written instruction stays with the fund team.
        timingLabel: investorTimingLabel({
          timing: batch?.payout_timing ?? null,
          dates: (batch?.payout_dates as string[] | null) ?? [],
          today: today(),
          plannedDate: batch?.payment_date ?? null,
          choice: (l.payout_date_choice as string | null) ?? null,
        }),
        payoutDateChoice: (l.payout_date_choice as string | null) ?? null,
        // The fund's own dates this investor may still pick; empty when the fund keeps the choice.
        payoutDateOptions: ["approved", "executing"].includes(String(batch?.status ?? "")) && Number(l.net_cents ?? 0) > 0
          ? investorDateOptions({
              timing: batch?.payout_timing ?? null,
              dates: (batch?.payout_dates as string[] | null) ?? [],
              investorsChoose: batch?.investors_choose_date !== false,
              today: today(),
              paid: ["submitted", "confirmed"].includes(String(latestPayment.get(String(l.id))?.status ?? "")),
            })
          : [],
        // Completed strictly requires bank evidence, approved reconciliation and a posted journal.
        status: (() => {
          const pay = latestPayment.get(String(l.id));
          return investorPaymentLabel({
            batchStatus: String(batch?.status ?? ""),
            reviewed: true,
            paymentStatus: pay?.status ?? null,
            bankTransactionLinked: Boolean(pay?.bank_transaction_id),
            reconciliationApproved: Boolean(pay?.reconciliation_approved_by),
            journalPosted: Boolean(pay?.posted_at && pay?.settled_at),
          });
        })(),
        notice: noticeByLine.get(String(l.id)) ?? null,
        confirmationRequired:
          !l.investor_confirmed_at && !["approved", "executing", "completed", "superseded", "cancelled"].includes(String(batch?.status ?? "")),
        kind: String(batch?.distribution_kind ?? "cash"),
        shares: l.shares_allocated == null ? null : Number(l.shares_allocated),
        shareIssuer: batch?.share_issuer ?? null,
        shareDestination: l.share_destination ?? null,
      };
    }),
  };
}

export async function distributionForInvestor(userId: string, lineId: string) {
  const actor = await actorFor(userId);
  const { data: line } = await db().from("distribution_lines").select("*").eq("id", lineId).maybeSingle();
  if (!line) fail("That distribution was not found.");
  if (String(line.investor_user_id ?? "") !== actor.userId) {
    forbid("that distribution belongs to another investor.");
  }
  const batch = await batchRow(String(line.batch_id));
  if (!["approved", "executing", "completed", "superseded"].includes(String(batch.status))) {
    forbid("that distribution has not been approved for release.");
  }
  const { data: instruction } = line.payment_instruction_id
    ? await db()
        .from("investor_payment_instructions")
        .select("masked_account")
        .eq("id", line.payment_instruction_id)
        .maybeSingle()
    : { data: null };
  const { data: notice } = await db()
    .from("distribution_notices")
    .select("id, version, content, published_at")
    .eq("distribution_line_id", lineId)
    .eq("status", "published")
    .maybeSingle();

  return {
    line: investorSafeLine(line, instruction?.masked_account ?? null),
    notice: notice ?? null,
    batch: {
      number: Number(batch.batch_number),
      title: batch.title,
      paymentDate: batch.payment_date,
      distributionType: batch.distribution_type,
    },
  };
}

// ------------------------------------------------------ operations views

/**
 * An open distribution line recorded before the investor saved their bank details picks up
 * their confirmed instruction now, so one investor shows the same destination on every screen.
 * The line is updated in place and each change is logged. Nothing is approved or paid here.
 */
async function syncOpenLineDestinations(
  lines: any[],
  batches: Array<{ id: string; status: string }>,
  actorUserId: string,
  actorRole: string,
): Promise<DestinationSyncBinding[]> {
  const statusById = new Map(batches.map((b) => [String(b.id), String(b.status)]));
  const open = (lines ?? []).filter(
    (l) => !l.payment_instruction_id
      && !PAID_PAYMENT_STATES.includes(String(l.payment_state ?? ""))
      && !LOCKED_DISTRIBUTION_STATUSES.includes(String(statusById.get(String(l.batch_id)) ?? "")),
  );
  if (!open.length) return [];
  const owners = [...new Set(open.map((l) => l.investor_user_id).filter(Boolean).map(String))];
  const profiles = [...new Set(open.map((l) => l.investment_profile_id).filter(Boolean).map(String))];
  if (!owners.length && !profiles.length) return [];
  const grouped = <T,>(arr: T[], size: number): T[][] =>
    arr.length ? arr.reduce<T[][]>((acc, _v, i) => (i % size ? acc : [...acc, arr.slice(i, i + size)]), []) : [];
  const found = new Map<string, SyncInstruction>();
  const groups = [
    ...grouped(owners, 60).map((g) => ({ owners: g, profiles: [] as string[] })),
    ...grouped(profiles, 60).map((g) => ({ owners: [] as string[], profiles: g })),
  ];
  for (const g of groups) {
    const parts: string[] = [];
    if (g.owners.length) parts.push(`investor_user_id.in.(${g.owners.join(",")})`);
    if (g.profiles.length) parts.push(`investment_profile_id.in.(${g.profiles.join(",")})`);
    const { data: rows } = await db()
      .from("investor_payment_instructions")
      .select("*")
      .eq("status", "approved")
      .eq("verification_status", "verified")
      .is("revoked_at", null)
      .is("superseded_at", null)
      .or(parts.join(","));
    for (const r of (rows ?? []) as SyncInstruction[]) found.set(String(r.id), r);
  }
  const plan = destinationSyncPlan(open as SyncLine[], [...found.values()], statusById);
  if (!plan.length) return [];
  const byLine = new Map(plan.map((b) => [b.lineId, b]));
  for (const l of lines) {
    const b = byLine.get(String(l.id));
    if (!b) continue;
    l.payment_instruction_id = b.instructionId;
    l.payment_instruction_version = b.instructionVersion;
    l.payment_method = b.method;
    l.destination_verified = true;
  }
  for (const b of plan) {
    const { error } = await db()
      .from("distribution_lines")
      .update({
        payment_instruction_id: b.instructionId,
        payment_instruction_version: b.instructionVersion,
        payment_method: b.method,
        destination_verified: true,
        updated_at: nowIso(),
      })
      .eq("id", b.lineId)
      .is("payment_instruction_id", null);
    if (error) continue;
    await recordEvent({
      offeringId: b.offeringId,
      batchId: b.batchId,
      distributionLineId: b.lineId,
      instructionId: b.instructionId,
      event: "payment_instruction_attached",
      reason: "The investor's confirmed bank instruction was saved after this distribution line was recorded, and the line picked it up when the distribution was opened.",
      detail: { instructionVersion: b.instructionVersion, method: b.method, autoAttached: true },
      actorUserId,
      actorRole,
    });
  }
  return plan;
}

export async function distributionsWorkspace(userId: string, offeringId?: string | null) {
  // A fund's own manager opens the same working screen for that one fund; every fund at once stays with Harmonious.
  const viewerRole = offeringId ? (await assertSee(userId, offeringId)).role : (await assertStaff(userId), "harmonious" as const);
  let batchQuery = db()
    .from("distribution_batches")
    .select("*")
    .order("created_at", { ascending: false });
  if (offeringId) batchQuery = batchQuery.eq("offering_id", offeringId);
  const { data: batches } = await batchQuery;

  const batchIds = ((batches ?? []) as any[]).map((b) => String(b.id));
  const { data: lines } = batchIds.length
    ? await db().from("distribution_lines").select("*").in("batch_id", batchIds)
    : { data: [] };
  // An open line recorded before the investor saved their bank details picks up their confirmed instruction now.
  await syncOpenLineDestinations((lines ?? []) as any[], (batches ?? []) as any[], userId, viewerRole);
  let exceptionQuery = db().from("distribution_exceptions").select("*").eq("status", "open");
  // One fund's screen reads only that fund's open items.
  if (offeringId) exceptionQuery = exceptionQuery.eq("offering_id", offeringId);
  const { data: exceptions } = await exceptionQuery;

  const openByLine = new Set(
    ((exceptions ?? []) as any[]).map((e) => String(e.distribution_line_id ?? "")),
  );
  const batchById = new Map(((batches ?? []) as any[]).map((b) => [String(b.id), b]));

  const instructionIds = [
    ...new Set(((lines ?? []) as any[]).map((l) => l.payment_instruction_id).filter(Boolean).map(String)),
  ];
  const { data: instructions } = instructionIds.length
    ? await db().from("investor_payment_instructions").select("*").in("id", instructionIds)
    : { data: [] };
  const instructionById = new Map(((instructions ?? []) as any[]).map((i) => [String(i.id), i]));

  const { data: payments } = batchIds.length
    ? await db()
        .from("distribution_payments")
        .select("id, distribution_line_id, attempt, status, bank_transaction_id, reconciled_by, reconciliation_approved_by, posted_at, settled_at, match_outcome, reversal_requested_by, submitted_by")
        .in("batch_id", batchIds)
        .order("attempt", { ascending: true })
    : { data: [] };
  const paymentByLine = new Map<string, any>();
  for (const p of (payments ?? []) as any[]) paymentByLine.set(String(p.distribution_line_id), p);

  // Identity per investor: the person's single approved check (login identity), never inferred.
  const investorIds = [...new Set(((lines ?? []) as any[]).map((l) => l.investor_user_id).filter(Boolean).map(String))];
  const { data: obs } = investorIds.length
    ? await db().from("investor_onboardings").select("investor_user_id, offering_id, person_id").in("investor_user_id", investorIds).not("person_id", "is", null)
    : { data: [] };
  const personByKey = new Map<string, string>();
  for (const o of (obs ?? []) as any[]) {
    personByKey.set(`${o.offering_id}:${o.investor_user_id}`, String(o.person_id));
    if (!personByKey.has(`*:${o.investor_user_id}`)) personByKey.set(`*:${o.investor_user_id}`, String(o.person_id));
  }
  const { approvedPersonVerification } = await import("@/lib/person-identity.server");
  const identityByPerson = new Map<string, boolean>();
  const personIds = [...new Set(personByKey.values())];
  for (let i = 0; i < personIds.length; i += 8) {
    const group = personIds.slice(i, i + 8);
    const found = await Promise.all(group.map((pid) => approvedPersonVerification(pid)));
    group.forEach((pid, index) => identityByPerson.set(pid, Boolean(found[index])));
  }

  const now = nowIso();
  const rows = ((lines ?? []) as any[]).map((l) => {
    const batch = batchById.get(String(l.batch_id));
    const personId = personByKey.get(`${l.offering_id}:${l.investor_user_id}`) ?? personByKey.get(`*:${l.investor_user_id}`) ?? null;
    const identityVerified = personId ? identityByPerson.get(personId) ?? false : false;
    const instruction = instructionById.get(String(l.payment_instruction_id ?? ""));
    const coolingOffActive = instruction?.cooling_off_until
      ? new Date(instruction.cooling_off_until).getTime() > new Date(now).getTime() &&
        !instruction.cooling_off_waived_by
      : false;
    const bucket = distributionBucket({
      batchStatus: String(batch?.status ?? "draft") as BatchStatus,
      approvalState: String(l.approval_state),
      paymentState: String(l.payment_state) as any,
      reconciliationState: String(l.reconciliation_state),
      accountingState: String(l.accounting_state),
      hasOpenException: openByLine.has(String(l.id)),
      destinationStatus: (instruction?.status ?? null) as PaymentInstructionStatus | null,
      coolingOffActive,
      executionBlockerCount: 0,
    });
    return {
      id: String(l.id),
      batchId: String(l.batch_id),
      batchNumber: Number(batch?.batch_number ?? 0),
      offeringId: String(l.offering_id),
      displayName: l.display_name,
      grossCents: Number(l.gross_cents),
      withholdingCents: Number(l.withholding_cents),
      netCents: Number(l.net_cents),
      destinationEnding: instruction?.masked_account ?? null,
      destinationStatus: instruction?.status ?? null,
      coolingOffActive,
      identityVerified,
      hasInvestorAccount: Boolean(l.investor_user_id),
      approvalState: String(l.approval_state),
      paymentState: String(l.payment_state),
      reconciliationState: String(l.reconciliation_state),
      accountingState: String(l.accounting_state),
      paymentId: paymentByLine.get(String(l.id))?.id
        ? String(paymentByLine.get(String(l.id)).id)
        : null,
      bucket,
      ...(() => {
        const pay = paymentByLine.get(String(l.id));
        const stage = operationsStage({
          batchStatus: String(batch?.status ?? "draft"),
          lineApproved: String(l.approval_state ?? "") === "approved",
          reviewed: Boolean(batch?.reviewed_by),
          paymentStatus: pay?.status ?? null,
          bankTransactionLinked: Boolean(pay?.bank_transaction_id),
          reconciliationApproved: Boolean(pay?.reconciliation_approved_by),
          journalPosted: Boolean(pay?.posted_at && pay?.settled_at),
          hasOpenException: openByLine.has(String(l.id)),
        });
        return {
          stage,
          stageLabel: OPERATIONS_STAGE_LABELS[stage],
          matchOutcome: pay?.match_outcome ?? null,
          reconciliationPrepared: Boolean(pay?.reconciled_by),
          reconciliationApproved: Boolean(pay?.reconciliation_approved_by),
          reversalRequested: Boolean(pay?.reversal_requested_by),
        };
      })(),
    };
  });

  return {
    batches: ((batches ?? []) as any[]).map((b) => ({
      id: String(b.id),
      offeringId: String(b.offering_id),
      batchNumber: Number(b.batch_number),
      version: Number(b.version),
      title: b.title,
      distributionType: b.distribution_type,
      status: String(b.status),
      declaredAmountCents: Number(b.declared_amount_cents),
      totalGrossCents: Number(b.total_gross_cents),
      totalWithholdingCents: Number(b.total_withholding_cents),
      totalNetCents: Number(b.total_net_cents),
      reserveCents: Number(b.reserve_cents),
      recipientCount: Number(b.recipient_count),
      balances: Boolean(b.balances),
      balanceDetail: b.balance_detail ?? {},
      managerApproved: Boolean(b.manager_approved_by),
      finalApproved: Boolean(b.final_approved_by),
      economicSnapshotHash: b.economic_snapshot_hash ?? null,
    })),
    lines: rows,
    /** "manager" when the fund's own manager opened it; accounting-only steps are hidden for them. */
    viewerRole,
    exceptions: ((exceptions ?? []) as any[]).map((e) => ({
      id: String(e.id),
      kind: String(e.kind),
      severity: String(e.severity),
      detail: e.detail,
      batchId: e.batch_id,
      distributionLineId: e.distribution_line_id,
    })),
  };
}

/** Managers see progress and totals for their funds. Never a destination. */
export async function managerDistributionBoard(userId: string, offeringId?: string | null) {
  const actor = await actorFor(userId);
  const allowed = actor.isStaff ? null : actor.managedOfferingIds;
  if (allowed && allowed.length === 0) forbid("you do not manage any funds.");
  if (offeringId && allowed && !allowed.includes(offeringId)) {
    forbid("that fund is not one you manage.");
  }

  let query = db().from("distribution_batches").select("*").order("created_at", { ascending: false });
  if (offeringId) query = query.eq("offering_id", offeringId);
  else if (allowed) query = query.in("offering_id", allowed);
  const { data: batches } = await query;

  const batchIds = ((batches ?? []) as any[]).map((b) => String(b.id));
  const { data: lines } = batchIds.length
    ? await db().from("distribution_lines").select("*").in("batch_id", batchIds)
    : { data: [] };

  // Every fund this person works on, so the page opens the same full
  // breakdown the fund screen shows instead of a second, shorter list.
  const batchList = (batches ?? []) as any[];
  const fundIds = offeringId
    ? [offeringId]
    : allowed ?? [...new Set(batchList.map((b) => String(b.offering_id)))];
  const { data: fundRows } = fundIds.length
    ? await db().from("offerings").select("id, name").in("id", fundIds)
    : { data: [] };
  const fundName = new Map(((fundRows ?? []) as any[]).map((f) => [String(f.id), String(f.name ?? "Fund")]));
  const funds = fundIds
    .map((id) => {
      const own = batchList.filter((b) => String(b.offering_id) === id);
      return {
        id,
        name: fundName.get(id) ?? "Fund",
        distributionCount: own.length,
        currentBatchId: currentDistributionBatchId(
          own.map((b) => ({ id: String(b.id), status: String(b.status), createdAt: b.created_at as string | null })),
        ),
      };
    })
    .sort((a, b) => Number(Boolean(b.currentBatchId)) - Number(Boolean(a.currentBatchId)) || a.name.localeCompare(b.name));

  return {
    funds,
    batches: ((batches ?? []) as any[]).map((b) => ({
      id: String(b.id),
      offeringId: String(b.offering_id),
      batchNumber: Number(b.batch_number),
      title: b.title,
      distributionType: b.distribution_type,
      status: String(b.status),
      totalGrossCents: Number(b.total_gross_cents),
      totalWithholdingCents: Number(b.total_withholding_cents),
      totalNetCents: Number(b.total_net_cents),
      recipientCount: Number(b.recipient_count),
      managerApproved: Boolean(b.manager_approved_by),
      finalApproved: Boolean(b.final_approved_by),
      paymentStatus: String(b.payment_status),
    })),
    lines: ((lines ?? []) as any[]).map(managerSafeLine),
  };
}

/** The complete reconstruction an auditor needs, in order. */
export async function distributionAuditTrail(userId: string, batchId: string) {
  const batch = await batchRow(batchId);
  await assertSee(userId, String(batch.offering_id));
  const [{ data: lines }, { data: payments }, { data: events }, { data: exceptions }, { data: notices }] =
    await Promise.all([
      db().from("distribution_lines").select("*").eq("batch_id", batchId),
      db().from("distribution_payments").select("*").eq("batch_id", batchId),
      db()
        .from("distribution_events")
        .select("*")
        .eq("batch_id", batchId)
        .order("created_at", { ascending: true }),
      db().from("distribution_exceptions").select("*").eq("batch_id", batchId),
      db().from("distribution_notices").select("*").eq("batch_id", batchId),
    ]);

  const paymentIds = ((payments ?? []) as any[]).map((p) => String(p.id));
  const { data: providerEvents } = paymentIds.length
    ? await db().from("distribution_provider_events").select("*").in("payment_id", paymentIds)
    : { data: [] };

  return {
    batch,
    lines: lines ?? [],
    payments: payments ?? [],
    providerEvents: providerEvents ?? [],
    exceptions: exceptions ?? [],
    notices: notices ?? [],
    events: events ?? [],
  };
}

/** Provider intake is a Harmonious-operated action, never an open endpoint. */
export async function assertStaffForProviderIntake(userId: string) {
  return assertStaff(userId);
}

// Shared with distributions-inkind.server.ts (same authority, same destination reading).
export { assertCan as distributionAuthority, roleForOffering as distributionRole, destinationFromRow, batchRow as distributionBatchRow, recordEvent as recordDistributionEvent, syncOpenLineDestinations };


/** Refuse an economic date that falls in a closed or locked accounting period of this fund's book. */
async function assertPayoutDateOpen(offeringId: string, sentOn: string) {
  const err = payoutSentDateError(sentOn, today());
  if (err) fail(err);
  const { data: book } = await db().from("ledger_books").select("id").eq("offering_id", offeringId).maybeSingle();
  if (!book) return;
  const { data: periods } = await db()
    .from("accounting_periods")
    .select("label, status")
    .eq("book_id", book.id)
    .lte("period_start", sentOn)
    .gte("period_end", sentOn);
  const shut = ((periods ?? []) as any[]).find((p) => periodRefusesDate(String(p.status)));
  if (shut) fail(`The sent date ${sentOn} falls in ${shut.label ?? "an accounting period"}, which is ${shut.status}. Choose a date in an open period.`);
}

/** Pilot parallel mode: Harmonious never records payouts for a fund whose official process is elsewhere. */
async function assertNotParallelPilot(offeringId: string) {
  const { data } = await db()
    .from("financial_pilots")
    .select("status")
    .eq("offering_id", offeringId)
    .neq("status", "withdrawn")
    .maybeSingle();
  if (data && !["evaluating", "withdrawn"].includes(String(data.status))) {
    fail("PARALLEL PILOT: this fund's official payment process remains authoritative. Harmonious may calculate and prepare the payout for comparison but cannot record it as sent.");
  }
}

/**
 * Change a payout's economic sent date before it is posted. Logged append-only.
 */
export async function setDistributionPaymentSentDate(userId: string, input: { paymentId: string; sentOn: string; reason: string }) {
  const { data: payment } = await db().from("distribution_payments").select("*").eq("id", input.paymentId).maybeSingle();
  if (!payment) fail("That payment was not found.");
  const { actor } = await assertCan(userId, String(payment.offering_id), "execute");
  if (payment.posted_at) fail("This payment is already posted; correct the date with a reviewed reversal instead.");
  if (!input.reason || input.reason.trim().length < 5) fail("Say why the sent date is changing.");
  await assertPayoutDateOpen(String(payment.offering_id), input.sentOn);
  if (payment.sent_on === input.sentOn) return { ok: true, unchanged: true };
  await db().from("distribution_payment_date_changes").insert({
    payment_id: payment.id,
    previous_sent_on: payment.sent_on ?? null,
    new_sent_on: input.sentOn,
    reason: input.reason.trim(),
    changed_by: actor.userId,
  });
  await db().from("distribution_payments").update({ sent_on: input.sentOn }).eq("id", payment.id);
  await recordEvent({
    offeringId: payment.offering_id,
    batchId: payment.batch_id,
    distributionLineId: payment.distribution_line_id,
    paymentId: String(payment.id),
    event: "distribution_payment_sent_date_changed",
    detail: { from: payment.sent_on ?? null, to: input.sentOn },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { ok: true };
}


/**
 * Email the investor asking them to add (or confirm) their distribution bank details on
 * their own payouts page. Sends a request only: it never records, verifies or approves a
 * destination, and never moves money. One email per line per day.
 */
export async function requestDistributionBankDetails(userId: string, lineId: string) {
  const { data: line } = await db().from("distribution_lines").select("id, offering_id, investor_user_id, display_name, net_cents").eq("id", lineId).maybeSingle();
  if (!line) throw new Error("That investor payment wasn't found.");
  await assertSee(userId, String(line.offering_id));
  if (!line.investor_user_id) throw new Error("This investor hasn't created an account yet, so they can't add bank details. Send their invitation first.");
  const { data: u } = await db().auth.admin.getUserById(String(line.investor_user_id));
  const email = u?.user?.email;
  if (!email) throw new Error("No email is recorded for this investor.");
  const { data: fund } = await db().from("offerings").select("name").eq("id", line.offering_id).maybeSingle();
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const day = new Date().toISOString().slice(0, 10);
  const result: any = await sendTemplateEmail("signing-reminder", email, {
    managed: true,
    inboxForAnyUser: true,
    idempotencyKey: `distribution-bank-details:${line.id}:${day}`,
    templateData: {
      recipientName: line.display_name || "there",
      documentTitle: "Bank details for your distribution",
      fundName: fund?.name ?? "your fund",
      steps: [
        "Sign in to your account",
        "Open Payouts and add the bank account you want paid",
        "We confirm the details with you before any payment is made",
      ],
      ctaUrl: "https://app.harmonious.co/investor-distributions",
      ctaLabel: "Add bank details",
    },
  });
  if (result && result.sent === false) return { sent: false, reason: result.reason ?? "not_sent" };
  return { sent: true };
}

// ------------------------------------------- information requests after approval

/**
 * Investor-safe list of what each investor in one distribution still needs to provide.
 * Read-only and loaded in bulk. Holds and screening outcomes are never part of it.
 */
export async function infoStateForBatch(batch: any, lines: any[]) {
  const offeringId = String(batch.offering_id);
  const onboardings = await db().from("investor_onboardings").select("id, person_id, investor_user_id, investment_profile_id, updated_at").eq("offering_id", offeringId).is("removed_at", null).order("updated_at", { ascending: false });
  // A line keeps the sign-in it was created with; the investment's current sign-in is what counts.
  lines = lines.map((l) => l.investor_user_id ? l : { ...l, investor_user_id: currentLineLogin(l, (onboardings.data ?? []) as any[]) });
  const userIds = [...new Set(lines.map((l) => l.investor_user_id).filter(Boolean).map(String))];
  const profileIds = [...new Set(lines.map((l) => l.investment_profile_id).filter(Boolean).map(String))];
  const positionIds = [...new Set(lines.map((l) => l.position_id).filter(Boolean).map(String))];
  const none = { data: [] as any[] };
  const [positions, instructions, taxByProfile, taxByUser, preAccount, taxForms] = await Promise.all([
    positionIds.length ? db().from("investor_positions").select("id, person_id").in("id", positionIds) : none,
    userIds.length
      ? db().from("investor_payment_instructions").select("investor_user_id, status, verification_status").or(`offering_id.eq.${offeringId},offering_id.is.null`).in("investor_user_id", userIds).is("revoked_at", null).is("superseded_at", null)
      : none,
    profileIds.length ? db().from("investor_tax_profiles").select("investment_profile_id, documentation_status, documentation_expires_on, updated_at").in("investment_profile_id", profileIds).order("updated_at", { ascending: false }) : none,
    userIds.length ? db().from("investor_tax_profiles").select("investor_user_id, documentation_status, documentation_expires_on, updated_at").in("investor_user_id", userIds).order("updated_at", { ascending: false }) : none,
    profileIds.length
      ? db().from("investor_payment_instructions").select("investment_profile_id, status, verification_status").eq("offering_id", offeringId).is("investor_user_id", null).in("investment_profile_id", profileIds).is("revoked_at", null).is("superseded_at", null)
      : none,
    profileIds.length ? taxFormsForProfiles(db(), profileIds) : Promise.resolve([]),
  ]);
  const personByPosition = new Map(((positions.data ?? []) as any[]).map((p) => [String(p.id), p.person_id ? String(p.person_id) : null]));
  const obs = (onboardings.data ?? []) as any[];
  const personFor = (l: any) =>
    // A fund-level confirmation request names the investment's own person directly.
    l.confirmation_person_id ??
    (l.investor_user_id ? obs.find((o) => String(o.investor_user_id ?? "") === String(l.investor_user_id) && o.person_id)?.person_id : null) ??
    (l.investment_profile_id ? obs.find((o) => String(o.investment_profile_id ?? "") === String(l.investment_profile_id) && o.person_id)?.person_id : null) ??
    personByPosition.get(String(l.position_id ?? "")) ?? null;
  const personIds = [...new Set(lines.map(personFor).filter(Boolean).map(String))];
  const obIds = obs.map((o) => String(o.id));
  const [checks, persons, loginChecks, taxUploads] = await Promise.all([
    personIds.length ? db().from("identity_check_results").select("person_id, check_kind, harmonious_status, evaluated_at").in("person_id", personIds).eq("check_kind", "identity").order("evaluated_at", { ascending: false }) : none,
    personIds.length ? db().from("persons").select("id, email, kyc_status, kyc_verified_at, identity_verified_at").in("id", personIds) : none,
    import("@/lib/distribution-identity.server").then((m) => m.loginChecksByPerson(personIds)),
    obIds.length ? db().from("investor_documents").select("id, onboarding_id, investment_profile_id, user_id, prepared_for_person_id, doc_kind, review_status, file_name").in("onboarding_id", obIds).eq("doc_kind", "tax_form").order("uploaded_at", { ascending: false }) : none,
  ]);
  const uploadsByOnboarding = new Map<string, TaxUpload[]>();
  for (const row of (taxUploads.data ?? []) as TaxUpload[]) {
    const key = String(row.onboarding_id ?? "");
    uploadsByOnboarding.set(key, [...(uploadsByOnboarding.get(key) ?? []), row]);
  }
  const personById = new Map(((persons.data ?? []) as any[]).map((p) => [String(p.id), p]));
  const emailByPerson = new Map(((persons.data ?? []) as any[]).map((p) => [String(p.id), String(p.email ?? "").trim().toLowerCase() || null]));
  const taxState = (row: any): EvidenceState => {
    if (!row) return "missing";
    if (row.documentation_expires_on && String(row.documentation_expires_on) < today()) return "expired";
    return evidenceFrom(row.documentation_status);
  };
  const confirmationOpen = !["approved", "executing", "completed", "superseded", "cancelled"].includes(String(batch.status));
  return lines.map((l) => {
    const personId = personFor(l);
    // Bank details saved under the sign-in and any saved for the investment before it had one both count.
    const mine = [
      ...(l.investor_user_id ? ((instructions.data ?? []) as any[]).filter((i) => String(i.investor_user_id) === String(l.investor_user_id)) : []),
      ...((preAccount.data ?? []) as any[]).filter((i) => l.investment_profile_id && String(i.investment_profile_id) === String(l.investment_profile_id)),
    ];
    const tax = l.investment_profile_id
      ? ((taxByProfile.data ?? []) as any[]).find((t) => String(t.investment_profile_id) === String(l.investment_profile_id))
      : ((taxByUser.data ?? []) as any[]).find((t) => String(t.investor_user_id) === String(l.investor_user_id ?? ""));
    const check = ((checks.data ?? []) as any[]).find((c) => String(c.person_id) === String(personId ?? ""));
    const person = personId ? personById.get(String(personId)) : null;
    const onboarding = (l.investment_profile_id ? obs.find((o) => String(o.investment_profile_id ?? "") === String(l.investment_profile_id)) : null)
      ?? (l.investor_user_id ? obs.find((o) => String(o.investor_user_id ?? "") === String(l.investor_user_id)) : null)
      ?? (personId ? obs.find((o) => String(o.person_id ?? "") === String(personId)) : null);
    const uploadRows = onboarding ? uploadsByOnboarding.get(String(onboarding.id)) ?? [] : [];
    const completedOutside = onboarding
      ? pendingTaxUpload(uploadRows.filter((row) => row.review_status === "completed_outside"), onboarding)
      : null;
    const reviewUpload = onboarding
      ? pendingTaxUpload(uploadRows.filter((row) => ["new", "accepted"].includes(row.review_status ?? "new")), onboarding)
      : null;
    const taxDocument = taxDocumentEvidence({
      profileState: taxState(tax),
      profileId: l.investment_profile_id ? String(l.investment_profile_id) : null,
      forms: taxForms,
      completedOutside,
      today: today(),
    });
    const items = missingInfoItems({
      kind: String(batch.distribution_kind ?? "cash"),
      netCents: Number(l.cash_cents ?? l.net_cents ?? 0),
      hasAccount: Boolean(l.investor_user_id),
      destinationVerified: Boolean(l.payment_instruction_id) && l.destination_verified === true,
      approvedAccountOnFile: mine.some((i) => ["active", "approved", "verified"].includes(String(i.status))),
      accountInReview: mine.some((i) => ["draft", "pending_verification", "pending_review"].includes(String(i.status))),
      confirmationRequired: Boolean(l.investor_confirmation_required),
      confirmedAt: l.investor_confirmed_at ?? null,
      confirmationOpen,
      taxDocument,
      taxDocumentReviewPending: taxDocument !== "clear" && Boolean(reviewUpload),
      identity: identityEvidenceWithLoginCheck(
        identityEvidenceWithRecentClear(
          evidenceFrom(check?.harmonious_status),
          person?.kyc_status,
          person?.kyc_verified_at ?? person?.identity_verified_at,
        ),
        personId ? loginChecks.get(String(personId)) ?? [] : [],
      ),
    });
    return { line: l, items, personEmail: personId ? emailByPerson.get(String(personId)) ?? null : null, onboardingId: onboarding ? String(onboarding.id) : null };
  });
}

async function lastInfoRequests(lineIds: string[]) {
  const latest = new Map<string, { at: string; outcome: string; items: string[] }>();
  if (!lineIds.length) return latest;
  const { data } = await db().from("distribution_events").select("distribution_line_id, detail, created_at")
    .eq("event", "distribution_information_requested").in("distribution_line_id", lineIds).order("created_at", { ascending: false });
  for (const e of (data ?? []) as any[]) {
    const id = String(e.distribution_line_id);
    if (!latest.has(id)) latest.set(id, { at: String(e.created_at), outcome: String(e.detail?.outcome ?? "not_sent"), items: (e.detail?.items as string[]) ?? [] });
  }
  return latest;
}

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** One email: the upcoming distribution and what is still needed. Asks only; changes nothing else. */
async function sendInfoRequest(state: Awaited<ReturnType<typeof infoStateForBatch>>[number], batch: any, fundName: string, actor: { userId: string; role: string }, automatic: boolean) {
  const l = state.line;
  let email = state.personEmail;
  if (l.investor_user_id) {
    const { data: u } = await db().auth.admin.getUserById(String(l.investor_user_id));
    email = u?.user?.email ?? email;
  }
  let outcome: "sent" | "not_sent" | "opted_out" | "no_email" = "no_email";
  if (email) {
    const { ONBOARD_ORIGIN } = await import("@/lib/onboard-portal-model");
    const firstTime = !l.investor_user_id;
    try {
      const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
      const result: any = await sendTemplateEmail("distribution-information-request", email, {
        managed: true,
        inboxForAnyUser: true,
        idempotencyKey: `distribution-info:${l.id}:${today()}`,
        templateData: {
          recipientName: l.display_name || "there",
          fundName,
          distributionType: DISTRIBUTION_TYPE_LABELS[String(l.distribution_type) as DistributionType] ?? "Distribution",
          gross: usd(Number(l.gross_cents ?? 0)),
          fees: Number(l.fee_cents ?? 0) ? usd(Number(l.fee_cents)) : "",
          net: usd(Number(l.net_cents ?? 0)),
          timing: investorTimingLabel({
            timing: batch.payout_timing ?? null,
            dates: (batch.payout_dates as string[] | null) ?? [],
            today: today(),
            plannedDate: batch.payment_date ?? null,
            choice: (l.payout_date_choice as string | null) ?? null,
          }) ?? "",
          items: state.items.map((i) => i.label),
          ctaUrl: firstTime && state.onboardingId ? `${ONBOARD_ORIGIN}/onboard/i/${state.onboardingId}` : "https://app.harmonious.co/investor-distributions",
          firstTime,
        },
      });
      outcome = result && result.sent === false ? (result.reason === "recipient_suppressed" ? "opted_out" : "not_sent") : "sent";
    } catch (error) {
      console.error("[distribution-info-request] send failed", l.id, error);
      outcome = "not_sent";
    }
  }
  await recordEvent({
    offeringId: l.offering_id,
    batchId: l.batch_id,
    distributionLineId: String(l.id),
    event: "distribution_information_requested",
    detail: { items: state.items.map((i) => i.key), outcome, automatic },
    actorUserId: actor.userId,
    actorRole: actor.role,
  });
  return outcome;
}

/** Most emails one approval sends in a single request; the rest stay listed with a Send button. */
const INFO_REQUEST_LIMIT = 100;

/**
 * After manager approval: email each investor who is still missing something. Never throws
 * into the approval; each outcome is recorded on the investor's row.
 */
async function sendDistributionInfoRequests(batchId: string, actor: { userId: string; role: string }) {
  const batch = await batchRow(batchId);
  const { data: lines } = await db().from("distribution_lines").select("*").eq("batch_id", batchId);
  const states = (await infoStateForBatch(batch, (lines ?? []) as any[])).filter((s) => s.items.length > 0);
  const already = await lastInfoRequests(states.map((s) => String(s.line.id)));
  const due = states.filter((s) => !already.has(String(s.line.id))).slice(0, INFO_REQUEST_LIMIT);
  const { data: fund } = await db().from("offerings").select("name").eq("id", batch.offering_id).maybeSingle();
  let sent = 0;
  for (let i = 0; i < due.length; i += 5) {
    const outcomes = await Promise.all(due.slice(i, i + 5).map((s) => sendInfoRequest(s, batch, fund?.name ?? "your fund", actor, true)));
    sent += outcomes.filter((o) => o === "sent").length;
  }
  return { needed: states.length, sent };
}

/** Fund team and Harmonious: who still owes information on one distribution, and what was asked. */
export async function distributionInfoStatus(userId: string, batchId: string) {
  const batch = await batchRow(batchId);
  const { role } = await roleForOffering(userId, String(batch.offering_id));
  if (role === "investor") forbid("that distribution is not one you manage.");
  const { requestOpen, outcomeLabel } = await import("@/lib/distribution-info-request");
  const open = requestOpen({ managerApproved: Boolean(batch.manager_approved_by), status: String(batch.status) });
  const { data: lines } = await db().from("distribution_lines").select("*").eq("batch_id", batchId);
  // The same hold the payment check enforces, shown on the investor's row. Reading it changes nothing.
  const { data: openHolds } = await db().from("investor_information_confirmations").select("onboarding_id, requested_at, last_emailed_at")
    .eq("offering_id", String(batch.offering_id)).is("confirmed_at", null).is("hold_overridden_at", null);
  const heldIds = [...new Set(((openHolds ?? []) as any[]).map((h) => String(h.onboarding_id)))];
  const { data: heldInvestments } = heldIds.length
    ? await db().from("investor_onboardings").select("id, investor_user_id, position_id, investment_profile_id").in("id", heldIds).is("removed_at", null)
    : { data: [] as any[] };
  const { lineMatchesInvestment } = await import("@/lib/distributions-model");
  const holds = ((lines ?? []) as any[]).flatMap((l) => {
    const o = ((heldInvestments ?? []) as any[]).find((x) => lineMatchesInvestment(l, x));
    if (!o) return [];
    const h = ((openHolds ?? []) as any[]).find((x) => String(x.onboarding_id) === String(o.id));
    return [{ lineId: String(l.id), onboardingId: String(o.id), askedAt: (h?.last_emailed_at ?? h?.requested_at ?? null) as string | null }];
  });
  const hold = { holds, canReleaseHold: role === "harmonious" || role === "manager", offeringId: String(batch.offering_id) };
  if (!open) return { open, rows: [], ...hold };
  const states = (await infoStateForBatch(batch, (lines ?? []) as any[])).filter((s) => s.items.length > 0);
  const last = await lastInfoRequests(states.map((s) => String(s.line.id)));
  return {
    open,
    ...hold,
    rows: states.map((s) => {
      const request = last.get(String(s.line.id)) ?? null;
      return {
        lineId: String(s.line.id),
        displayName: (s.line.display_name as string | null) ?? "Investor",
        items: s.items.map((i) => i.short),
        requestedAt: request?.at ?? null,
        outcome: request?.outcome ?? null,
        outcomeLabel: outcomeLabel(request?.outcome),
      };
    }),
  };
}

/** Send again for one investor, once a day. That fund's managers or Harmonious only. */
export async function resendDistributionInfoRequest(userId: string, lineId: string) {
  const { data: line } = await db().from("distribution_lines").select("*").eq("id", lineId).maybeSingle();
  if (!line) fail("That investor payment wasn't found.");
  const batch = await batchRow(String(line.batch_id));
  const { actor, role } = await roleForOffering(userId, String(batch.offering_id));
  if (role === "investor") forbid("that distribution is not one you manage.");
  const { requestOpen, resendProblem } = await import("@/lib/distribution-info-request");
  if (!requestOpen({ managerApproved: Boolean(batch.manager_approved_by), status: String(batch.status) })) {
    fail("Information can be requested once the fund manager has approved, and until the distribution is finished.");
  }
  const [state] = await infoStateForBatch(batch, [line]);
  if (!state || state.items.length === 0) fail("This investor has nothing left to provide.");
  const last = (await lastInfoRequests([lineId])).get(lineId);
  const problem = last?.outcome === "sent" ? resendProblem(last.at) : null;
  if (problem) fail(problem);
  const { data: fund } = await db().from("offerings").select("name").eq("id", batch.offering_id).maybeSingle();
  const outcome = await sendInfoRequest(state, batch, fund?.name ?? "your fund", { userId: actor.userId, role }, false);
  return { outcome };
}

/** The investor's own checklist for manager-approved distributions that are not paid yet. */
export async function myDistributionInfoRequests(userId: string) {
  const { data: lines } = await db().from("distribution_lines").select("*").eq("investor_user_id", userId);
  const mine = (lines ?? []) as any[];
  const batchIds = [...new Set(mine.map((l) => String(l.batch_id)))];
  if (!batchIds.length) return { requests: [] };
  const { data: batches } = await db().from("distribution_batches").select("*").in("id", batchIds).not("manager_approved_by", "is", null).in("status", ["manager_approval", "approved", "executing"]);
  const list = (batches ?? []) as any[];
  if (!list.length) return { requests: [] };
  const { data: funds } = await db().from("offerings").select("id, name").in("id", [...new Set(list.map((b) => String(b.offering_id)))]);
  const fundName = new Map(((funds ?? []) as any[]).map((f) => [String(f.id), String(f.name ?? "Your fund")]));
  const { data: paid } = await db().from("distribution_payments").select("distribution_line_id").in("distribution_line_id", mine.map((l) => String(l.id))).in("status", ["submitted", "confirmed"]);
  const paidLines = new Set(((paid ?? []) as any[]).map((p) => String(p.distribution_line_id)));
  const requests: Array<{
    lineId: string; fundName: string; title: string | null; distributionType: string; grossCents: number; withholdingCents: number; netCents: number;
    kind: string; shares: number | null; shareIssuer: string | null; items: Array<{ key: string; label: string }>;
  }> = [];
  for (const batch of list) {
    const states = await infoStateForBatch(batch, mine.filter((l) => String(l.batch_id) === String(batch.id) && !paidLines.has(String(l.id))));
    for (const s of states) {
      if (!s.items.length) continue;
      requests.push({
        lineId: String(s.line.id),
        fundName: fundName.get(String(batch.offering_id)) ?? "Your fund",
        title: (batch.title as string | null) ?? null,
        distributionType: DISTRIBUTION_TYPE_LABELS[String(s.line.distribution_type) as DistributionType] ?? "Distribution",
        grossCents: Number(s.line.gross_cents ?? 0),
        withholdingCents: Number(s.line.withholding_cents ?? 0),
        netCents: Number(s.line.net_cents ?? 0),
        kind: String(batch.distribution_kind ?? "cash"),
        shares: s.line.shares_allocated == null ? null : Number(s.line.shares_allocated),
        shareIssuer: (batch.share_issuer as string | null) ?? null,
        items: s.items.map((i) => ({ key: i.key, label: i.label })),
      });
    }
  }
  return { requests };
}
