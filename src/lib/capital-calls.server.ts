/**
 * Fund Administration Phase C - server-only capital call, funding instruction
 * and cash-receipt engine.
 *
 * This layer owns NO money truth of its own. It reads and writes through the
 * authoritative systems already built:
 *
 *   commitment_events / investor_positions  commitment, called, contributed
 *   bank_transactions                       cash actually seen at the bank
 *   bank_reconciliations                    classification, review, approval
 *   journal_entries / journal_lines         posted general ledger
 *   capital_accounts                        investor capital
 *   fund_banking_setups                     the fund's real bank relationship
 *
 * The rule the whole phase turns on: an investment is FUNDED only when posted
 * accounting says so. Not when a screen says so, not when an investor says
 * they sent a wire, and not when a fund manager clicks a button.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { onboardingActor, type OnboardingActor } from "@/lib/investor-onboarding.server";
import { commitmentAsOf, type CommitmentEvent } from "@/lib/allocation-model";
import {
  advanceReconciliationJournal,
  prepareReconciliationJournal,
} from "@/lib/reconciliation.server";
import { ledgerBookForOffering, seedChartOfAccounts } from "@/lib/accounting.server";
import {
  callLineStatus,
  callLineSummary,
  canActOnCapitalCall,
  capitalCallTransitionError,
  closingBucket,
  computeCallLines,
  computeCallFees,
  type CallFeeInput,
  deriveLifecycleStage,
  expectedFundingStatus,
  instructionChangeInvalidatesRelease,
  instructionFingerprint,
  instructionTransitionError,
  isAuthoritativelyFunded,
  managerBucket,
  managerSafeFunding,
  isRemovableCallStatus,
  proposeFundingMatch,
  selfReportEffect,
  capitalCallSegregationError,
  fundingAcceptanceError,
  splitReceipt,
  INVESTOR_CREDIT_ACCOUNT_CODE,
  type CallActorRole,
  type CallBasis,
  type CallType,
  type CapitalCallStatus,
  type CommitmentSnapshotLine,
  type FundingCandidate,
  type InstructionStatus,
} from "@/lib/capital-calls-model";

const db = () => supabaseAdmin as any;
const nowIso = () => new Date().toISOString();
const today = () => nowIso().slice(0, 10);

function forbid(message: string): never {
  throw new Error(`Forbidden: ${message}`);
}
function fail(message: string): never {
  throw new Error(message);
}

// ------------------------------------------------------------- authority

async function actorFor(userId: string): Promise<OnboardingActor> {
  return onboardingActor(userId);
}

async function assertStaff(userId: string) {
  const actor = await actorFor(userId);
  if (!actor.isStaff) forbid("Harmonious fund operations authority is required.");
  return actor;
}

/** Role in relation to one exact fund, re-resolved from authoritative records. */
async function roleForOffering(userId: string, offeringId: string): Promise<{
  actor: OnboardingActor;
  role: CallActorRole;
}> {
  const actor = await actorFor(userId);
  if (actor.isStaff) return { actor, role: "harmonious" };
  if (actor.managedOfferingIds.includes(offeringId)) return { actor, role: "manager" };
  return { actor, role: "unknown" };
}

async function recordEvent(entry: {
  offeringId?: string | null;
  capitalCallId?: string | null;
  capitalCallLineId?: string | null;
  expectedFundingId?: string | null;
  fundingMatchId?: string | null;
  fundingInstructionVersionId?: string | null;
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
  await db().from("capital_call_events").insert({
    offering_id: entry.offeringId ?? null,
    capital_call_id: entry.capitalCallId ?? null,
    capital_call_line_id: entry.capitalCallLineId ?? null,
    expected_funding_id: entry.expectedFundingId ?? null,
    funding_match_id: entry.fundingMatchId ?? null,
    funding_instruction_version_id: entry.fundingInstructionVersionId ?? null,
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

// ---------------------------------------------------- authoritative reads

/** Commitment truth: rebuilt from commitment_events, never stored twice. */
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

/**
 * Cash that actually reached the general ledger for one investor position.
 * Read from POSTED journal lines only - this is what "funded" means.
 */
async function postedContributionsFor(offeringId: string) {
  const { data: book } = await db()
    .from("ledger_books")
    .select("id")
    .eq("offering_id", offeringId)
    .eq("domain", "fund_accounting")
    .maybeSingle();
  const totals = new Map<string, number>();
  if (!book?.id) return totals;

  const { data: accounts } = await db()
    .from("chart_of_accounts")
    .select("id, code")
    .eq("book_id", book.id)
    .in("code", ["3000", "3100"]);
  const accountIds = ((accounts ?? []) as any[]).map((a) => a.id);
  if (accountIds.length === 0) return totals;

  const { data: lines } = await db()
    .from("journal_lines")
    .select("credit_cents, debit_cents, investor_user_id, investment_profile_id, entry_id, journal_entries!inner(status)")
    .in("account_id", accountIds)
    .eq("journal_entries.status", "posted");

  for (const line of (lines ?? []) as any[]) {
    const key = `${line.investor_user_id ?? ""}:${line.investment_profile_id ?? ""}`;
    const net = Number(line.credit_cents ?? 0) - Number(line.debit_cents ?? 0);
    totals.set(key, (totals.get(key) ?? 0) + net);
  }
  return totals;
}

function postedKey(investorUserId: string | null, profileId: string | null) {
  return `${investorUserId ?? ""}:${profileId ?? ""}`;
}

/**
 * The commitment snapshot for a fund at this instant: every admitted position
 * plus every accepted investor not yet given a position.
 */
export async function commitmentSnapshot(offeringId: string): Promise<CommitmentSnapshotLine[]> {
  const [{ data: positions }, { data: onboardings }] = await Promise.all([
    db().from("investor_positions").select("*").eq("offering_id", offeringId).eq("status", "active"),
    db()
      .from("investor_onboardings")
      .select("*")
      .eq("offering_id", offeringId)
      .in("stage", ["accepted", "closed", "approved_to_fund", "awaiting_funds", "funded"]),
  ]);
  const positionRows = (positions ?? []) as any[];
  const states = await commitmentStateFor(positionRows.map((p) => String(p.id)));
  const posted = await postedContributionsFor(offeringId);

  const lines: CommitmentSnapshotLine[] = positionRows.map((p) => {
    const state = states.get(String(p.id));
    const contributed =
      posted.get(postedKey(p.investor_user_id, p.investment_profile_id)) ??
      state?.contributedCents ??
      0;
    const commitment = state?.currentCommitmentCents ?? 0;
    return {
      positionId: String(p.id),
      onboardingId: null,
      investorUserId: p.investor_user_id ? String(p.investor_user_id) : null,
      investmentProfileId: p.investment_profile_id ? String(p.investment_profile_id) : null,
      displayName: String(p.display_name ?? "Investor"),
      commitmentCents: commitment,
      contributedCents: contributed,
      unfundedCommitmentCents: Math.max(0, commitment - contributed),
    };
  });

  const covered = new Set(lines.map((l) => `${l.investorUserId}:${l.investmentProfileId}`));
  for (const row of (onboardings ?? []) as any[]) {
    const key = `${row.investor_user_id}:${row.investment_profile_id}`;
    if (covered.has(key)) continue;
    const commitment = Number(row.accepted_amount_cents ?? row.commitment_amount_cents ?? row.requested_amount_cents ?? 0);
    if (commitment <= 0) continue;
    const contributed = posted.get(postedKey(row.investor_user_id, row.investment_profile_id)) ?? 0;
    lines.push({
      positionId: row.position_id ? String(row.position_id) : null,
      onboardingId: String(row.id),
      investorUserId: row.investor_user_id ? String(row.investor_user_id) : null,
      investmentProfileId: row.investment_profile_id ? String(row.investment_profile_id) : null,
      displayName: "Investor",
      commitmentCents: commitment,
      contributedCents: contributed,
      unfundedCommitmentCents: Math.max(0, commitment - contributed),
    });
  }
  return lines;
}

// ----------------------------------------------------------- capital calls

export async function prepareCapitalCall(
  userId: string,
  input: {
    offeringId: string;
    callType: CallType;
    basis: CallBasis;
    percentageBps?: number | null;
    percentageMicro?: number | null;
    fixedAmountCents?: number | null;
    totalAmountCents?: number | null;
    allocationBasis?: "commitment_pro_rata" | "remaining_commitment_pro_rata" | null;
    confirmedAggregateCents?: number | null;
    noticeDate?: string | null;
    dueDate?: string | null;
    purpose?: string | null;
    title?: string | null;
    includeOnly?: string[] | null;
    exactAmounts?: Record<string, number> | null;
    excluded?: string[] | null;
    fees?: CallFeeInput[] | null;
    /** Edit: the not-yet-approved call this new draft replaces (kept as history, never deleted). */
    replacesCallId?: string | null;
  },
) {
  const { actor, role } = await roleForOffering(userId, input.offeringId);
  const gate = canActOnCapitalCall(role, "prepare");
  if (!gate.allowed) forbid(gate.reason ?? "you cannot prepare capital calls for this fund.");
  const replaced = input.replacesCallId ? await callRow(input.replacesCallId) : null;
  if (replaced) {
    if (replaced.offering_id !== input.offeringId) fail("That capital call belongs to a different fund.");
    if (!isRemovableCallStatus(String(replaced.status))) fail("Only calls that haven't been approved or sent can be edited.");
    const cancelGate = canActOnCapitalCall(role, "cancel");
    if (!cancelGate.allowed) forbid(cancelGate.reason ?? "you cannot edit this capital call.");
  }

  const snapshot = await commitmentSnapshot(input.offeringId);
  const computed = computeCallLines({
    basis: input.basis,
    callType: input.callType,
    percentageBps: input.percentageBps ?? null,
    percentageMicro: input.percentageMicro ?? null,
    fixedAmountCents: input.fixedAmountCents ?? null,
    totalAmountCents: input.totalAmountCents ?? null,
    allocationBasis: input.allocationBasis ?? null,
    confirmedAggregateCents: input.confirmedAggregateCents ?? null,
    snapshot,
    includeOnly: input.includeOnly ?? null,
    exactAmounts: input.exactAmounts ?? null,
    excluded: input.excluded ?? null,
  });
  if (computed.problems.length > 0) fail(computed.problems[0]!);
  const feeCalc = computeCallFees(
    computed.lines.map((l) => ({ key: l.positionId ?? l.onboardingId ?? "", calledCents: l.calledCents, commitmentCents: l.commitmentCents })),
    input.fees ?? [],
  );
  if (feeCalc.problems.length > 0) fail(feeCalc.problems[0]!);
  // Run 3: any confirmed aggregate supplied must equal what the call will actually request.
  const computedTotal = computed.lines.reduce((t: number, l: any) => t + Number(l.calledCents ?? l.called_cents ?? 0), 0);
  if (input.confirmedAggregateCents != null && Math.round(input.confirmedAggregateCents) !== computedTotal) {
    fail(`The confirmed total (${(input.confirmedAggregateCents / 100).toFixed(2)}) does not match the call total (${(computedTotal / 100).toFixed(2)}).`);
  }

  const { data: latest } = await db()
    .from("capital_calls")
    .select("call_number")
    .eq("offering_id", input.offeringId)
    .order("call_number", { ascending: false })
    .limit(1)
    .maybeSingle();
  const callNumber = replaced ? Number(replaced.call_number) : Number(latest?.call_number ?? 0) + 1;
  let version = 1;
  if (replaced) {
    const { data: top } = await db().from("capital_calls").select("version")
      .eq("offering_id", input.offeringId).eq("call_number", callNumber)
      .order("version", { ascending: false }).limit(1).maybeSingle();
    version = Number(top?.version ?? replaced.version ?? 1) + 1;
  }

  const { data: call, error } = await db()
    .from("capital_calls")
    .insert({
      offering_id: input.offeringId,
      call_number: callNumber,
      version,
      title: input.title ?? `Capital call ${callNumber}`,
      purpose: input.purpose ?? null,
      call_type: input.callType,
      basis: input.basis,
      percentage_bps: input.percentageMicro != null ? Math.round(input.percentageMicro / 10000) : (input.percentageBps ?? null),
      percentage_micro: input.percentageMicro ?? null,
      fixed_amount_cents: input.fixedAmountCents ?? null,
      notice_date: input.noticeDate ?? today(),
      due_date: input.dueDate ?? null,
      status: "draft",
      commitment_snapshot: { takenAt: nowIso(), lines: snapshot },
      total_called_cents: computed.totalCalledCents,
      fees: input.fees ?? [],
      total_fees_cents: feeCalc.totalFeesCents,
      allocation_basis: computed.allocationBasis,
      requested_total_cents: computed.requestedTotalCents,
      allocation_variance_cents: computed.varianceCents,
      aggregate_confirmed_by: input.basis === "fixed_amount_per_investor" ? actor.userId : null,
      aggregate_confirmed_at: input.basis === "fixed_amount_per_investor" ? nowIso() : null,
      prepared_by: actor.userId,
    })
    .select("*")
    .single();
  if (error) fail(error.message);

  const lineRows = computed.lines.map((line) => ({
    capital_call_id: call.id,
    offering_id: input.offeringId,
    position_id: line.positionId,
    onboarding_id: line.onboardingId,
    investment_profile_id: line.investmentProfileId,
    investor_user_id: line.investorUserId,
    display_name: line.displayName,
    commitment_cents: line.commitmentCents,
    previously_contributed_cents: line.contributedCents,
    called_cents: line.calledCents,
    received_cents: 0,
    fee_cents: feeCalc.feeCentsByLine[line.positionId ?? line.onboardingId ?? ""] ?? 0,
    fee_detail: feeCalc.perLine[line.positionId ?? line.onboardingId ?? ""] ?? [],
    total_due_cents: line.calledCents + (feeCalc.feeCentsByLine[line.positionId ?? line.onboardingId ?? ""] ?? 0),
    participating: true,
    status: "outstanding",
    due_date: input.dueDate ?? null,
  }));
  for (const line of computed.nonParticipants) {
    lineRows.push({
      capital_call_id: call.id,
      offering_id: input.offeringId,
      position_id: line.positionId,
      onboarding_id: line.onboardingId,
      investment_profile_id: line.investmentProfileId,
      investor_user_id: line.investorUserId,
      display_name: line.displayName,
      commitment_cents: line.commitmentCents,
      previously_contributed_cents: line.contributedCents,
      called_cents: 0,
      received_cents: 0,
      fee_cents: 0,
      fee_detail: [],
      total_due_cents: 0,
      participating: false,
      status: "waived",
      due_date: input.dueDate ?? null,
    } as any);
  }
  // Bulk inserts must retain database defaults rather than substituting null
  // for omitted fields. Status and received amounts are explicit on every row.
  const { error: lineError } = await db().from("capital_call_lines").insert(lineRows, { defaultToNull: false });
  if (lineError) fail(lineError.message);

  await recordEvent({
    offeringId: input.offeringId,
    capitalCallId: call.id,
    event: "capital_call_prepared",
    toStatus: "draft",
    detail: { totalCalledCents: computed.totalCalledCents, totalFeesCents: feeCalc.totalFeesCents, notTakingPart: computed.nonParticipants.length, investors: lineRows.length, basis: input.basis, allocationBasis: computed.allocationBasis, requestedTotalCents: computed.requestedTotalCents, varianceCents: computed.varianceCents },
    actorUserId: actor.userId,
    actorRole: role,
  });
  if (replaced) {
    const reason = "Replaced by an edited version";
    const { data: moved } = await db().from("capital_calls")
      .update({ status: "cancelled", cancel_reason: reason })
      .eq("id", replaced.id).eq("status", replaced.status).select("id").maybeSingle();
    if (!moved) {
      await db().from("capital_calls").update({ status: "cancelled", cancel_reason: "Edit abandoned: original changed" }).eq("id", call.id);
      fail("This capital call changed while you were editing. Refresh and try again.");
    }
    await recordEvent({
      offeringId: input.offeringId, capitalCallId: replaced.id, event: "capital_call_cancel",
      fromStatus: replaced.status, toStatus: "cancelled", reason,
      detail: { replacedBy: call.id }, actorUserId: actor.userId, actorRole: role,
    });
  }
  return { callId: call.id as string, totalCalledCents: computed.totalCalledCents, lines: lineRows.length };
}

async function callRow(callId: string) {
  const { data } = await db().from("capital_calls").select("*").eq("id", callId).maybeSingle();
  if (!data) fail("That capital call was not found.");
  return data;
}

async function moveCall(
  userId: string,
  callId: string,
  to: CapitalCallStatus,
  action: "request" | "review" | "publish" | "cancel",
  extra: Record<string, unknown> = {},
  reason?: string,
) {
  const call = await callRow(callId);
  const { actor, role: baseRole } = await roleForOffering(userId, call.offering_id);
  const role = (action === "review" || action === "publish") && actor.managedOfferingIds.includes(call.offering_id) ? "manager" : baseRole;
  const gate = canActOnCapitalCall(role, action);
  if (!gate.allowed) forbid(gate.reason ?? "you cannot act on this capital call.");
  const problem = capitalCallTransitionError(String(call.status), to);
  if (problem) fail(problem);

  const update = db()
    .from("capital_calls")
    .update({ status: to, ...extra })
    .eq("id", callId);
  const { error, data: changed } = action === "request"
    ? await update.eq("status", call.status).select("id").maybeSingle()
    : await update;
  if (error) fail(error.message);
  if (action === "request" && !changed) fail("This capital call changed. Refresh before sending it for review.");

  await recordEvent({
    offeringId: call.offering_id,
    capitalCallId: callId,
    event: `capital_call_${action}`,
    fromStatus: call.status,
    toStatus: to,
    reason: reason ?? null,
    actorUserId: actor.userId,
    actorRole: role,
  });
  return call;
}

/** Pilot M1: a call can only advance when its lines add up to its totals. */
async function assertCallTotals(callId: string) {
  const call = await callRow(callId);
  const { data: lines } = await db().from("capital_call_lines").select("called_cents").eq("capital_call_id", callId);
  const sum = ((lines ?? []) as any[]).reduce((t, l) => t + Number(l.called_cents ?? 0), 0);
  if (sum !== Number(call.total_called_cents ?? 0)) {
    fail(`Investor allocations ($${(sum / 100).toFixed(2)}) do not equal the call total ($${(Number(call.total_called_cents) / 100).toFixed(2)}).`);
  }
  if (call.basis === "fund_total" && Number(call.requested_total_cents ?? -1) !== sum) {
    fail("Investor allocations do not equal the requested fund total. The variance must be $0.");
  }
  const { data: feeLines } = await db().from("capital_call_lines").select("fee_cents, called_cents, total_due_cents").eq("capital_call_id", callId);
  const feeSum = ((feeLines ?? []) as any[]).reduce((t, l) => t + Number(l.fee_cents ?? 0), 0);
  if (feeSum !== Number(call.total_fees_cents ?? 0)) fail("Investor fees do not add up to the call's fee total.");
  if (((feeLines ?? []) as any[]).some((l) => l.total_due_cents != null && Number(l.total_due_cents) !== Number(l.called_cents) + Number(l.fee_cents ?? 0))) {
    fail("An investor's final amount does not equal their capital plus fees.");
  }
  if (call.basis === "fund_total" && !call.allocation_basis) fail("This call has no allocation basis.");
  if (call.basis === "fixed_amount_per_investor" && !call.aggregate_confirmed_by) fail("The per-investor aggregate was never confirmed.");
}

export async function requestCapitalCall(userId: string, callId: string) {
  await assertCallTotals(callId);
  const call = await callRow(callId);
  if (call.status === "requested") {
    // Retry delivery without rewriting the review request or duplicating its event.
    const { role } = await roleForOffering(userId, call.offering_id);
    const gate = canActOnCapitalCall(role, "request");
    if (!gate.allowed) forbid(gate.reason ?? "you cannot request this review.");
  } else {
    await moveCall(userId, callId, "requested", "request", {
      requested_by: userId,
      requested_at: nowIso(),
    });
  }
  const { notifyFundReview } = await import("./fund-review-notify.server");
  const notification = await notifyFundReview("capital_call", callId);
  return { requested: true, notification };
}

/** Harmonious or the exact-fund manager reviews and publishes; an authorized preparer may self-approve. */
async function assertCallFundManager(userId: string, offeringId: string) {
  const actor = await actorFor(userId);
  if (actor.isStaff) {
    const gate = canActOnCapitalCall("harmonious", "review");
    if (!gate.allowed) forbid(gate.reason ?? "Not permitted.");
    return actor;
  }
  if (!actor.managedOfferingIds.includes(offeringId)) forbid("Only Harmonious or this fund's manager can approve and publish its capital calls.");
  return actor;
}

export async function reviewCapitalCall(userId: string, callId: string) {
  const toReview = await callRow(callId);
  const reviewer = await assertCallFundManager(userId, toReview.offering_id);
  const segregation = capitalCallSegregationError(toReview.prepared_by, reviewer.userId, "review");
  if (segregation) fail(segregation);
  await moveCall(userId, callId, "in_review", "review", {
    reviewed_by: userId,
    reviewed_at: nowIso(),
  });
  return { inReview: true };
}

/**
 * Publication is the material act: one authorized Harmonious or exact-fund
 * manager approval, and it writes the call into the authoritative commitment ledger.
 */
export async function publishCapitalCall(userId: string, callId: string, sb?: any) {
  await assertCallTotals(callId);
  const call = await callRow(callId);
  const actor = await assertCallFundManager(userId, call.offering_id);
  const publishSegregation = capitalCallSegregationError(call.prepared_by, actor.userId, "publish");
  if (publishSegregation) fail(publishSegregation);
  if (!call.due_date) fail("A published capital call needs a due date.");

  let released = await currentReleasedInstruction(call.offering_id);
  // One approval: Harmonious approving the call also verifies and releases the fund's saved, unverified bank details.
  if (!released && sb && (actor as any).isStaff) {
    const p3 = await import("@/lib/fund-setup-phase3.server");
    const current = (await p3.bankVersions(sb, call.offering_id)).sort((a, b) => b.version - a.version)[0];
    if (current && current.status === "pending_verification" && current.ownershipReview !== "review_required") {
      await p3.reviewBankVersion(sb, userId, { offeringId: call.offering_id, version: current.version, decision: "verify", method: `Confirmed while approving capital call ${call.call_number}` });
      released = await currentReleasedInstruction(call.offering_id);
    }
  }
  if (!released) fail("Verify this fund's bank details in Money → Accounts & wires (Verify and release to investors) before the call can be published.");

  await moveCall(userId, callId, "published", "publish", {
    published_by: actor.userId,
    published_at: nowIso(),
  });

  const { data: lines } = await db().from("capital_call_lines").select("*").eq("capital_call_id", callId);
  for (const line of (lines ?? []) as any[]) {
    if (line.participating === false || Number(line.called_cents) + Number(line.fee_cents ?? 0) <= 0) continue;
    // Authoritative called amount lives in the commitment ledger.
    if (line.position_id) {
      await db().from("commitment_events").insert({
        position_id: line.position_id,
        offering_id: call.offering_id,
        event_type: "capital_call",
        amount_cents: line.called_cents,
        effective_date: call.due_date ?? today(),
        source: "capital_call",
        source_ref: String(callId),
        dedupe_key: `capital_call:${callId}:${line.id}`,
        recorded_by: actor.userId,
      });
    }
    const reference = `${String(call.offering_id).slice(0, 4)}-C${call.call_number}-${String(line.id)
      .slice(0, 6)
      .toUpperCase()}`;
    await db().from("expected_fundings").insert({
      offering_id: call.offering_id,
      capital_call_line_id: line.id,
      onboarding_id: line.onboarding_id,
      position_id: line.position_id,
      investment_profile_id: line.investment_profile_id,
      investor_user_id: line.investor_user_id,
      expected_amount_cents: Number(line.total_due_cents ?? Number(line.called_cents) + Number(line.fee_cents ?? 0)),
      reference_code: reference,
      funding_instruction_version_id: released.id,
      expected_by: call.due_date,
      created_by: actor.userId,
    });
  }
  await recordEvent({
    offeringId: call.offering_id,
    capitalCallId: callId,
    event: "capital_call_published",
    toStatus: "published",
    detail: { lines: (lines ?? []).length, instructionVersionId: released.id },
    actorUserId: actor.userId,
    actorRole: "manager",
  });
  // Email each included investor, copying the fund's managers. A failed email never undoes the publish.
  const notified = await notifyInvestorsOfCall(call, (lines ?? []) as any[]).catch((e) => {
    console.error("capital call notice emails failed", e instanceof Error ? e.message : e);
    return { sent: 0, failed: -1 };
  });
  await recordEvent({
    offeringId: call.offering_id,
    capitalCallId: callId,
    event: "capital_call_notified",
    toStatus: "published",
    detail: notified,
    actorUserId: actor.userId,
    actorRole: "manager",
  }).catch(() => undefined);
  return { published: true, notified };
}

/** Staff or the fund's manager: change an open call's dates, title or purpose in place. Amounts stay locked. */
export async function editPublishedCallDetails(userId: string, input: { callId: string; dueDate: string; noticeDate?: string | null | undefined; title?: string | null | undefined; purpose?: string | null | undefined }) {
  const call = await callRow(input.callId);
  const actor = await assertCallFundManager(userId, call.offering_id);
  if (String(call.status) !== "published") fail("Only calls that are open to investors are edited here. Use Edit on drafts.");
  const { data, error } = await db().rpc("edit_published_capital_call_details", {
    _call: input.callId,
    _due_date: input.dueDate,
    _notice_date: input.noticeDate || null,
    _title: input.title ?? call.title,
    _purpose: input.purpose ?? call.purpose,
    _actor: actor.userId,
    _actor_role: actor.isStaff ? "harmonious" : "manager",
    _reason: "Details edited on an open call",
  });
  if (error) fail(error.message);
  return data as { edited: boolean };
}

/** Staff or the fund's manager: email the notice for a call that is already open to investors. */
export async function sendCapitalCallNotices(userId: string, callId: string) {
  const call = await callRow(callId);
  const actor = await assertCallFundManager(userId, call.offering_id);
  if (!["published", "closed"].includes(String(call.status))) fail("Open the call to investors before emailing the notice.");
  const { data: lines } = await db().from("capital_call_lines").select("*").eq("capital_call_id", callId);
  const notified = await notifyInvestorsOfCall(call, (lines ?? []) as any[]);
  await recordEvent({ offeringId: call.offering_id, capitalCallId: callId, event: "capital_call_notified", toStatus: String(call.status), detail: { ...notified, manual: true }, actorUserId: actor.userId, actorRole: actor.isStaff ? "harmonious" : "manager" }).catch(() => undefined);
  return notified;
}

async function notifyInvestorsOfCall(call: any, lines: any[]) {
  const { noticeLines, noticeCc, noticeRecipientEmail, lineDueCents } = await import("@/lib/capital-call-notice-recipients");
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const { data: fund } = await db().from("offerings").select("name").eq("id", call.offering_id).maybeSingle();
  const { data: managers, error: managerError } = await db().from("fund_managers").select("user_id").eq("offering_id", call.offering_id);
  if (managerError) fail("Could not load this fund's manager recipients.");
  const emailOf = async (uid: string) => {
    const { data, error } = await db().auth.admin.getUserById(uid);
    if (error) fail("Could not load the recorded login email.");
    return (data?.user?.email as string | undefined) ?? null;
  };
  const managerEmails = noticeCc(await Promise.all([...new Set<string>((managers ?? []).map((m: any) => String(m.user_id)))].map(emailOf)), "");
  const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  const dueDate = call.due_date ? new Date(`${String(call.due_date).slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }) : undefined;
  let sent = 0, failed = 0, skipped = 0, suppressed = 0;
  for (const line of noticeLines(lines)) {
    try {
      if (line.capital_call_id !== call.id || line.offering_id !== call.offering_id) fail("The notice does not belong to this fund's call.");
      let recordedEmail: string | null = null;
      let loginId: string | null = line.investor_user_id ?? null;
      if (line.onboarding_id) {
        const { data: investment, error } = await db().from("investor_onboardings")
          .select("id, offering_id, person_id, investor_user_id, investment_profile_id")
          .eq("id", line.onboarding_id).eq("offering_id", call.offering_id).maybeSingle();
        if (error || !investment) fail("The notice's exact investment could not be found.");
        if (line.investment_profile_id && investment.investment_profile_id !== line.investment_profile_id) fail("The notice's investing party does not match the investment.");
        loginId = investment.investor_user_id ?? null;
        if (investment.person_id) {
          const { data: person, error: personError } = await db().from("persons").select("email").eq("id", investment.person_id).maybeSingle();
          if (personError) fail("Could not load the recorded investor email.");
          recordedEmail = person?.email ?? null;
        }
      }
      const email = noticeRecipientEmail(recordedEmail, !recordedEmail?.trim() && loginId ? await emailOf(loginId) : null);
      if (!email) { skipped++; continue; }
      // Only this already-authorized call's exact line is rendered. No login or public PDF access is created.
      const detail = await capitalCallDetailForNotice(line, call, "harmonious");
      const { capitalCallLetterSpec } = await import("@/components/capital-call-letter-document");
      const spec = capitalCallLetterSpec(detail);
      if (!spec) fail("The notice PDF is not ready: bank details are not released or nothing is owed.");
      const { renderPdf } = await import("@/lib/pdf-render");
      const result = await sendTemplateEmail("capital-call-notice", email, {
        attachments: [{ filename: spec.fileName, content: await renderPdf(spec) }],
        cc: noticeCc(managerEmails, email),
        idempotencyKey: `capital-call-notice:${call.id}:${line.id}`,
        templateData: {
          fundName: fund?.name ?? "Your fund",
          amountDue: usd(lineDueCents(line)),
          dueDate,
          portalUrl: line.onboarding_id ? `https://app.harmonious.co/investment/${line.onboarding_id}` : "https://app.harmonious.co",
        },
      });
      if (result.sent) sent++;
      else suppressed++;
    } catch (e) {
      failed++;
      console.error("capital call notice email failed", e instanceof Error ? e.message : e);
    }
  }
  // Every exact-fund manager gets a call-level notice even if all investor sends were skipped or failed.
  let managersSent = 0, managersFailed = 0, managersSuppressed = 0;
  for (const email of managerEmails) {
    try {
      const result = await sendTemplateEmail("capital-call-notice", email, {
        idempotencyKey: `capital-call-manager-notice:${call.id}:${email}`,
        templateData: {
          fundName: fund?.name ?? "Your fund", dueDate, managerNotice: true,
          sentCount: sent, attentionCount: failed + skipped + suppressed,
          portalUrl: `https://app.harmonious.co/manager/fund/${call.offering_id}/transactions#capital-calls`,
        },
      });
      if (result.sent) managersSent++;
      else managersSuppressed++;
    } catch (e) {
      managersFailed++;
      console.error("capital call manager notice failed", e instanceof Error ? e.message : e);
    }
  }
  return { sent, failed, skipped, suppressed, managersSent, managersFailed, managersSuppressed };
}

/** Corrections never edit a published call; they supersede it. */
export async function superseteCapitalCall(userId: string, callId: string, reason: string) {
  const actor = await assertStaff(userId);
  if (reason.trim().length < 4) fail("Say why this capital call is being corrected.");
  const call = await callRow(callId);
  if (String(call.status) !== "published") fail("Only a published capital call can be superseded.");

  const snapshot = await commitmentSnapshot(call.offering_id);
  const { data: next, error } = await db()
    .from("capital_calls")
    .insert({
      offering_id: call.offering_id,
      call_number: call.call_number,
      version: Number(call.version) + 1,
      supersedes_id: call.id,
      title: call.title,
      purpose: call.purpose,
      call_type: call.call_type,
      basis: call.basis,
      percentage_bps: call.percentage_bps,
      percentage_micro: call.percentage_micro ?? null,
      fixed_amount_cents: call.fixed_amount_cents,
      allocation_basis: call.allocation_basis ?? null,
      requested_total_cents: call.requested_total_cents ?? null,
      notice_date: call.notice_date,
      due_date: call.due_date,
      status: "draft",
      commitment_snapshot: { takenAt: nowIso(), lines: snapshot, correctionOf: call.id, reason },
      prepared_by: actor.userId,
    })
    .select("*")
    .single();
  if (error) fail(error.message);

  await db()
    .from("capital_calls")
    .update({ status: "superseded", superseded_at: nowIso() })
    .eq("id", call.id);
  await recordEvent({
    offeringId: call.offering_id,
    capitalCallId: call.id,
    event: "capital_call_superseded",
    fromStatus: "published",
    toStatus: "superseded",
    reason,
    detail: { replacementId: next.id },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { replacementCallId: next.id as string };
}

export async function cancelCapitalCall(userId: string, callId: string, reason: string) {
  if (reason.trim().length < 4) fail("Say why this capital call is being cancelled.");
  const current = await callRow(callId);
  if (!isRemovableCallStatus(String(current.status))) fail("Only calls that haven't been approved or sent can be removed.");
  await moveCall(userId, callId, "cancelled", "cancel", { cancel_reason: reason }, reason);
  return { cancelled: true };
}

// ---------------------------------------------------- funding instructions

/**
 * The fund's released wire instructions come from one place: the verified,
 * released bank version (same rule investors' onboarding wires use). A
 * capital call pins an exact copy in funding_instruction_versions so published
 * calls keep the instructions they were sent with.
 */
async function currentReleasedInstruction(offeringId: string) {
  const { data: canonical, error } = await (db() as any)
    .rpc("released_bank_instruction_details", { p_offering_id: offeringId })
    .maybeSingle();
  if (error || !canonical) return null;
  const details = (canonical.details ?? {}) as Record<string, unknown>;
  const fingerprint = instructionFingerprint(details);
  const { data: pinned } = await db()
    .from("funding_instruction_versions")
    .select("*")
    .eq("offering_id", offeringId)
    .eq("release_status", "released")
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (pinned && (pinned as any).fingerprint === fingerprint) return pinned;
  const { data: latest } = await db()
    .from("funding_instruction_versions")
    .select("version")
    .eq("offering_id", offeringId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (pinned) {
    await db().from("funding_instruction_versions")
      .update({ release_status: "superseded", superseded_at: nowIso() })
      .eq("id", (pinned as any).id);
  }
  const { data: created, error: insErr } = await db()
    .from("funding_instruction_versions")
    .insert({
      offering_id: offeringId,
      version: Number(latest?.version ?? 0) + 1,
      bank_name: (details["bank_name"] as string | undefined) ?? null,
      details: details as any,
      fingerprint,
      effective_date: today(),
      release_status: "released",
      supersedes_id: (pinned as any)?.id ?? null,
      change_reason: `Copy of released bank details version ${canonical.version}`,
      approved_at: canonical.verified_at ?? nowIso(),
    })
    .select("*")
    .single();
  if (insErr) fail(insErr.message);
  return created;
}

/**
 * Drafting new wire details is a material financial event: the new version
 * starts unreleased and any existing release is invalidated on approval of the
 * replacement, never silently carried over.
 */
export async function draftFundingInstructions(
  userId: string,
  input: {
    offeringId: string;
    details: Record<string, unknown>;
    bankName?: string | null;
    effectiveDate?: string | null;
    changeReason?: string | null;
  },
) {
  await assertStaff(userId);
  void input;
  fail("Bank details are entered, verified and released in one place: the fund's Money → Accounts & wires.");

}

/** Second pair of eyes: the person who drafted instructions cannot release them. */
export async function releaseFundingInstructions(userId: string, versionId: string) {
  await assertStaff(userId);
  void versionId;
  fail("Bank details are entered, verified and released in one place: the fund's Money → Accounts & wires.");

}

export async function revokeFundingInstructions(userId: string, versionId: string, reason: string) {
  const actor = await assertStaff(userId);
  if (reason.trim().length < 4) fail("Say why these instructions are being withdrawn.");
  const { data: version } = await db()
    .from("funding_instruction_versions")
    .select("*")
    .eq("id", versionId)
    .maybeSingle();
  if (!version) fail("Those funding instructions were not found.");
  const problem = instructionTransitionError(String(version.release_status), "revoked");
  if (problem) fail(problem);
  await db()
    .from("funding_instruction_versions")
    .update({ release_status: "revoked", revoked_by: actor.userId, revoked_at: nowIso() })
    .eq("id", versionId);
  await recordEvent({
    offeringId: version.offering_id,
    fundingInstructionVersionId: versionId,
    event: "funding_instructions_revoked",
    fromStatus: version.release_status,
    toStatus: "revoked",
    reason,
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { revoked: true };
}

export async function listFundingInstructionVersions(userId: string, offeringId: string) {
  await assertStaff(userId);
  const { data } = await db()
    .from("funding_instruction_versions")
    .select("*")
    .eq("offering_id", offeringId)
    .order("version", { ascending: false });
  return ((data ?? []) as any[]).map((v) => ({
    id: v.id,
    version: v.version,
    releaseStatus: v.release_status as InstructionStatus,
    bankName: v.bank_name,
    effectiveDate: v.effective_date,
    approvedBy: v.approved_by,
    approvedAt: v.approved_at,
    supersedesId: v.supersedes_id,
    changeReason: v.change_reason,
    createdAt: v.created_at,
  }));
}

// ---------------------------------------------------------- investor views

async function assertInvestorLine(userId: string, lineId: string) {
  const actor = await actorFor(userId);
  const { data: line } = await db().from("capital_call_lines").select("*").eq("id", lineId).maybeSingle();
  if (!line) fail("That capital call was not found.");
  if (actor.isStaff) return { actor, line, role: "harmonious" as const };
  if (String(line.investor_user_id) === actor.userId) return { actor, line, role: "investor" as const };
  if (actor.managedOfferingIds.includes(line.offering_id)) return { actor, line, role: "manager" as const };
  forbid("this capital call is not yours.");
}

async function postedForLine(line: any) {
  const posted = await postedContributionsFor(line.offering_id);
  const all = posted.get(postedKey(line.investor_user_id, line.investment_profile_id)) ?? 0;
  const { data: siblings } = await db()
    .from("capital_call_lines")
    .select("id, called_cents, created_at")
    .eq("offering_id", line.offering_id)
    .eq("investor_user_id", line.investor_user_id)
    .eq("investment_profile_id", line.investment_profile_id)
    .order("created_at");
  // Posted cash satisfies earlier calls first.
  let remaining = all;
  let mine = 0;
  for (const s of (siblings ?? []) as any[]) {
    const take = Math.min(remaining, Number(s.called_cents));
    if (String(s.id) === String(line.id)) mine = take;
    remaining -= take;
    if (remaining <= 0) break;
  }
  return { postedForThisCall: mine, postedTotal: all };
}

/** Fees sit on top of capital called; the final amount due is capital plus fees, to the cent. */
function feeView(line: any, capitalRemainingCents: number, postedCents: number) {
  const feeCents = Number(line.fee_cents ?? 0);
  const calledCents = Number(line.called_cents ?? 0);
  return {
    feeCents,
    fees: (Array.isArray(line.fee_detail) ? line.fee_detail : []) as { label: string; cents: number }[],
    totalDueCents: Number(line.total_due_cents ?? calledCents + feeCents),
    totalRemainingCents: capitalRemainingCents + (postedCents > 0 ? 0 : feeCents),
  };
}

export async function myCapitalCalls(userId: string) {
  const actor = await actorFor(userId);
  const { data } = await db()
    .from("capital_call_lines")
    .select("*, capital_calls!inner(id, status, call_number, title, due_date, notice_date, offering_id)")
    .eq("investor_user_id", actor.userId)
    .in("capital_calls.status", ["published", "closed"])
    .order("created_at", { ascending: false });

  const rows = ((data ?? []) as any[]).filter((l) => l.participating !== false);
  const out = [] as any[];
  for (const line of rows) {
    const { postedForThisCall } = await postedForLine(line);
    const summary = callLineSummary({
      commitmentCents: Number(line.commitment_cents),
      previouslyContributedCents: Number(line.previously_contributed_cents),
      calledCents: Number(line.called_cents),
      postedCents: postedForThisCall,
    });
    out.push({
      lineId: line.id,
      callId: line.capital_call_id,
      offeringId: line.offering_id,
      callNumber: line.capital_calls?.call_number,
      title: line.capital_calls?.title,
      dueDate: line.due_date ?? line.capital_calls?.due_date,
      noticeDate: line.capital_calls?.notice_date,
      ...summary,
      ...feeView(line, summary.amountDueCents, postedForThisCall),
    });
  }
  return out;
}

/** The investor's capital call page: every figure derived, none self-reported. */
export async function capitalCallForInvestor(userId: string, lineId: string) {
  const { line, role } = await assertInvestorLine(userId, lineId);
  const call = await callRow(line.capital_call_id);
  if (role === "investor" && !["published", "closed"].includes(String(call.status))) {
    fail("This capital call has not been issued yet.");
  }
  return capitalCallDetailForNotice(line, call, role);
}

/** Private shared renderer, used only after exact-line read authorization or exact-call send authorization. */
async function capitalCallDetailForNotice(line: any, call: any, role: "investor" | "manager" | "harmonious") {
  const [{ data: offering }, { data: profile }] = await Promise.all([
    db().from("offerings").select("id, name, slug").eq("id", line.offering_id).maybeSingle(),
    line.investment_profile_id
      ? db().from("investment_profiles").select("id, display_label, profile_type").eq("id", line.investment_profile_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const { postedForThisCall, postedTotal } = await postedForLine(line);
  const summary = callLineSummary({
    commitmentCents: Number(line.commitment_cents),
    previouslyContributedCents: Number(line.previously_contributed_cents),
    calledCents: Number(line.called_cents),
    postedCents: postedForThisCall,
  });

  const { data: expected } = await db()
    .from("expected_fundings")
    .select("*")
    .eq("capital_call_line_id", line.id)
    .maybeSingle();

  const base = {
    lineId: line.id,
    callId: call.id,
    callNumber: call.call_number,
    callVersion: call.version,
    callStatus: call.status,
    title: call.title,
    purpose: call.purpose,
    noticeDate: call.notice_date,
    dueDate: line.due_date ?? call.due_date,
    fund: offering ? { id: offering.id, name: offering.name, slug: offering.slug } : null,
    profile: profile ? { id: profile.id, label: profile.display_label, type: profile.profile_type } : null,
    ...summary,
    lineStatus: summary.status,
    ...feeView(line, summary.amountDueCents, postedForThisCall),
    contributedToDateCents: summary.contributedToDateCents,
    postedContributionsCents: postedTotal,
    notice: call.notice_document_path
      ? { path: call.notice_document_path, name: call.notice_document_name }
      : null,
    investorInitiatedAt: expected?.investor_initiated_at ?? null,
    lifecycleStage: deriveLifecycleStage({
      invited: true,
      onboardingStarted: true,
      submittedForReview: true,
      inHarmoniousReview: false,
      subscriptionAcceptedAt: nowIso(),
      admittedAt: line.position_id ? nowIso() : null,
      calledCents: Number(line.called_cents),
      investorInitiatedAt: expected?.investor_initiated_at ?? null,
      cashDetectedCents: 0,
      inReconciliationReview: false,
      cashConfirmedCents: Number(expected?.received_amount_cents ?? 0),
      postedContributionCents: postedForThisCall,
    }),
  };

  if (role === "manager") return managerSafeFunding({ ...base, actorRole: role });

  const instructions = role === "investor" || role === "harmonious"
    ? await investorFundingInstructions(line.offering_id, expected ?? null, feeView(line, summary.amountDueCents, postedForThisCall).totalRemainingCents)
    : { unlocked: false, reasons: ["Not available."], instructions: null };

  return { ...base, actorRole: role, funding: instructions };
}

/**
 * Funding instructions are shown only when the fund's current instructions are
 * released by Harmonious AND this investor actually owes money.
 */
async function investorFundingInstructions(
  offeringId: string,
  expected: any | null,
  amountDueCents: number,
) {
  const reasons: string[] = [];
  if (amountDueCents <= 0) reasons.push("There is nothing outstanding on this capital call.");
  const released = await currentReleasedInstruction(offeringId);
  if (!released) reasons.push("Harmonious has not verified and released this fund's bank details yet (Money → Accounts & wires).");

  const { data: setup } = await db().from("fund_setups").select("id").eq("offering_id", offeringId).maybeSingle();
  const { data: banking } = setup?.id
    ? await db().from("fund_banking_setups").select("*").eq("setup_id", setup.id).maybeSingle()
    : { data: null };
  const { wireReleaseState } = await import("@/lib/wire-release.server");
  if (!banking || !(await wireReleaseState(offeringId).catch(() => ({ available: false }))).available) {
    reasons.push("The fund's bank account is not open for investor funding yet.");
  }
  if (reasons.length > 0 || !released) return { unlocked: false, reasons, instructions: null };

  return {
    unlocked: true,
    reasons: [] as string[],
    instructions: {
      instructionVersionId: released.id as string,
      version: released.version as number,
      effectiveDate: released.effective_date as string | null,
      bankName: released.bank_name as string | null,
      details: released.details,
      reference: expected?.reference_code ?? null,
      amountDueCents,
      warning:
        "Always confirm funding instructions inside this portal. Harmonious will never send changed bank details by email.",
    },
  };
}

/** Informational only. It can never move money, cash or status. */
export async function investorReportsTransferInitiated(userId: string, lineId: string) {
  const { actor, line, role } = await assertInvestorLine(userId, lineId);
  if (role !== "investor") forbid("only the investor can report their own transfer.");
  const { data: expected } = await db()
    .from("expected_fundings")
    .select("*")
    .eq("capital_call_line_id", line.id)
    .maybeSingle();
  if (!expected) fail("This capital call has no expected funding record yet.");

  await db()
    .from("expected_fundings")
    .update({ investor_initiated_at: nowIso() })
    .eq("id", expected.id);
  await recordEvent({
    offeringId: line.offering_id,
    capitalCallLineId: line.id,
    expectedFundingId: expected.id,
    event: "investor_reported_transfer",
    detail: { ...selfReportEffect() },
    actorUserId: actor.userId,
    actorRole: "investor",
  });
  return { recorded: true, ...selfReportEffect() };
}

/** Receipt built from posted records only. */
export async function fundingReceipt(userId: string, lineId: string) {
  const { line, role } = await assertInvestorLine(userId, lineId);
  if (role === "manager") forbid("fund managers do not receive investor funding receipts.");
  const { postedForThisCall, postedTotal } = await postedForLine(line);
  if (postedForThisCall <= 0) {
    return { available: false, reason: "No contribution has been posted for this capital call yet." };
  }
  const call = await callRow(line.capital_call_id);
  const { data: offering } = await db()
    .from("offerings")
    .select("id, name")
    .eq("id", line.offering_id)
    .maybeSingle();
  const { data: profile } = line.investment_profile_id
    ? await db()
        .from("investment_profiles")
        .select("id, display_label")
        .eq("id", line.investment_profile_id)
        .maybeSingle()
    : { data: null };
  const { data: journal } = await db()
    .from("funding_matches")
    .select("journal_entry_id, posted_at")
    .eq("expected_funding_id", (await expectedForLine(line.id))?.id ?? "00000000-0000-0000-0000-000000000000")
    .eq("status", "posted")
    .order("posted_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const commitment = Number(line.commitment_cents);
  return {
    available: true,
    fund: offering ? { id: offering.id, name: offering.name } : null,
    profile: profile ? { id: profile.id, label: profile.display_label } : null,
    contributionCents: postedForThisCall,
    effectiveDate: journal?.posted_at ?? null,
    capitalCall: { id: call.id, number: call.call_number, title: call.title },
    contributedCapitalCents: Number(line.previously_contributed_cents) + postedForThisCall,
    contributedToDateCents: postedTotal,
    unfundedCommitmentCents: Math.max(0, commitment - postedTotal),
    journalEntryId: journal?.journal_entry_id ?? null,
    // Cash received above this call is held as a credit for the investor, never capital.
    creditBalanceCents: await (async () => {
      const { data: credits } = await db().from("investor_credits").select("balance_cents").eq("capital_call_line_id", line.id).neq("status", "voided");
      return ((credits ?? []) as any[]).reduce((t, c) => t + Number(c.balance_cents), 0);
    })(),
    basis: "Derived from posted general-ledger records.",
  };
}

async function expectedForLine(lineId: string) {
  const { data } = await db()
    .from("expected_fundings")
    .select("*")
    .eq("capital_call_line_id", lineId)
    .maybeSingle();
  return data ?? null;
}

// ------------------------------------------------------------ cash matching

/**
 * Look at the fund's unapplied bank cash and PROPOSE matches. Nothing here
 * changes an investor's position; every proposal waits for Harmonious.
 */
export async function detectFundingMatches(userId: string, offeringId: string) {
  const actor = await assertStaff(userId);
  const [{ data: txns }, { data: expected }, { data: existing }] = await Promise.all([
    db().from("bank_transactions").select("*").eq("offering_id", offeringId).order("posted_on"),
    db()
      .from("expected_fundings")
      .select("*")
      .eq("offering_id", offeringId)
      .in("status", ["expected", "partially_received"]),
    db().from("funding_matches").select("bank_transaction_id, status").eq("offering_id", offeringId),
  ]);

  const seen = new Map<string, string>();
  for (const m of (existing ?? []) as any[]) seen.set(String(m.bank_transaction_id), String(m.status));
  const applied = [...seen.entries()]
    .filter(([, status]) => ["approved", "posted"].includes(status))
    .map(([id]) => id);

  const candidates: FundingCandidate[] = ((expected ?? []) as any[]).map((e) => ({
    expectedFundingId: String(e.id),
    offeringId: String(e.offering_id),
    onboardingId: e.onboarding_id ? String(e.onboarding_id) : null,
    positionId: e.position_id ? String(e.position_id) : null,
    investorUserId: e.investor_user_id ? String(e.investor_user_id) : null,
    investmentProfileId: e.investment_profile_id ? String(e.investment_profile_id) : null,
    capitalCallLineId: e.capital_call_line_id ? String(e.capital_call_line_id) : null,
    expectedAmountCents: Number(e.expected_amount_cents),
    receivedAmountCents: Number(e.received_amount_cents ?? 0),
    currency: String(e.currency ?? "USD"),
    referenceCode: String(e.reference_code),
  }));

  let created = 0;
  for (const txn of (txns ?? []) as any[]) {
    if (seen.has(String(txn.id))) continue;
    if (Number(txn.amount_cents) <= 0) continue;

    const proposal = proposeFundingMatch(
      {
        transactionId: String(txn.id),
        offeringId: String(txn.offering_id),
        amountCents: Number(txn.amount_cents),
        postedOn: String(txn.posted_on),
        reference: txn.description ?? null,
        description: txn.name ?? null,
        providerTransactionId: txn.plaid_transaction_id ?? null,
        currency: "USD",
        direction: "credit",
      },
      candidates,
      { alreadyMatchedTransactionIds: applied },
    );

    const { data: match } = await db()
      .from("funding_matches")
      .insert({
        offering_id: offeringId,
        expected_funding_id: proposal.candidate?.expectedFundingId ?? null,
        bank_transaction_id: txn.id,
        proposed_amount_cents: Number(txn.amount_cents),
        variance_cents: proposal.varianceCents,
        confidence: proposal.confidence,
        evidence: { reasons: proposal.evidence, conflicts: proposal.conflicts },
        exception_kind: proposal.exceptionKind,
        status: "proposed",
        created_by: actor.userId,
      })
      .select("*")
      .single();
    created += 1;

    if (proposal.kind === "exception" && proposal.exceptionKind && proposal.exceptionKind !== "exact_match") {
      await db().from("funding_exceptions").insert({
        offering_id: offeringId,
        expected_funding_id: proposal.candidate?.expectedFundingId ?? null,
        funding_match_id: match?.id ?? null,
        bank_transaction_id: txn.id,
        capital_call_line_id: proposal.candidate?.capitalCallLineId ?? null,
        kind: proposal.exceptionKind,
        detail: proposal.conflicts.join(" "),
        raised_by: actor.userId,
      });
    }
    await recordEvent({
      offeringId,
      fundingMatchId: match?.id ?? null,
      bankTransactionId: txn.id,
      expectedFundingId: proposal.candidate?.expectedFundingId ?? null,
      event: "cash_detected",
      toStatus: "proposed",
      detail: {
        confidence: proposal.confidence,
        exceptionKind: proposal.exceptionKind,
        evidence: proposal.evidence,
        conflicts: proposal.conflicts,
      },
      actorUserId: actor.userId,
      actorRole: "harmonious",
    });
  }
  return { proposals: created };
}

/**
 * Harmonious decides. Approving hands the cash to the reconciliation and
 * accounting pipeline that already exists - it never writes a balance itself.
 */
export async function decideFundingMatch(
  userId: string,
  input: {
    matchId: string;
    decision: "approve" | "reject" | "correct" | "request_information";
    expectedFundingId?: string | null;
    amountCents?: number | null;
    reason?: string | null;
    /** Required, explicit choice when the deposit exceeds what is owed. */
    overpaymentDisposition?: "hold_as_investor_credit" | null;
  },
) {
  const actor = await assertStaff(userId);
  const { data: match } = await db().from("funding_matches").select("*").eq("id", input.matchId).maybeSingle();
  if (!match) fail("That proposed match was not found.");
  if (["approved", "posted"].includes(String(match.status))) {
    fail("This bank transaction has already been applied.");
  }
  const reason = (input.reason ?? "").trim();
  if (input.decision !== "approve" && reason.length < 4) {
    fail("Every correction, rejection or information request needs a reason.");
  }
  if (input.decision === "correct" && !input.expectedFundingId) {
    fail("Name the investor funding this cash belongs to.");
  }

  if (input.decision === "reject" || input.decision === "request_information") {
    const status = input.decision === "reject" ? "rejected" : "information_requested";
    await db()
      .from("funding_matches")
      .update({ status, decision_reason: reason, decided_by: actor.userId, decided_at: nowIso() })
      .eq("id", match.id);
    await recordEvent({
      offeringId: match.offering_id,
      fundingMatchId: match.id,
      bankTransactionId: match.bank_transaction_id,
      event: `funding_match_${status}`,
      fromStatus: match.status,
      toStatus: status,
      reason,
      actorUserId: actor.userId,
      actorRole: "harmonious",
    });
    return { status };
  }

  const expectedFundingId = input.expectedFundingId ?? match.expected_funding_id;
  if (!expectedFundingId) fail("This cash has no investor funding attached to it.");
  const { data: expected } = await db()
    .from("expected_fundings")
    .select("*")
    .eq("id", expectedFundingId)
    .maybeSingle();
  if (!expected) fail("That expected funding was not found.");
  if (String(expected.offering_id) !== String(match.offering_id)) {
    fail("That expected funding belongs to a different fund.");
  }

  const applied = Number(input.amountCents ?? match.proposed_amount_cents);
  const outstanding = Number(expected.expected_amount_cents) - Number(expected.received_amount_cents ?? 0);
  const variance = applied - outstanding;

  const { data: txn } = await db().from("bank_transactions").select("amount_cents, description, reference").eq("id", match.bank_transaction_id).maybeSingle();
  const acceptFundsBlocks: string[] = [];
  if (expected.position_id) {
    const { data: adm } = await db().from("investor_takeover_admissions").select("remediation").eq("position_id", expected.position_id).eq("status", "admitted").maybeSingle();
    const { data: cleared } = await db().from("investor_compliance_resolutions").select("item_key").eq("position_id", expected.position_id).not("reviewed_by", "is", null);
    const done = new Set(((cleared ?? []) as any[]).map((r) => String(r.item_key)));
    for (const r of ((adm?.remediation ?? []) as any[])) if ((r.blocks ?? []).includes("accept_funds") && !done.has(String(r.key))) acceptFundsBlocks.push(String(r.label));
  }
  const text = `${txn?.reference ?? ""} ${txn?.description ?? ""}`;
  const { data: others } = await db().from("expected_fundings").select("id, reference_code").eq("offering_id", match.offering_id).neq("id", expectedFundingId);
  const conflict = ((others ?? []) as any[]).find((o) => o.reference_code && text.includes(String(o.reference_code)) && !text.includes(String(expected.reference_code)));
  const acceptance = fundingAcceptanceError({ appliedCents: applied, transactionCents: Number(txn?.amount_cents ?? 0), outstandingCents: outstanding, acceptFundsBlocks, conflictingReference: conflict?.reference_code ?? null, holdExcessAsCredit: input.overpaymentDisposition === "hold_as_investor_credit" });
  if (acceptance) {
    await recordEvent({ offeringId: match.offering_id, fundingMatchId: match.id, expectedFundingId, bankTransactionId: match.bank_transaction_id, event: "funding_acceptance_blocked", fromStatus: match.status, toStatus: match.status, reason: acceptance, actorUserId: actor.userId, actorRole: "harmonious" });
    fail(acceptance);
  }

  const split = splitReceipt(applied, outstanding);
  if (split.overpaymentDetected && reason.length < 4) fail(`Overpayment detected: expected ${(outstanding / 100).toFixed(2)}, received ${(applied / 100).toFixed(2)}, excess ${(split.excessCents / 100).toFixed(2)}. Give a reason for holding it as investor credit.`);

  // 1. Reconciliation: classify the cash against this investor.
  const reconciliationId = await reconcileFundingCash(actor.userId, {
    offeringId: String(match.offering_id),
    bankTransactionId: String(match.bank_transaction_id),
    investorUserId: expected.investor_user_id,
    investmentProfileId: expected.investment_profile_id,
  });

  // 2. Journal preparation - accounting review and posting stay separate acts.
  // An overpayment splits one receipt: contribution for what is owed, investor-credit liability for the rest.
  let creditAccountId: string | null = null;
  if (split.overpaymentDetected) {
    const { data: rec } = await db().from("bank_reconciliations").select("book_id").eq("id", reconciliationId).single();
    const { data: acct } = await db().from("chart_of_accounts").select("id").eq("book_id", rec.book_id).eq("code", INVESTOR_CREDIT_ACCOUNT_CODE).maybeSingle();
    if (!acct) fail("This fund's chart has no investor-credit liability account.");
    creditAccountId = String(acct.id);
  }
  const journal = await prepareReconciliationJournal(
    actor.userId,
    reconciliationId,
    creditAccountId ? { accountId: creditAccountId, creditCents: split.excessCents, memo: "Investor credit (overpayment)" } : null,
  );
  if (split.overpaymentDetected) {
    const { data: txnFull } = await db().from("bank_transactions").select("posted_on, reference").eq("id", match.bank_transaction_id).single();
    const { data: credit, error: creditError } = await db().from("investor_credits").insert({
      offering_id: match.offering_id,
      position_id: expected.position_id,
      investor_user_id: expected.investor_user_id,
      investment_profile_id: expected.investment_profile_id,
      bank_transaction_id: match.bank_transaction_id,
      funding_match_id: match.id,
      expected_funding_id: expectedFundingId,
      capital_call_line_id: expected.capital_call_line_id,
      received_cents: applied,
      applied_cents: split.contributionCents,
      excess_cents: split.excessCents,
      balance_cents: split.excessCents,
      received_on: txnFull.posted_on,
      source_reference: txnFull.reference ?? expected.reference_code,
      reason,
      status: split.initialStatus,
      journal_entry_id: journal.entryId,
      created_by: actor.userId,
    }).select("id").single();
    if (creditError) fail(creditError.message);
    await db().from("investor_credit_events").insert({ credit_id: credit.id, event: "credit_created", to_status: split.initialStatus, amount_cents: split.excessCents, reason, actor_user_id: actor.userId });
  }

  await db()
    .from("funding_matches")
    .update({
      status: "approved",
      expected_funding_id: expectedFundingId,
      reconciliation_id: reconciliationId,
      journal_entry_id: journal.entryId,
      proposed_amount_cents: split.contributionCents,
      variance_cents: split.contributionCents - outstanding,
      decision_reason: reason || (input.decision === "correct" ? "Corrected by Harmonious" : "Approved"),
      decided_by: actor.userId,
      decided_at: nowIso(),
    })
    .eq("id", match.id);

  await recordEvent({
    offeringId: match.offering_id,
    fundingMatchId: match.id,
    expectedFundingId,
    bankTransactionId: match.bank_transaction_id,
    reconciliationId,
    journalEntryId: journal.entryId,
    event: input.decision === "correct" ? "funding_match_corrected" : "funding_match_approved",
    fromStatus: match.status,
    toStatus: "approved",
    reason: reason || null,
    detail: { appliedCents: applied, varianceCents: variance },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });

  if (variance !== 0 && !split.overpaymentDetected) {
    await db().from("funding_exceptions").insert({
      offering_id: match.offering_id,
      expected_funding_id: expectedFundingId,
      funding_match_id: match.id,
      bank_transaction_id: match.bank_transaction_id,
      capital_call_line_id: expected.capital_call_line_id,
      kind: variance > 0 ? "overfunding" : "partial_funding",
      detail: `Applied ${applied} cents against ${outstanding} cents outstanding.`,
      raised_by: actor.userId,
    });
  }
  return { status: "approved", reconciliationId, journalEntryId: journal.entryId, varianceCents: variance };
}

/** Writes the reconciliation row the accounting pipeline expects. */
async function reconcileFundingCash(
  userId: string,
  input: {
    offeringId: string;
    bankTransactionId: string;
    investorUserId: string | null;
    investmentProfileId: string | null;
  },
) {
  const book = await ledgerBookForOffering(userId, input.offeringId);
  await seedChartOfAccounts(book.id);
  const { data: accounts } = await db()
    .from("chart_of_accounts")
    .select("id, code")
    .eq("book_id", book.id)
    .in("code", ["1000", "3100"]);
  const byCode = new Map(((accounts ?? []) as any[]).map((a) => [String(a.code), a.id]));
  const cash = byCode.get("1000");
  const contributions = byCode.get("3100");
  if (!cash || !contributions) fail("This fund's chart of accounts is missing the cash or contribution account.");

  const { data: rec, error } = await db()
    .from("bank_reconciliations")
    .upsert(
      {
        bank_transaction_id: input.bankTransactionId,
        offering_id: input.offeringId,
        book_id: book.id,
        status: "reconciled",
        transaction_type: "investor_contribution",
        confidence: "high",
        investor_user_id: input.investorUserId,
        investment_profile_id: input.investmentProfileId,
        suggested_debit_account_id: cash,
        suggested_credit_account_id: contributions,
        classified_at: nowIso(),
        reconciled_by: userId,
        reconciled_at: nowIso(),
        approved_by_harmonious: userId,
        harmonious_approved_at: nowIso(),
        updated_at: nowIso(),
      },
      { onConflict: "bank_transaction_id" },
    )
    .select("*")
    .single();
  if (error) fail(error.message);
  return String(rec.id);
}

/**
 * Accounting approval and posting. Only once the journal is POSTED does the
 * contribution reach the commitment ledger and the investor's capital account.
 */
export async function postFundingMatch(userId: string, matchId: string) {
  const actor = await assertStaff(userId);
  const { data: match } = await db().from("funding_matches").select("*").eq("id", matchId).maybeSingle();
  if (!match) fail("That match was not found.");
  if (String(match.status) !== "approved") fail("Only an approved match can be posted.");
  if (String(match.decided_by ?? "") === actor.userId) {
    fail("Maker/checker: the person who approved the match cannot post it to the ledger.");
  }

  // The journal engine requires approver != poster, so this is a two-person step:
  // the first Harmonious caller reviews and approves the journal; a different
  // person then posts it, and only posting moves the contribution.
  const { data: journal } = match.journal_entry_id
    ? await db().from("journal_entries").select("status, approved_by").eq("id", match.journal_entry_id).maybeSingle()
    : { data: null };
  const journalStatus = String(journal?.status ?? "draft");
  if (journalStatus === "draft" || journalStatus === "reviewed") {
    if (journalStatus === "draft") await advanceReconciliationJournal(actor.userId, String(match.reconciliation_id), "reviewed");
    await advanceReconciliationJournal(actor.userId, String(match.reconciliation_id), "approved");
    return { posted: false, awaitingPostingBy: "an authorized Harmonious approver", commitmentEventId: null };
  }
  if (journalStatus !== "approved") fail(`The contribution journal is ${journalStatus}; it cannot be posted.`);
  // One approval: the approver may also post.
  await advanceReconciliationJournal(actor.userId, String(match.reconciliation_id), "posted");

  const { data: expected } = await db()
    .from("expected_fundings")
    .select("*")
    .eq("id", match.expected_funding_id)
    .maybeSingle();

  // A contribution is effective when the money arrived, not when it was posted.
  const { data: receipt } = match.bank_transaction_id
    ? await db().from("bank_transactions").select("posted_on").eq("id", match.bank_transaction_id).maybeSingle()
    : { data: null };
  const receivedOn = receipt?.posted_on ? String(receipt.posted_on) : today();

  let commitmentEventId: string | null = null;
  if (expected?.position_id) {
    const { data: event } = await db()
      .from("commitment_events")
      .insert({
        position_id: expected.position_id,
        offering_id: match.offering_id,
        event_type: "contribution",
        amount_cents: Number(match.proposed_amount_cents),
        effective_date: receivedOn,
        source: "funding_match",
        source_ref: String(match.id),
        journal_entry_id: match.journal_entry_id,
        dedupe_key: `funding_match:${match.id}`,
        recorded_by: actor.userId,
      })
      .select("id")
      .maybeSingle();
    commitmentEventId = event?.id ? String(event.id) : null;
  }

  if (expected) {
    const received = Number(expected.received_amount_cents ?? 0) + Number(match.proposed_amount_cents);
    const newStatus = expectedFundingStatus({
      expectedAmountCents: Number(expected.expected_amount_cents),
      receivedAmountCents: received,
    });
    await db()
      .from("expected_fundings")
      .update({ received_amount_cents: received, status: newStatus })
      .eq("id", expected.id);

    // A later wire that completes the amount closes the earlier shortfall alert, with the reason recorded.
    const { shortfallExceptionsToClose } = await import("@/lib/capital-calls-model");
    const { data: openEx } = await db().from("funding_exceptions").select("id, kind").eq("expected_funding_id", expected.id).eq("status", "open");
    const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
    const resolution = `Cleared automatically: full amount received (${usd(received)} of ${usd(Number(expected.expected_amount_cents))}).`;
    for (const id of shortfallExceptionsToClose(newStatus, ((openEx ?? []) as any[]).map((e) => ({ id: String(e.id), kind: String(e.kind) })))) {
      const { data: closed } = await db()
        .from("funding_exceptions")
        .update({ status: "resolved", resolution, resolved_by: actor.userId, resolved_at: nowIso() })
        .eq("id", id)
        .eq("status", "open")
        .select("id");
      if (!(closed ?? []).length) continue;
      await recordEvent({
        offeringId: match.offering_id,
        fundingMatchId: match.id,
        expectedFundingId: expected.id,
        event: "funding_exception_resolved",
        fromStatus: "open",
        toStatus: "resolved",
        reason: resolution,
        detail: { automatic: true, exceptionId: id },
        actorUserId: actor.userId,
        actorRole: "harmonious",
      });
    }

    if (expected.capital_call_line_id) {
      const { data: line } = await db()
        .from("capital_call_lines")
        .select("*")
        .eq("id", expected.capital_call_line_id)
        .maybeSingle();
      if (line) {
        const lineReceived = Number(line.received_cents ?? 0) + Number(match.proposed_amount_cents);
        await db()
          .from("capital_call_lines")
          .update({
            received_cents: lineReceived,
            status: callLineStatus({
              calledCents: Number(line.called_cents),
              postedCents: lineReceived,
            }),
          })
          .eq("id", line.id);
      }
    }
  }

  await db()
    .from("funding_matches")
    .update({ status: "posted", posted_at: nowIso(), commitment_event_id: commitmentEventId })
    .eq("id", match.id);

  await recordEvent({
    offeringId: match.offering_id,
    fundingMatchId: match.id,
    expectedFundingId: match.expected_funding_id,
    bankTransactionId: match.bank_transaction_id,
    reconciliationId: match.reconciliation_id,
    journalEntryId: match.journal_entry_id,
    event: "contribution_posted",
    fromStatus: "approved",
    toStatus: "posted",
    detail: { amountCents: match.proposed_amount_cents, commitmentEventId },
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { posted: true, commitmentEventId };
}

/** A returned or reversed wire reverses through accounting, never by editing. */
export async function reverseFundingMatch(userId: string, matchId: string, reason: string) {
  const actor = await assertStaff(userId);
  if (reason.trim().length < 4) fail("Say why this contribution is being reversed.");
  const { data: match } = await db().from("funding_matches").select("*").eq("id", matchId).maybeSingle();
  if (!match) fail("That match was not found.");
  if (String(match.status) !== "posted") fail("Only a posted contribution can be reversed.");

  const { reverseAndCorrectReconciliation } = await import("@/lib/reconciliation.server");
  await reverseAndCorrectReconciliation(actor.userId, String(match.reconciliation_id), reason);

  await db().from("funding_exceptions").insert({
    offering_id: match.offering_id,
    expected_funding_id: match.expected_funding_id,
    funding_match_id: match.id,
    bank_transaction_id: match.bank_transaction_id,
    kind: "returned_wire",
    detail: reason,
    raised_by: actor.userId,
  });
  await recordEvent({
    offeringId: match.offering_id,
    fundingMatchId: match.id,
    reconciliationId: match.reconciliation_id,
    event: "contribution_reversed",
    fromStatus: "posted",
    toStatus: "reversed",
    reason,
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { reversed: true };
}

export async function resolveFundingException(
  userId: string,
  exceptionId: string,
  resolution: string,
) {
  const actor = await assertStaff(userId);
  if (resolution.trim().length < 4) fail("Say how this exception was resolved.");
  const { data: ex } = await db().from("funding_exceptions").select("*").eq("id", exceptionId).maybeSingle();
  if (!ex) fail("That exception was not found.");
  await db()
    .from("funding_exceptions")
    .update({ status: "resolved", resolution, resolved_by: actor.userId, resolved_at: nowIso() })
    .eq("id", exceptionId);
  await recordEvent({
    offeringId: ex.offering_id,
    fundingMatchId: ex.funding_match_id,
    event: "funding_exception_resolved",
    fromStatus: "open",
    toStatus: "resolved",
    reason: resolution,
    actorUserId: actor.userId,
    actorRole: "harmonious",
  });
  return { resolved: true };
}

// ----------------------------------------------- Harmonious funding queue

export async function fundingQueue(userId: string, offeringId?: string | null) {
  await assertStaff(userId);
  let query = db()
    .from("funding_matches")
    .select("*")
    .order("created_at", { ascending: false });
  if (offeringId) query = query.eq("offering_id", offeringId);
  const { data: matches } = await query;

  const items = [] as any[];
  for (const match of ((matches ?? []) as any[]).slice(0, 200)) {
    const [{ data: txn }, { data: expected }, { data: exceptions }] = await Promise.all([
      db().from("bank_transactions").select("*").eq("id", match.bank_transaction_id).maybeSingle(),
      match.expected_funding_id
        ? db().from("expected_fundings").select("*").eq("id", match.expected_funding_id).maybeSingle()
        : Promise.resolve({ data: null }),
      db().from("funding_exceptions").select("*").eq("funding_match_id", match.id).eq("status", "open"),
    ]);
    const { data: offering } = await db()
      .from("offerings")
      .select("id, name")
      .eq("id", match.offering_id)
      .maybeSingle();
    let profileLabel: string | null = null;
    if (expected?.investment_profile_id) {
      const { data: profile } = await db()
        .from("investment_profiles")
        .select("display_label")
        .eq("id", expected.investment_profile_id)
        .maybeSingle();
      profileLabel = profile?.display_label ?? null;
    }
    items.push({
      matchId: match.id,
      status: match.status,
      confidence: match.confidence,
      exceptionKind: match.exception_kind,
      evidence: match.evidence,
      fund: offering ? { id: offering.id, name: offering.name } : null,
      profileLabel,
      investorUserId: expected?.investor_user_id ?? null,
      capitalCallLineId: expected?.capital_call_line_id ?? null,
      expectedAmountCents: expected ? Number(expected.expected_amount_cents) : null,
      receivedAmountCents: Number(match.proposed_amount_cents),
      varianceCents: Number(match.variance_cents),
      bankTransaction: txn
        ? { id: txn.id, postedOn: txn.posted_on, amountCents: Number(txn.amount_cents), name: txn.name }
        : null,
      openExceptions: ((exceptions ?? []) as any[]).map((e) => ({
        id: e.id,
        kind: e.kind,
        detail: e.detail,
      })),
    });
  }

  const { data: openExceptions } = await db()
    .from("funding_exceptions")
    .select("*")
    .eq("status", "open")
    .order("created_at", { ascending: false });

  return { items, exceptions: (openExceptions ?? []) as any[] };
}

export async function capitalCallBoard(userId: string, offeringId?: string | null) {
  const actor = await actorFor(userId);
  if (!actor.isStaff && actor.managedOfferingIds.length === 0) {
    forbid("you do not administer any funds.");
  }
  let query = db().from("capital_calls").select("*").order("created_at", { ascending: false });
  if (offeringId) query = query.eq("offering_id", offeringId);
  else if (!actor.isStaff) query = query.in("offering_id", actor.managedOfferingIds);
  if (offeringId && !actor.isStaff && !actor.managedOfferingIds.includes(offeringId)) {
    forbid("that fund is not yours.");
  }
  const { data } = await query;

  const calls = [] as any[];
  for (const call of (data ?? []) as any[]) {
    const { data: lines } = await db()
      .from("capital_call_lines")
      .select("called_cents, received_cents, status, participating, fee_cents")
      .eq("capital_call_id", call.id);
    const rows = (lines ?? []) as any[];
    calls.push({
      id: call.id,
      offeringId: call.offering_id,
      callNumber: call.call_number,
      version: call.version,
      canApprove: actor.isStaff || actor.managedOfferingIds.includes(call.offering_id),
      title: call.title,
      purpose: call.purpose,
      status: call.status,
      basis: call.basis,
      callType: call.call_type,
      noticeDate: call.notice_date,
      dueDate: call.due_date,
      percentageMicro: call.percentage_micro ?? (call.percentage_bps != null ? Number(call.percentage_bps) * 10000 : null),
      fixedAmountCents: call.fixed_amount_cents ?? null,
      requestedTotalCents: call.requested_total_cents ?? null,
      allocationBasis: call.allocation_basis ?? null,
      investors: rows.filter((r) => r.participating !== false).length,
      notTakingPart: rows.filter((r) => r.participating === false).length,
      calledCents: rows.reduce((s, r) => s + Number(r.called_cents), 0),
      feeCents: rows.reduce((s, r) => s + Number(r.fee_cents ?? 0), 0),
      receivedCents: rows.reduce((s, r) => s + Number(r.received_cents ?? 0), 0),
      preparedBy: actor.isStaff ? call.prepared_by : null,
    });
  }
  return actor.isStaff ? calls : calls.map((c) => managerSafeFunding(c));
}

// ------------------------------------------------------- closing dashboard

async function investorRows(offeringId?: string | null) {
  let query = db().from("investor_onboardings").select("*");
  if (offeringId) query = query.eq("offering_id", offeringId);
  const { data } = await query;
  return (data ?? []) as any[];
}

async function buildInvestorState(row: any, posted: Map<string, number>) {
  const [{ data: lines }, { data: exceptions }, { data: expected }] = await Promise.all([
    db()
      .from("capital_call_lines")
      .select("called_cents")
      .eq("offering_id", row.offering_id)
      .eq("investor_user_id", row.investor_user_id)
      .eq("investment_profile_id", row.investment_profile_id),
    db()
      .from("funding_exceptions")
      .select("id, kind, owner")
      .eq("offering_id", row.offering_id)
      .eq("status", "open"),
    db()
      .from("expected_fundings")
      .select("received_amount_cents, investor_initiated_at")
      .eq("offering_id", row.offering_id)
      .eq("investor_user_id", row.investor_user_id),
  ]);
  const called = ((lines ?? []) as any[]).reduce((s, l) => s + Number(l.called_cents), 0);
  const confirmed = ((expected ?? []) as any[]).reduce(
    (s, e) => s + Number(e.received_amount_cents ?? 0),
    0,
  );
  const initiated = ((expected ?? []) as any[]).find((e) => e.investor_initiated_at)?.investor_initiated_at ?? null;
  const postedCents = posted.get(postedKey(row.investor_user_id, row.investment_profile_id)) ?? 0;
  const stage = deriveLifecycleStage({
    invited: true,
    onboardingStarted: true,
    submittedForReview: ["signature", "harmonious_review", "approved_to_fund"].includes(String(row.stage)),
    inHarmoniousReview: String(row.stage) === "harmonious_review",
    subscriptionAcceptedAt: row.accepted_at ?? null,
    admittedAt: row.closed_at ?? null,
    calledCents: called,
    investorInitiatedAt: initiated,
    cashDetectedCents: confirmed,
    inReconciliationReview: false,
    cashConfirmedCents: confirmed,
    postedContributionCents: postedCents,
  });
  return { called, confirmed, postedCents, stage, exceptions: (exceptions ?? []) as any[] };
}

export async function closingDashboard(userId: string, offeringId?: string | null) {
  await assertStaff(userId);
  const rows = await investorRows(offeringId);
  const postedByOffering = new Map<string, Map<string, number>>();
  const buckets: Record<string, any[]> = {};

  for (const row of rows) {
    if (!postedByOffering.has(row.offering_id)) {
      postedByOffering.set(row.offering_id, await postedContributionsFor(row.offering_id));
    }
    const posted = postedByOffering.get(row.offering_id)!;
    const state = await buildInvestorState(row, posted);
    const bucket = closingBucket({
      stage: state.stage,
      openExceptions: state.exceptions.length,
      requirementsComplete: ["approved_to_fund", "awaiting_funds", "funded", "accepted", "closed"].includes(
        String(row.stage),
      ),
      inComplianceReview: ["verification", "eligibility", "tax"].includes(String(row.stage)),
      calledCents: state.called,
      confirmedCents: state.confirmed,
      postedCents: state.postedCents,
      closedAt: row.closed_at,
    });
    buckets[bucket] = [
      ...(buckets[bucket] ?? []),
      {
        onboardingId: row.id,
        offeringId: row.offering_id,
        investorUserId: row.investor_user_id,
        investmentProfileId: row.investment_profile_id,
        stage: state.stage,
        calledCents: state.called,
        confirmedCents: state.confirmed,
        postedCents: state.postedCents,
        funded: isAuthoritativelyFunded({
          calledCents: state.called,
          postedContributionCents: state.postedCents,
        }),
        openExceptions: state.exceptions.length,
      },
    ];
  }
  return buckets;
}

/** Managers: operational progress for their exact funds, nothing financial-internal. */
export async function managerFundingBoard(userId: string, offeringId?: string | null) {
  const actor = await actorFor(userId);
  if (!actor.isStaff && actor.managedOfferingIds.length === 0) forbid("you do not manage any funds.");
  if (offeringId && !actor.isStaff && !actor.managedOfferingIds.includes(offeringId)) {
    forbid("that fund is not yours.");
  }
  const scopeIds = offeringId ? [offeringId] : actor.isStaff ? null : actor.managedOfferingIds;

  let query = db().from("investor_onboardings").select("*");
  if (scopeIds) query = query.in("offering_id", scopeIds);
  const { data } = await query;

  const postedByOffering = new Map<string, Map<string, number>>();
  const items = [] as any[];
  for (const row of (data ?? []) as any[]) {
    if (!postedByOffering.has(row.offering_id)) {
      postedByOffering.set(row.offering_id, await postedContributionsFor(row.offering_id));
    }
    const state = await buildInvestorState(row, postedByOffering.get(row.offering_id)!);
    items.push(
      managerSafeFunding({
        onboardingId: row.id,
        offeringId: row.offering_id,
        stage: state.stage,
        bucket: managerBucket({
          stage: state.stage,
          openManagerExceptions: state.exceptions.filter((e) => e.owner === "manager").length,
          calledCents: state.called,
          postedCents: state.postedCents,
        }),
        calledCents: state.called,
        contributedCents: state.postedCents,
        outstandingCents: Math.max(0, state.called - state.postedCents),
      }),
    );
  }
  return items;
}

/** The full audit reconstruction for one investor's money. */
export async function fundingAuditTrail(userId: string, onboardingId: string) {
  await assertStaff(userId);
  const { data: row } = await db()
    .from("investor_onboardings")
    .select("*")
    .eq("id", onboardingId)
    .maybeSingle();
  if (!row) fail("That investment was not found.");
  const [{ data: onboardingEvents }, { data: callEvents }] = await Promise.all([
    db()
      .from("investor_onboarding_events")
      .select("*")
      .eq("onboarding_id", onboardingId)
      .order("created_at"),
    db()
      .from("capital_call_events")
      .select("*")
      .eq("offering_id", row.offering_id)
      .order("created_at"),
  ]);
  return {
    onboarding: [...((onboardingEvents ?? []) as any[])],
    funding: [...((callEvents ?? []) as any[])],
  };
}

/**
 * Read-only preview of a capital call's per-investor amounts before anything is
 * saved. Same authority gate as prepare; writes nothing.
 */
export async function previewCapitalCall(
  userId: string,
  input: Parameters<typeof prepareCapitalCall>[1],
) {
  const { role } = await roleForOffering(userId, input.offeringId);
  const gate = canActOnCapitalCall(role, "prepare");
  if (!gate.allowed) forbid(gate.reason ?? "you cannot prepare capital calls for this fund.");
  const snapshot = await commitmentSnapshot(input.offeringId);
  const profileIds = snapshot.map((l) => l.investmentProfileId).filter(Boolean) as string[];
  const names = new Map<string, string>();
  if (profileIds.length) {
    const { data } = await db()
      .from("investment_profiles")
      .select("id, legal_name, display_label")
      .in("id", profileIds);
    for (const p of (data ?? []) as any[]) names.set(String(p.id), String(p.legal_name || p.display_label || "Investor"));
  }
  const named = snapshot.map((l) => ({
    ...l,
    displayName: (l.investmentProfileId && names.get(l.investmentProfileId)) || l.displayName,
  }));
  const computed = computeCallLines({
    basis: input.basis,
    callType: input.callType,
    percentageBps: input.percentageBps ?? null,
    percentageMicro: input.percentageMicro ?? null,
    fixedAmountCents: input.fixedAmountCents ?? null,
    totalAmountCents: input.totalAmountCents ?? null,
    allocationBasis: input.allocationBasis ?? null,
    confirmedAggregateCents: input.confirmedAggregateCents ?? null,
    snapshot: named,
    includeOnly: input.includeOnly ?? null,
    exactAmounts: input.exactAmounts ?? null,
    excluded: input.excluded ?? null,
  });
  const feeCalc = computeCallFees(
    computed.lines.map((l) => ({ key: l.positionId ?? l.onboardingId ?? "", calledCents: l.calledCents, commitmentCents: l.commitmentCents })),
    input.fees ?? [],
  );
  return {
    investors: named.map((l) => ({
      key: l.positionId ?? l.onboardingId ?? "",
      name: l.displayName,
      commitmentCents: l.commitmentCents,
      unfundedCents: l.unfundedCommitmentCents,
    })),
    lines: computed.lines.map((l: any) => ({
      key: l.positionId ?? l.onboardingId ?? "",
      name: l.displayName,
      calledCents: Number(l.calledCents ?? 0),
      unfundedCents: Number(l.unfundedCommitmentCents ?? 0),
      fees: feeCalc.perLine[l.positionId ?? l.onboardingId ?? ""] ?? [],
      feeCents: feeCalc.feeCentsByLine[l.positionId ?? l.onboardingId ?? ""] ?? 0,
      totalDueCents: Number(l.calledCents ?? 0) + (feeCalc.feeCentsByLine[l.positionId ?? l.onboardingId ?? ""] ?? 0),
    })),
    totalCalledCents: computed.totalCalledCents,
    totalFeesCents: feeCalc.totalFeesCents,
    totalDueCents: computed.totalCalledCents + feeCalc.totalFeesCents,
    problems: [...computed.problems, ...feeCalc.problems],
    role,
  };
}

/**
 * Harmonious staff only: one letter payload per participating investor on a
 * published call, each built by the same reader investors use, so a letter
 * carries wire instructions only when they are released for that investor.
 */
export async function capitalCallLettersForStaff(userId: string, callId: string) {
  const actor = await actorFor(userId);
  if (!actor.isStaff) forbid("Only Harmonious staff can download every investor's capital call letter.");
  const call = await callRow(callId);
  if (!["published", "closed"].includes(String(call.status))) {
    fail("Letters are available once this capital call is published to investors.");
  }
  const { data: lines } = await db()
    .from("capital_call_lines")
    .select("id")
    .eq("capital_call_id", callId)
    .eq("participating", true);
  const letters: any[] = [];
  const skipped: string[] = [];
  for (const l of (lines ?? []) as any[]) {
    const d: any = await capitalCallForInvestor(userId, l.id);
    if (d?.funding?.unlocked) letters.push(d);
    else skipped.push(String(d?.profile?.label ?? "Investor"));
  }
  return { letters, skipped };
}

/** Harmonious staff: open one investor's letter, using the same released-wire gate as the investor. */
export async function capitalCallLetterForStaff(userId: string, lineId: string) {
  const actor = await actorFor(userId);
  if (!actor.isStaff) forbid("Only Harmonious staff can open an investor's capital call letter.");
  const { data: line } = await db()
    .from("capital_call_lines")
    .select("id, capital_call_id")
    .eq("id", lineId)
    .maybeSingle();
  if (!line) fail("That capital call was not found.");
  const call = await callRow(line.capital_call_id);
  if (!["published", "closed"].includes(String(call.status))) {
    fail("Letters are available once this capital call is published to investors.");
  }
  const detail: any = await capitalCallForInvestor(userId, lineId);
  if (!detail?.funding?.unlocked) {
    fail("This investor's letter is not ready: the wire instructions are not released or nothing is owed.");
  }
  return detail;
}

/**
 * Staff or this fund's own manager: one capital call in full, every investor
 * line included. The board carries totals only; this is what an opened call shows.
 */
export async function capitalCallDetailForStaff(userId: string, callId: string) {
  const actor = await actorFor(userId);
  const call = await callRow(callId);
  if (!actor.isStaff && !actor.managedOfferingIds.includes(String(call.offering_id))) {
    forbid("Only Harmonious or this fund's manager can open its capital calls.");
  }
  const [{ data: lines }, { data: offering }] = await Promise.all([
    db().from("capital_call_lines").select("*").eq("capital_call_id", callId).order("created_at"),
    db().from("offerings").select("id, name").eq("id", call.offering_id).maybeSingle(),
  ]);
  const rows = (lines ?? []) as any[];
  const profileIds = Array.from(new Set(rows.map((r) => r.investment_profile_id).filter(Boolean)));
  const labels = new Map<string, string>();
  if (profileIds.length) {
    const { data: profiles } = await db().from("investment_profiles").select("id, display_label").in("id", profileIds);
    for (const p of (profiles ?? []) as any[]) labels.set(String(p.id), String(p.display_label ?? ""));
  }
  const lineView = rows.map((r) => {
    const feeCents = Number(r.fee_cents ?? 0);
    const calledCents = Number(r.called_cents ?? 0);
    const totalDueCents = Number(r.total_due_cents ?? calledCents + feeCents);
    const receivedCents = Number(r.received_cents ?? 0);
    return {
      id: r.id,
      name: String(r.display_name || labels.get(String(r.investment_profile_id)) || "Investor"),
      participating: r.participating !== false,
      commitmentCents: Number(r.commitment_cents ?? 0),
      previouslyContributedCents: Number(r.previously_contributed_cents ?? 0),
      calledCents,
      feeCents,
      fees: (Array.isArray(r.fee_detail) ? r.fee_detail : []) as { label: string; cents: number }[],
      totalDueCents,
      receivedCents,
      remainingCents: Math.max(0, totalDueCents - receivedCents),
      status: String(r.status ?? ""),
      dueDate: r.due_date ?? null,
    };
  });
  const detail = {
    id: call.id,
    offeringId: call.offering_id,
    fundName: String(offering?.name ?? "the Fund"),
    callNumber: call.call_number,
    version: call.version,
    status: call.status,
    title: call.title ?? null,
    purpose: call.purpose ?? null,
    noticeDate: call.notice_date ?? null,
    dueDate: call.due_date ?? null,
    basis: call.basis,
    callType: call.call_type,
    percentageMicro: call.percentage_micro ?? (call.percentage_bps != null ? Number(call.percentage_bps) * 10000 : null),
    fixedAmountCents: call.fixed_amount_cents ?? null,
    requestedTotalCents: call.requested_total_cents ?? null,
    allocationBasis: call.allocation_basis ?? null,
    preparedBy: actor.isStaff ? call.prepared_by ?? null : null,
    createdAt: call.created_at ?? null,
    totals: {
      investors: lineView.filter((l) => l.participating).length,
      notTakingPart: lineView.filter((l) => !l.participating).length,
      calledCents: lineView.reduce((s, l) => s + l.calledCents, 0),
      feeCents: lineView.reduce((s, l) => s + l.feeCents, 0),
      totalDueCents: lineView.reduce((s, l) => s + l.totalDueCents, 0),
      receivedCents: lineView.reduce((s, l) => s + l.receivedCents, 0),
      remainingCents: lineView.reduce((s, l) => s + l.remainingCents, 0),
    },
    lines: lineView,
  };
  return actor.isStaff ? detail : managerSafeFunding(detail);
}
