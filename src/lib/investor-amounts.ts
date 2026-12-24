/**
 * Signed, committed and received for one investment, side by side. Pure projection of recorded
 * facts: it never changes an amount, a signed copy or a receipt.
 */
export type CommittedSource = "investor" | "harmonious" | "fund_manager" | "documents";

export type InvestorAmountFacts = {
  /** A subscription agreement is signed (on the platform or recorded as signed outside it). */
  signed: boolean;
  /** Amount in the copy signed on the platform, when there is one. */
  snapshotCents: number | null;
  /** Amount recorded from the investor's signed agreement on file. */
  agreementCents?: number | null;
  /** New amount from the latest signed amount amendment. */
  amendedCents: number | null;
  /** The commitment that counts now. */
  committedCents: number | null;
  /** How this investment was entered (the investment's entry source). */
  entrySource?: string | null;
  /** Everything recorded as received, proven or not. */
  receivedCents: number;
  /** Money a counted bank wire proves. Left out, the recorded amount is treated as proven. */
  provenCents?: number | null;
};

export type InvestorAmounts = {
  /** From fund documents only: a signed amendment, the copy signed here, or the amount recorded from the signed agreement. */
  signedCents: number | null;
  /** Signed, but the amount in the agreement has not been recorded yet. */
  signedMissing: boolean;
  committedCents: number | null;
  committedSource: CommittedSource | null;
  /** Money proven by counted bank wires. */
  receivedCents: number;
  /** Recorded earlier with no bank wire behind it yet. Never part of Received. */
  unprovenCents: number;
  /** Committed money not recorded as received in any way; null without a commitment. */
  remainingCents: number | null;
  /** Committed minus signed; null unless both are known. */
  differenceCents: number | null;
  differs: boolean;
  notFullyReceived: boolean;
  notes: string[];
};

const usd = (cents: number) => `$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export const COMMITTED_SOURCE_LABEL: Record<CommittedSource, string> = {
  investor: "Entered by the investor",
  harmonious: "Entered by Harmonious",
  fund_manager: "Entered by the fund manager",
  documents: "From fund documents",
};

function sourceOf(entry: string | null | undefined): CommittedSource | null {
  if (entry === "investor") return "investor";
  if (entry === "fund_manager") return "fund_manager";
  if (entry === "document") return "documents";
  return entry === "harmonious" || entry === "staff" || entry === "bulk" ? "harmonious" : null;
}

export function investorAmounts(f: InvestorAmountFacts): InvestorAmounts {
  const positive = (n: number | null | undefined) => (n != null && Number.isFinite(n) && n > 0 ? n : null);
  const agreementCents = positive(f.agreementCents);
  // Signed for never borrows the commitment: it is what the documents say, or it is not recorded yet.
  const signedCents = !f.signed ? null : positive(f.amendedCents) ?? positive(f.snapshotCents) ?? agreementCents;
  const entered = positive(f.committedCents);
  // An investor onboarded elsewhere with nothing entered takes the commitment from their fund documents.
  const committedCents = entered ?? (f.signed ? signedCents : null);
  const committedSource = committedCents == null ? null : entered == null ? "documents" : sourceOf(f.entrySource);
  const recordedCents = Math.max(0, Number(f.receivedCents) || 0);
  const receivedCents = f.provenCents == null ? recordedCents : Math.min(recordedCents, Math.max(0, Number(f.provenCents) || 0));
  const unprovenCents = recordedCents - receivedCents;
  const differenceCents = signedCents != null && committedCents != null ? committedCents - signedCents : null;
  const remainingCents = committedCents == null ? null : Math.max(0, committedCents - recordedCents);
  const notes: string[] = [];
  if (differenceCents) notes.push(`Committed is ${usd(differenceCents)} ${differenceCents > 0 ? "more" : "less"} than signed`);
  if (committedCents != null && recordedCents > committedCents) notes.push(`Received is ${usd(recordedCents - committedCents)} more than committed`);
  return { signedCents, signedMissing: f.signed && signedCents == null, committedCents, committedSource, receivedCents, unprovenCents, remainingCents, differenceCents, differs: Boolean(differenceCents), notFullyReceived: committedCents != null && recordedCents < committedCents, notes };
}

export const AMOUNT_FILTERS = [
  { value: "all", label: "All investors" },
  { value: "differs", label: "Signed and committed differ" },
  { value: "not_received", label: "Not fully received" },
  { value: "unproven", label: "Not proven by bank" },
  { value: "signed_missing", label: "Agreement amount not recorded" },
] as const;
export type AmountFilter = (typeof AMOUNT_FILTERS)[number]["value"];
export const amountFilterValue = (value: unknown): AmountFilter => AMOUNT_FILTERS.find((f) => f.value === value)?.value ?? "all";

export function matchesAmountFilter(a: Pick<InvestorAmounts, "differs" | "notFullyReceived" | "unprovenCents" | "signedMissing">, filter: AmountFilter): boolean {
  return filter === "differs" ? a.differs : filter === "not_received" ? a.notFullyReceived : filter === "unproven" ? a.unprovenCents > 0 : filter === "signed_missing" ? a.signedMissing : true;
}

/** Fund totals for the list header. Unknown amounts add nothing and are counted so the total is never read as complete. */
export function amountTotals(rows: Pick<InvestorAmounts, "signedCents" | "signedMissing" | "committedCents" | "receivedCents" | "unprovenCents">[]) {
  return {
    signedCents: rows.reduce((s, r) => s + (r.signedCents ?? 0), 0),
    committedCents: rows.reduce((s, r) => s + (r.committedCents ?? 0), 0),
    receivedCents: rows.reduce((s, r) => s + r.receivedCents, 0),
    unprovenCents: rows.reduce((s, r) => s + r.unprovenCents, 0),
    unsigned: rows.filter((r) => r.signedCents == null && !r.signedMissing).length,
    signedMissing: rows.filter((r) => r.signedMissing).length,
  };
}

/** What stops an agreement amount from being recorded; null when it may be saved. */
export function agreementAmountProblem(input: { signed: boolean; amountCents: number; foundIn: string; reason: string; previousCents: number | null }): string | null {
  if (!input.signed) return "This investor has no signed subscription agreement on file yet. Add the signed copy first.";
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) return "Enter the amount written in the signed agreement.";
  if (input.foundIn.trim().length < 2) return "Say where the amount appears in the agreement, for example the page.";
  if (input.previousCents != null && input.previousCents === input.amountCents) return "That is already the recorded agreement amount.";
  if (input.previousCents != null && input.reason.trim().length < 3) return "Give a reason for the correction.";
  return null;
}
