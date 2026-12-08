/**
 * Fund Administration Phase C - pure capital-call, funding and cash-receipt rules.
 *
 * No database access, no authorization, no side effects. This module decides
 * how much is called, what a bank transaction may legitimately be matched to,
 * which funding exception a variance represents, and - crucially - whether an
 * investment may be described as FUNDED.
 *
 * Deny by default. Funded is never a UI state, never a self-certification and
 * never an onboarding flag: it is derived from posted accounting records only.
 */

// --------------------------------------------------------------- lifecycle

/** The authoritative Phase C lifecycle. Order matters; each step has a source. */
export const FUNDING_LIFECYCLE = [
  "invited",
  "onboarding",
  "submitted",
  "harmonious_review",
  "subscription_accepted",
  "admitted",
  "funding_required",
  "funding_pending",
  "cash_detected",
  "reconciliation_review",
  "cash_confirmed",
  "accounting_posted",
  "funded",
] as const;
export type FundingLifecycleStage = (typeof FUNDING_LIFECYCLE)[number];

export const LIFECYCLE_LABELS: Record<FundingLifecycleStage, string> = {
  invited: "Invited",
  onboarding: "Onboarding",
  submitted: "Submitted",
  harmonious_review: "Harmonious review",
  subscription_accepted: "Subscription accepted",
  admitted: "Admitted",
  funding_required: "Funding required",
  funding_pending: "Funding pending",
  cash_detected: "Cash detected",
  reconciliation_review: "Reconciliation review",
  cash_confirmed: "Cash confirmed",
  accounting_posted: "Accounting posted",
  funded: "Funded",
};

export type LifecycleFacts = {
  invited: boolean;
  onboardingStarted: boolean;
  submittedForReview: boolean;
  inHarmoniousReview: boolean;
  subscriptionAcceptedAt: string | null;
  admittedAt: string | null;
  calledCents: number;
  /** Informational only - the investor said they sent money. */
  investorInitiatedAt: string | null;
  /** Bank transactions seen against the fund and proposed to this investor. */
  cashDetectedCents: number;
  /** A proposed match is sitting in reconciliation review. */
  inReconciliationReview: boolean;
  /** Reconciliation approved by Harmonious. */
  cashConfirmedCents: number;
  /** Cash that reached a POSTED journal entry. */
  postedContributionCents: number;
};

/**
 * The single place the platform decides "where is this investor". Derived from
 * authoritative facts only; a self-report can never push the stage past
 * `funding_pending`.
 */
export function deriveLifecycleStage(facts: LifecycleFacts): FundingLifecycleStage {
  const called = Math.max(0, Number(facts.calledCents) || 0);
  const posted = Math.max(0, Number(facts.postedContributionCents) || 0);
  const confirmed = Math.max(0, Number(facts.cashConfirmedCents) || 0);
  const detected = Math.max(0, Number(facts.cashDetectedCents) || 0);

  if (called > 0 && posted >= called) return "funded";
  if (posted > 0) return "accounting_posted";
  if (confirmed > 0) return "cash_confirmed";
  if (facts.inReconciliationReview) return "reconciliation_review";
  if (detected > 0) return "cash_detected";
  if (facts.investorInitiatedAt) return "funding_pending";
  if (called > 0) return "funding_required";
  if (facts.admittedAt) return "admitted";
  if (facts.subscriptionAcceptedAt) return "subscription_accepted";
  if (facts.inHarmoniousReview) return "harmonious_review";
  if (facts.submittedForReview) return "submitted";
  if (facts.onboardingStarted) return "onboarding";
  return "invited";
}

/**
 * Authoritative funded test. Posted accounting is the only evidence accepted;
 * an onboarding row, a manager click or an investor statement never qualify.
 */
export function isAuthoritativelyFunded(input: {
  calledCents: number;
  postedContributionCents: number;
}): boolean {
  const called = Number(input.calledCents) || 0;
  const posted = Number(input.postedContributionCents) || 0;
  if (called <= 0) return false;
  return posted >= called;
}

// ------------------------------------------------------------ capital calls

export const CAPITAL_CALL_STATUSES = [
  "draft",
  "requested",
  "in_review",
  "published",
  "superseded",
  "cancelled",
  "closed",
] as const;
export type CapitalCallStatus = (typeof CAPITAL_CALL_STATUSES)[number];

export const CAPITAL_CALL_TRANSITIONS: Record<CapitalCallStatus, readonly CapitalCallStatus[]> = {
  draft: ["requested", "in_review", "cancelled"],
  requested: ["in_review", "draft", "cancelled"],
  in_review: ["published", "draft", "cancelled"],
  published: ["superseded", "closed"],
  superseded: [],
  cancelled: [],
  closed: [],
};

export function capitalCallTransitionError(
  from: string,
  to: CapitalCallStatus,
): string | null {
  const allowed = CAPITAL_CALL_TRANSITIONS[from as CapitalCallStatus];
  if (!allowed) return `Unknown capital call status "${from}".`;
  if (!allowed.includes(to)) {
    return `A capital call cannot move from ${from} to ${to}.`;
  }
  return null;
}

export type CallActorRole = "harmonious" | "manager" | "investor" | "unknown";

/**
 * Maker/checker. A fund manager may prepare and request a call for their own
 * fund; only Harmonious publishes. No configurable manager-publish authority
 * exists yet, so it is refused rather than assumed.
 */
export function canActOnCapitalCall(
  role: CallActorRole,
  action: "prepare" | "request" | "review" | "publish" | "supersede" | "cancel",
  options: { managerPublishAuthority?: boolean } = {},
): { allowed: boolean; reason: string | null } {
  void options;
  if (role === "harmonious") {
    if (action === "review" || action === "publish") {
      return { allowed: false, reason: "The fund manager approves and publishes capital calls; Harmonious prepares them." };
    }
    return { allowed: true, reason: null };
  }
  if (role === "manager") {
    if (action === "supersede") return { allowed: false, reason: "Harmonious records corrections to published calls." };
    return { allowed: true, reason: null };
  }
  return { allowed: false, reason: "You are not permitted to act on capital calls." };
}

/**
 * How a call amount is entered.
 * - fund_total: one amount for the whole fund, split across investors by the allocation basis.
 * - percentage_of_commitment: a percent of each investor's commitment.
 * - fixed_amount_per_investor: the same amount from each investor (needs an explicit aggregate confirmation).
 * - fixed_amount: legacy name for per-investor; kept so historical calls still read, never accepted for new calls.
 */
export type CallBasis = "percentage_of_commitment" | "fund_total" | "fixed_amount_per_investor" | "exact_per_investor" | "fixed_amount";
export type CallAllocationBasis = "commitment_pro_rata" | "remaining_commitment_pro_rata";
export const CALL_BASIS_LABELS: Record<CallBasis, string> = {
  fund_total: "Total fund amount",
  percentage_of_commitment: "Percent of commitment",
  fixed_amount_per_investor: "Fixed amount per investor",
  exact_per_investor: "Exact amount for each investor",
  fixed_amount: "Fixed amount per investor (legacy)",
};
export const CALL_ALLOCATION_BASIS_LABELS: Record<CallAllocationBasis, string> = {
  commitment_pro_rata: "Commitment pro rata",
  remaining_commitment_pro_rata: "Remaining (unfunded) commitment pro rata",
};

/** Largest-remainder split of a total across weights, to the cent. */
export function splitProRata(totalCents: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum <= 0 || totalCents <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (Math.max(0, w) * totalCents) / sum);
  const out = raw.map((r) => Math.floor(r));
  let left = totalCents - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) out[order[k]!.i]! += 1;
  return out;
}
export type CallType = "whole_fund" | "investor_specific";

export type CommitmentSnapshotLine = {
  positionId: string | null;
  onboardingId: string | null;
  investorUserId: string | null;
  investmentProfileId: string | null;
  displayName: string;
  commitmentCents: number;
  contributedCents: number;
  unfundedCommitmentCents: number;
};

export type CallLineDraft = CommitmentSnapshotLine & { calledCents: number };

/**
 * Compute the called amount per investor from the commitment snapshot taken at
 * generation time. Never calls more than the remaining unfunded commitment.
 */
export function computeCallLines(input: {
  basis: CallBasis;
  callType: CallType;
  percentageBps?: number | null;
  /** Exact percent × 1,000,000 (23.7024% = 23702400); wins over percentageBps. */
  percentageMicro?: number | null;
  fixedAmountCents?: number | null;
  /** Required for fund_total. */
  totalAmountCents?: number | null;
  allocationBasis?: CallAllocationBasis | null;
  /** Required for fixed_amount_per_investor: the aggregate the preparer confirmed. */
  confirmedAggregateCents?: number | null;
  /** Required for exact_per_investor: investor key -> cents. */
  exactAmounts?: Record<string, number> | null;
  /** Investors not taking part in this call; they owe nothing on it. */
  excluded?: string[] | null;
  snapshot: CommitmentSnapshotLine[];
  includeOnly?: string[] | null;
  /** Historical reads may compute legacy calls; new calls never may. */
  allowLegacy?: boolean;
}): {
  lines: CallLineDraft[];
  totalCalledCents: number;
  requestedTotalCents: number | null;
  varianceCents: number;
  allocationBasis: CallAllocationBasis | null;
  problems: string[];
  nonParticipants: CommitmentSnapshotLine[];
} {
  const problems: string[] = [];
  const include = input.includeOnly?.length ? new Set(input.includeOnly) : null;
  if (input.callType === "investor_specific" && !include) {
    problems.push("An investor-specific call must name the investors it applies to.");
  }
  if (input.basis === "fixed_amount" && !input.allowLegacy) {
    problems.push('"Fixed amount" is ambiguous. Choose "Total fund amount" or "Fixed amount per investor".');
  }
  const allocationBasis: CallAllocationBasis | null =
    input.basis === "fund_total" ? (input.allocationBasis ?? null) : null;
  if (input.basis === "percentage_of_commitment") {
    const bps = input.percentageMicro != null ? Number(input.percentageMicro) / 10000 : Number(input.percentageBps ?? 0);
    if (!Number.isFinite(bps) || bps <= 0) problems.push("Set a percentage greater than zero.");
    if (bps > 10000) problems.push("A single call cannot exceed 100% of commitment.");
  } else if (input.basis === "fund_total") {
    const t = Number(input.totalAmountCents ?? 0);
    if (!Number.isFinite(t) || t <= 0) problems.push("Set a total fund amount greater than zero.");
    if (!allocationBasis) problems.push("Choose how the total is allocated across investors.");
  } else if (input.basis === "exact_per_investor") {
    const vals = Object.values(input.exactAmounts ?? {});
    if (vals.some((v) => !Number.isInteger(v) || v < 0)) problems.push("Each amount must be zero or more, to the cent.");
  } else {
    const fixed = Number(input.fixedAmountCents ?? 0);
    if (!Number.isFinite(fixed) || fixed <= 0) problems.push("Set an amount greater than zero.");
  }

  const excluded = new Set(input.excluded ?? []);
  const keyOf = (line: CommitmentSnapshotLine) => line.positionId ?? line.onboardingId ?? "";
  const inScope = input.snapshot.filter((line) => !include || include.has(keyOf(line)));
  const nonParticipants = inScope.filter((line) => excluded.has(keyOf(line)));
  const scoped = inScope.filter((line) => !excluded.has(keyOf(line)));

  let raws: number[];
  if (input.basis === "fund_total") {
    const weights = scoped.map((l) =>
      allocationBasis === "remaining_commitment_pro_rata"
        ? Math.max(0, Number(l.unfundedCommitmentCents))
        : Number(l.commitmentCents),
    );
    raws = splitProRata(Math.round(Number(input.totalAmountCents ?? 0)), weights);
  } else if (input.basis === "exact_per_investor") {
    raws = scoped.map((line) => Math.round(Number(input.exactAmounts?.[keyOf(line)] ?? 0)));
    for (const [i, line] of scoped.entries()) {
      if ((raws[i] ?? 0) > Math.max(0, Number(line.unfundedCommitmentCents))) {
        problems.push(`${line.displayName}'s amount is more than what they still owe on their commitment.`);
      }
    }
  } else {
    raws = scoped.map((line) =>
      input.basis === "percentage_of_commitment"
        ? input.percentageMicro != null
          ? Math.round((Number(line.commitmentCents) * Number(input.percentageMicro)) / 100_000_000)
          : Math.round((Number(line.commitmentCents) * Number(input.percentageBps ?? 0)) / 10000)
        : Number(input.fixedAmountCents ?? 0),
    );
  }
  const lines: CallLineDraft[] = scoped.map((line, i) => {
    const capped = Math.max(0, Math.min(raws[i] ?? 0, Math.max(0, Number(line.unfundedCommitmentCents))));
    return { ...line, calledCents: capped };
  });

  const payable = lines.filter((l) => l.calledCents > 0);
  if (problems.length === 0 && payable.length === 0) {
    problems.push("This call would not ask any investor for money.");
  }
  const totalCalledCents = payable.reduce((sum, l) => sum + l.calledCents, 0);
  let requestedTotalCents: number | null = null;
  if (input.basis === "fund_total") requestedTotalCents = Math.round(Number(input.totalAmountCents ?? 0));
  if (input.basis === "exact_per_investor") requestedTotalCents = raws.reduce((a, b) => a + (b ?? 0), 0);
  if (input.basis === "fixed_amount_per_investor") {
    requestedTotalCents = Math.round(Number(input.fixedAmountCents ?? 0)) * scoped.length;
    if (input.confirmedAggregateCents == null) {
      problems.push(`Confirm the expected aggregate (${scoped.length} investors x amount per investor) before preparing this call.`);
    } else if (Math.round(Number(input.confirmedAggregateCents)) !== totalCalledCents) {
      problems.push("The confirmed aggregate does not match the investor allocations. Review the preview and confirm again.");
    }
  }
  const varianceCents = requestedTotalCents == null ? 0 : totalCalledCents - requestedTotalCents;
  if (input.basis === "fund_total" && varianceCents !== 0 && problems.length === 0) {
    problems.push("Investor allocations do not add up to the requested fund total (some investors have too little unfunded commitment). Adjust the amount or basis.");
  }
  return {
    lines: payable,
    totalCalledCents,
    requestedTotalCents,
    varianceCents,
    allocationBasis,
    problems,
    nonParticipants,
  };
}

// ------------------------------------------------------------ call fees

export type CallFeeMethod = "fixed" | "percentage" | "pro_rata" | "custom";
export const CALL_FEE_METHOD_LABELS: Record<CallFeeMethod, string> = {
  fixed: "Fixed amount per investor",
  percentage: "Percent of each investor's called amount",
  pro_rata: "One total, split by commitment",
  custom: "Custom amount for each investor",
};
export type CallFeeInput = {
  label: string;
  method: CallFeeMethod;
  /** fixed: cents per investor. */
  fixedCents?: number | null | undefined;
  /** percentage: basis points of called amount (1.25% = 125). */
  percentageBps?: number | null | undefined;
  /** pro_rata: total cents split across participating investors by commitment. */
  totalCents?: number | null | undefined;
  /** custom: investor key -> cents. */
  customCents?: Record<string, number> | null | undefined;
};
export type LineFee = { label: string; method: CallFeeMethod; cents: number };

/**
 * Work out each fee per participating investor, to the cent. Fees are added on
 * top of the capital called. Pro rata uses largest remainder so it sums exactly.
 */
export function computeCallFees(
  lines: { key: string; calledCents: number; commitmentCents: number }[],
  fees: CallFeeInput[],
): { perLine: Record<string, LineFee[]>; feeCentsByLine: Record<string, number>; totalFeesCents: number; problems: string[] } {
  const problems: string[] = [];
  const perLine: Record<string, LineFee[]> = Object.fromEntries(lines.map((l) => [l.key, [] as LineFee[]]));
  for (const fee of fees) {
    const label = fee.label.trim();
    if (!label) problems.push("Give each fee a name.");
    let amounts: number[];
    if (fee.method === "fixed") {
      const c = Math.round(Number(fee.fixedCents ?? 0));
      if (!(c > 0)) problems.push(`Set an amount for "${label || "fee"}".`);
      amounts = lines.map(() => Math.max(0, c));
    } else if (fee.method === "percentage") {
      const bps = Number(fee.percentageBps ?? 0);
      if (!(bps > 0) || bps > 10000) problems.push(`Set a percent between 0 and 100 for "${label || "fee"}".`);
      amounts = lines.map((l) => Math.round((l.calledCents * Math.max(0, bps)) / 10000));
    } else if (fee.method === "pro_rata") {
      const t = Math.round(Number(fee.totalCents ?? 0));
      if (!(t > 0)) problems.push(`Set a total for "${label || "fee"}".`);
      amounts = splitProRata(Math.max(0, t), lines.map((l) => l.commitmentCents));
    } else {
      amounts = lines.map((l) => Math.round(Number(fee.customCents?.[l.key] ?? 0)));
      if (amounts.some((a) => !Number.isInteger(a) || a < 0)) problems.push(`Each "${label || "fee"}" amount must be zero or more.`);
      amounts = amounts.map((a) => Math.max(0, a));
    }
    lines.forEach((l, i) => {
      const cents = amounts[i] ?? 0;
      if (cents > 0) perLine[l.key]!.push({ label, method: fee.method, cents });
    });
  }
  const feeCentsByLine = Object.fromEntries(
    Object.entries(perLine).map(([k, list]) => [k, list.reduce((t, f) => t + f.cents, 0)]),
  );
  const totalFeesCents = Object.values(feeCentsByLine).reduce((a, b) => a + b, 0);
  return { perLine, feeCentsByLine, totalFeesCents, problems };
}

export type CallLineStatus = "outstanding" | "partially_funded" | "satisfied" | "waived" | "cancelled";

/**
 * A call line is only satisfied by authoritative cash. Partial cash stays
 * partial - it never rounds up to satisfied.
 */
export function callLineStatus(input: {
  calledCents: number;
  postedCents: number;
  waived?: boolean;
  cancelled?: boolean;
}): CallLineStatus {
  if (input.cancelled) return "cancelled";
  if (input.waived) return "waived";
  const called = Number(input.calledCents) || 0;
  const posted = Number(input.postedCents) || 0;
  if (called > 0 && posted >= called) return "satisfied";
  if (posted > 0) return "partially_funded";
  return "outstanding";
}

export function callLineSummary(input: {
  commitmentCents: number;
  previouslyContributedCents: number;
  calledCents: number;
  postedCents: number;
}) {
  const commitment = Number(input.commitmentCents) || 0;
  const previously = Number(input.previouslyContributedCents) || 0;
  const called = Number(input.calledCents) || 0;
  const posted = Number(input.postedCents) || 0;
  const contributedToDate = previously + posted;
  return {
    commitmentCents: commitment,
    previouslyContributedCents: previously,
    calledCents: called,
    receivedCents: posted,
    amountDueCents: Math.max(0, called - posted),
    contributedToDateCents: contributedToDate,
    unfundedCommitmentCents: Math.max(0, commitment - contributedToDate),
    status: callLineStatus({ calledCents: called, postedCents: posted }),
  };
}

// -------------------------------------------------- funding instructions

export const INSTRUCTION_STATUSES = [
  "draft",
  "pending_review",
  "released",
  "superseded",
  "revoked",
] as const;
export type InstructionStatus = (typeof INSTRUCTION_STATUSES)[number];

export const INSTRUCTION_TRANSITIONS: Record<InstructionStatus, readonly InstructionStatus[]> = {
  draft: ["pending_review", "revoked"],
  pending_review: ["released", "draft", "revoked"],
  released: ["superseded", "revoked"],
  superseded: [],
  revoked: [],
};

export function instructionTransitionError(from: string, to: InstructionStatus): string | null {
  const allowed = INSTRUCTION_TRANSITIONS[from as InstructionStatus];
  if (!allowed) return `Unknown funding instruction status "${from}".`;
  if (!allowed.includes(to)) return `Funding instructions cannot move from ${from} to ${to}.`;
  return null;
}

/** A stable fingerprint of the money-moving fields only. */
export function instructionFingerprint(details: Record<string, unknown> | null | undefined): string {
  const source = details ?? {};
  const material = [
    "bankName",
    "bank_name",
    "routingNumber",
    "routing_number",
    "accountNumber",
    "account_number",
    "swift",
    "iban",
    "beneficiary",
    "beneficiaryName",
    "beneficiary_name",
    "reference",
    "intermediary",
  ];
  const parts = material
    .map((key) => {
      const value = (source as Record<string, unknown>)[key];
      return value === undefined || value === null ? null : `${key}=${String(value).trim().toLowerCase()}`;
    })
    .filter((p): p is string => p !== null)
    .sort();
  return parts.join("|");
}

/** Changing any money-moving field invalidates an existing release approval. */
export function instructionChangeInvalidatesRelease(
  previous: Record<string, unknown> | null | undefined,
  next: Record<string, unknown> | null | undefined,
): boolean {
  return instructionFingerprint(previous) !== instructionFingerprint(next);
}

/** Investors only ever see the current released version. */
export function investorVisibleInstruction<T extends { releaseStatus: string; effectiveDate?: string | null }>(
  versions: T[],
  asOf?: string,
): T | null {
  const cutoff = asOf ? Date.parse(asOf) : Date.now();
  const released = versions.filter(
    (v) =>
      v.releaseStatus === "released" &&
      (!v.effectiveDate || Date.parse(String(v.effectiveDate)) <= cutoff),
  );
  return released[released.length - 1] ?? null;
}

// ------------------------------------------------------------ cash matching

export const FUNDING_EXCEPTION_KINDS = [
  "exact_match",
  "partial_funding",
  "overfunding",
  "underfunding",
  "duplicate_payment",
  "unidentified_cash",
  "wrong_fund",
  "wrong_bank_account",
  "incorrect_reference",
  "returned_wire",
  "reversed_transaction",
  "currency_discrepancy",
  "fees_deducted",
  "ambiguous_match",
] as const;
export type FundingExceptionKind = (typeof FUNDING_EXCEPTION_KINDS)[number];

export const FUNDING_EXCEPTION_LABELS: Record<FundingExceptionKind, string> = {
  exact_match: "Exact match",
  partial_funding: "Partial funding",
  overfunding: "Overfunding",
  underfunding: "Underfunding",
  duplicate_payment: "Duplicate payment",
  unidentified_cash: "Unidentified cash",
  wrong_fund: "Wrong fund",
  wrong_bank_account: "Wrong bank account",
  incorrect_reference: "Incorrect reference",
  returned_wire: "Returned wire",
  reversed_transaction: "Reversed transaction",
  currency_discrepancy: "Currency discrepancy",
  fees_deducted: "Fees deducted from wire",
  ambiguous_match: "Ambiguous: more than one possible investor",
};

export type IncomingCash = {
  transactionId: string;
  offeringId: string;
  bankAccountRef?: string | null;
  amountCents: number;
  currency?: string | null;
  postedOn: string;
  reference?: string | null;
  description?: string | null;
  providerTransactionId?: string | null;
  direction?: "credit" | "debit" | null;
  reversalOfTransactionId?: string | null;
};

export type FundingCandidate = {
  expectedFundingId: string;
  offeringId: string;
  onboardingId: string | null;
  positionId: string | null;
  investorUserId: string | null;
  investmentProfileId: string | null;
  capitalCallLineId: string | null;
  expectedAmountCents: number;
  receivedAmountCents: number;
  currency: string;
  referenceCode: string;
  bankAccountRef?: string | null;
};

export type MatchProposal = {
  kind: "match" | "exception";
  candidate: FundingCandidate | null;
  confidence: "high" | "medium" | "low" | "unmatched";
  exceptionKind: FundingExceptionKind | null;
  varianceCents: number;
  evidence: string[];
  conflicts: string[];
};

function normalise(text: string | null | undefined) {
  return String(text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * Propose - never decide - a match between incoming cash and an expected
 * funding. Amount alone is deliberately not sufficient evidence: when two
 * investors could plausibly have sent the same money the result is an
 * ambiguity exception for Harmonious, not a guess.
 */
export function proposeFundingMatch(
  cash: IncomingCash,
  candidates: FundingCandidate[],
  options: { alreadyMatchedTransactionIds?: string[]; feeToleranceCents?: number } = {},
): MatchProposal {
  const evidence: string[] = [];
  const conflicts: string[] = [];
  const already = new Set(options.alreadyMatchedTransactionIds ?? []);
  const base = (kind: FundingExceptionKind, conflict: string): MatchProposal => ({
    kind: "exception",
    candidate: null,
    confidence: "unmatched",
    exceptionKind: kind,
    varianceCents: 0,
    evidence,
    conflicts: [...conflicts, conflict],
  });

  if (already.has(cash.transactionId)) {
    return base("duplicate_payment", "This bank transaction has already been applied.");
  }
  if (cash.reversalOfTransactionId) {
    return base("reversed_transaction", "This entry reverses an earlier transaction.");
  }
  if (cash.direction === "debit" || Number(cash.amountCents) < 0) {
    return base("returned_wire", "Money left the account rather than arriving.");
  }

  const inFund = candidates.filter((c) => c.offeringId === cash.offeringId);
  if (candidates.length > 0 && inFund.length === 0) {
    return base("wrong_fund", "The cash arrived in a fund with no matching expected funding.");
  }
  if (inFund.length === 0) {
    return base("unidentified_cash", "No expected funding matches this receipt.");
  }

  const cashCurrency = (cash.currency ?? "USD").toUpperCase();
  const haystack = normalise(`${cash.reference ?? ""} ${cash.description ?? ""}`);
  const referenced = inFund.filter((c) => haystack.includes(normalise(c.referenceCode)));

  let shortlist = referenced;
  if (referenced.length === 1) {
    evidence.push("Funding reference quoted on the wire");
  } else if (referenced.length > 1) {
    return base("ambiguous_match", "More than one expected funding quotes this reference.");
  } else {
    const sameAmount = inFund.filter((c) => c.expectedAmountCents === Number(cash.amountCents));
    if (sameAmount.length === 1) {
      shortlist = sameAmount;
      evidence.push("Amount matches exactly one expected funding");
    } else if (sameAmount.length > 1) {
      return base(
        "ambiguous_match",
        "Two or more investors are expected to send this exact amount, a human must decide.",
      );
    } else {
      return base("incorrect_reference", "No reference and no expected amount matches this receipt.");
    }
  }

  const candidate = shortlist[0]!;
  if (candidate.bankAccountRef && cash.bankAccountRef && candidate.bankAccountRef !== cash.bankAccountRef) {
    return {
      kind: "exception",
      candidate,
      confidence: "low",
      exceptionKind: "wrong_bank_account",
      varianceCents: 0,
      evidence,
      conflicts: ["Cash arrived in a different bank account than the released instructions."],
    };
  }
  if (candidate.currency.toUpperCase() !== cashCurrency) {
    return {
      kind: "exception",
      candidate,
      confidence: "low",
      exceptionKind: "currency_discrepancy",
      varianceCents: 0,
      evidence,
      conflicts: [`Expected ${candidate.currency}, received ${cashCurrency}.`],
    };
  }

  const outstanding = candidate.expectedAmountCents - candidate.receivedAmountCents;
  const variance = Number(cash.amountCents) - outstanding;
  const tolerance = Math.max(0, options.feeToleranceCents ?? 0);

  if (variance === 0) {
    return {
      kind: "match",
      candidate,
      confidence: referenced.length === 1 ? "high" : "medium",
      exceptionKind: "exact_match",
      varianceCents: 0,
      evidence,
      conflicts,
    };
  }
  if (variance < 0) {
    const short = Math.abs(variance);
    const kind: FundingExceptionKind =
      tolerance > 0 && short <= tolerance ? "fees_deducted" : "partial_funding";
    return {
      kind: "exception",
      candidate,
      confidence: "medium",
      exceptionKind: kind,
      varianceCents: variance,
      evidence,
      conflicts: [`Received ${short} cents less than the outstanding amount due.`],
    };
  }
  return {
    kind: "exception",
    candidate,
    confidence: "medium",
    exceptionKind: "overfunding",
    varianceCents: variance,
    evidence,
    conflicts: [`Received ${variance} cents more than the outstanding amount due.`],
  };
}

/** An accepted match still has to describe what happened to the expectation. */
/**
 * Once posted cash covers an expected funding in full, its open shortfall alerts are out of date and
 * close with a recorded reason. Overage, returned-wire and other alerts always stay for a person.
 */
export function shortfallExceptionsToClose(expectedStatus: string, open: { id: string; kind: string }[]): string[] {
  if (expectedStatus !== "received") return [];
  return open.filter((e) => e.kind === "partial_funding").map((e) => e.id);
}

export function expectedFundingStatus(input: {
  expectedAmountCents: number;
  receivedAmountCents: number;
  cancelled?: boolean;
}): "expected" | "partially_received" | "received" | "cancelled" {
  if (input.cancelled) return "cancelled";
  const expected = Number(input.expectedAmountCents) || 0;
  const received = Number(input.receivedAmountCents) || 0;
  if (expected > 0 && received >= expected) return "received";
  if (received > 0) return "partially_received";
  return "expected";
}

/**
 * A self-report is informational. This is the only answer the platform accepts
 * when anyone - investor or manager - claims money has arrived.
 */
export function selfReportEffect(): {
  marksFunded: false;
  marksCashReceived: false;
  marksReconciled: false;
  marksPosted: false;
  recordedAs: "informational_notice";
} {
  return {
    marksFunded: false,
    marksCashReceived: false,
    marksReconciled: false,
    marksPosted: false,
    recordedAs: "informational_notice",
  };
}

// ------------------------------------------------------- closing dashboard

export const CLOSING_BUCKETS = [
  "onboarding_incomplete",
  "compliance_review",
  "subscription_awaiting_review",
  "accepted_not_funded",
  "partially_funded",
  "cash_exception",
  "funded_reconciled",
  "accounting_pending",
  "complete",
] as const;
export type ClosingBucket = (typeof CLOSING_BUCKETS)[number];

export const CLOSING_BUCKET_LABELS: Record<ClosingBucket, string> = {
  onboarding_incomplete: "Onboarding incomplete",
  compliance_review: "Compliance review",
  subscription_awaiting_review: "Subscription awaiting review",
  accepted_not_funded: "Accepted / not funded",
  partially_funded: "Partially funded",
  cash_exception: "Cash exception",
  funded_reconciled: "Funded / reconciled",
  accounting_pending: "Accounting pending",
  complete: "Complete",
};

export function closingBucket(input: {
  stage: FundingLifecycleStage;
  openExceptions: number;
  requirementsComplete: boolean;
  inComplianceReview: boolean;
  calledCents: number;
  confirmedCents: number;
  postedCents: number;
  closedAt?: string | null;
}): ClosingBucket {
  if (input.openExceptions > 0) return "cash_exception";
  if (input.closedAt && isAuthoritativelyFunded({ calledCents: input.calledCents, postedContributionCents: input.postedCents })) {
    return "complete";
  }
  if (!input.requirementsComplete) {
    return input.inComplianceReview ? "compliance_review" : "onboarding_incomplete";
  }
  if (input.stage === "submitted" || input.stage === "harmonious_review") {
    return "subscription_awaiting_review";
  }
  if (input.confirmedCents > 0 && input.postedCents < input.confirmedCents) return "accounting_pending";
  if (isAuthoritativelyFunded({ calledCents: input.calledCents, postedContributionCents: input.postedCents })) {
    return "funded_reconciled";
  }
  if (input.postedCents > 0 || input.confirmedCents > 0) return "partially_funded";
  return "accepted_not_funded";
}

export const MANAGER_BUCKETS = [
  "invited",
  "onboarding",
  "subscription_pending",
  "admitted",
  "funding_pending",
  "partially_funded",
  "funded",
  "needs_information",
] as const;
export type ManagerBucket = (typeof MANAGER_BUCKETS)[number];

export function managerBucket(input: {
  stage: FundingLifecycleStage;
  openManagerExceptions: number;
  calledCents: number;
  postedCents: number;
}): ManagerBucket {
  if (input.openManagerExceptions > 0) return "needs_information";
  if (isAuthoritativelyFunded({ calledCents: input.calledCents, postedContributionCents: input.postedCents })) {
    return "funded";
  }
  if (input.postedCents > 0) return "partially_funded";
  switch (input.stage) {
    case "invited":
      return "invited";
    case "onboarding":
    case "submitted":
      return "onboarding";
    case "harmonious_review":
      return "subscription_pending";
    case "subscription_accepted":
    case "admitted":
      return "admitted";
    default:
      return "funding_pending";
  }
}

const MANAGER_FORBIDDEN_KEYS = [
  "bankTransaction",
  "bankTransactions",
  "bankAccountRef",
  "instructions",
  "fundingInstructions",
  "details",
  "kyc",
  "kycEvidence",
  "aml",
  "taxDocuments",
  "identityPayload",
  "providerPayload",
  "workpapers",
  "evidence",
  "reference",
  "referenceCode",
];

/** Managers get progress, never cash plumbing, evidence or investor documents. */
export function managerSafeFunding<T extends Record<string, any>>(view: T): T {
  const clone: Record<string, any> = Array.isArray(view) ? [...view] : { ...view };
  for (const key of MANAGER_FORBIDDEN_KEYS) delete clone[key];
  for (const [key, value] of Object.entries(clone)) {
    if (value && typeof value === "object") {
      clone[key] = Array.isArray(value)
        ? value.map((v) => (v && typeof v === "object" ? managerSafeFunding(v) : v))
        : managerSafeFunding(value);
    }
  }
  return clone as T;
}

/** Capital-call segregation: the preparer may never review or publish their own call. */
export function capitalCallSegregationError(preparedBy: string | null | undefined, actorId: string, act: "review" | "publish"): string | null {
  if (preparedBy && String(preparedBy) === String(actorId)) return `Maker/checker: the person who prepared a capital call cannot ${act} it.`;
  return null;
}

/**
 * Gate before investor cash is accepted against an expected funding.
 * - Compliance items that block "accept_funds" (e.g. open AML) stop acceptance.
 * - The whole bank amount becomes investor contribution, so it must not exceed what is owed:
 *   there is no overpayment / investor-credit holding account yet, so excess is refused, never absorbed.
 * - A deposit carrying another investor's reference can never be re-pointed silently.
 */
export function fundingAcceptanceError(i: {
  appliedCents: number;
  transactionCents: number;
  outstandingCents: number;
  acceptFundsBlocks: string[];
  conflictingReference?: string | null;
  /** Explicit staff disposition for cash above the obligation; never defaulted. */
  holdExcessAsCredit?: boolean;
}): string | null {
  if (i.acceptFundsBlocks.length) return `Accepting funds is blocked until resolved: ${i.acceptFundsBlocks.join(", ")}.`;
  if (i.conflictingReference) return `This deposit carries another investor's reference (${i.conflictingReference}); it cannot be applied here.`;
  if (i.appliedCents !== i.transactionCents) return "The applied amount must equal the bank deposit; split deposits are not supported.";
  if (i.appliedCents > i.outstandingCents && i.holdExcessAsCredit) return i.outstandingCents > 0 ? null : "Nothing is owed on this obligation; unknown cash cannot become an investor credit here.";
  if (i.appliedCents > i.outstandingCents) return `This deposit exceeds the amount owed by ${((i.appliedCents - i.outstandingCents) / 100).toFixed(2)}. Overpayment detected: choose an explicit disposition (hold as investor credit) or it stays unapplied.`;
  return null;
}

/** Investor credit: excess investor cash is a liability owed to the investor, never capital. */
export const INVESTOR_CREDIT_ACCOUNT_CODE = "2500";
/** Credits above this need a second person before they become available. */
export const LARGE_CREDIT_REVIEW_CENTS = 100_000;

export function splitReceipt(receivedCents: number, outstandingCents: number) {
  const contributionCents = Math.max(0, Math.min(receivedCents, outstandingCents));
  const excessCents = receivedCents - contributionCents;
  return {
    contributionCents,
    excessCents,
    overpaymentDetected: excessCents > 0,
    initialStatus: excessCents > LARGE_CREDIT_REVIEW_CENTS ? ("held_for_review" as const) : ("unapplied" as const),
  };
}

export type CreditDisposition = "refund" | "apply_to_obligation" | "void";
/** Guards every future disposition of an investor credit (refund / apply / void). */
export function creditDispositionError(i: {
  kind: CreditDisposition;
  amountCents: number;
  balanceCents: number;
  creditOfferingId: string;
  creditPositionId: string;
  targetOfferingId: string;
  targetPositionId: string;
  obligationOutstandingCents?: number;
  payoutDestinationVerified?: boolean;
  preparedBy: string;
  approvedBy?: string | null;
  status: string;
}): string | null {
  if (!(i.amountCents > 0)) return "Amount must be positive.";
  if (i.amountCents > i.balanceCents) return "This exceeds the available credit; a credit can never go negative.";
  if (["refunded", "resolved", "voided"].includes(i.status)) return "This credit is already closed.";
  if (i.status === "held_for_review") return "This credit is held for review.";
  if (i.creditOfferingId !== i.targetOfferingId) return "A credit can only be used in the fund that received the cash.";
  if (i.creditPositionId !== i.targetPositionId) return "A credit belongs to one investor and cannot be used for another.";
  if (i.kind === "apply_to_obligation" && !((i.obligationOutstandingCents ?? 0) >= i.amountCents)) return "There is no existing obligation large enough to apply this credit to.";
  if (i.kind === "refund" && !i.payoutDestinationVerified) return "A refund needs a verified payout destination.";
  if (!i.approvedBy || i.approvedBy === i.preparedBy) return "A second person must approve this disposition.";
  return null;
}

/** Calls not yet approved or sent (draft, waiting for manager) may be removed or edited; history is kept. */
export function isRemovableCallStatus(status: string): boolean {
  return status === "draft" || status === "requested";
}
