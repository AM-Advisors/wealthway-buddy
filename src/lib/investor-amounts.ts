/**
 * Signed, committed and received for one investment, side by side. Pure projection of recorded
 * facts: it never changes an amount, a signed copy or a receipt.
 */
export type InvestorAmountFacts = {
  /** A subscription agreement is signed (on the platform or recorded as signed outside it). */
  signed: boolean;
  /** Amount in the copy signed on the platform, when there is one. */
  snapshotCents: number | null;
  /** The amount that counted when the agreement was signed, from the first commitment change recorded after signing. */
  amountAtSigningCents: number | null;
  /** New amount from the latest signed amount amendment. */
  amendedCents: number | null;
  /** The commitment that counts now. */
  committedCents: number | null;
  receivedCents: number;
};

export type InvestorAmounts = {
  signedCents: number | null;
  committedCents: number | null;
  receivedCents: number;
  /** Committed money not received yet; null without a commitment. */
  remainingCents: number | null;
  /** Committed minus signed; null unless both are known. */
  differenceCents: number | null;
  differs: boolean;
  notFullyReceived: boolean;
  notes: string[];
};

const usd = (cents: number) => `$${(Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export function investorAmounts(f: InvestorAmountFacts): InvestorAmounts {
  const positive = (n: number | null | undefined) => (n != null && Number.isFinite(n) && n > 0 ? n : null);
  const committedCents = positive(f.committedCents);
  const signedCents = !f.signed ? null : positive(f.amendedCents) ?? positive(f.snapshotCents) ?? positive(f.amountAtSigningCents) ?? committedCents;
  const receivedCents = Math.max(0, Number(f.receivedCents) || 0);
  const differenceCents = signedCents != null && committedCents != null ? committedCents - signedCents : null;
  const remainingCents = committedCents == null ? null : Math.max(0, committedCents - receivedCents);
  const notes: string[] = [];
  if (differenceCents) notes.push(`Committed is ${usd(differenceCents)} ${differenceCents > 0 ? "more" : "less"} than signed`);
  if (committedCents != null && receivedCents > committedCents) notes.push(`Received is ${usd(receivedCents - committedCents)} more than committed`);
  return { signedCents, committedCents, receivedCents, remainingCents, differenceCents, differs: Boolean(differenceCents), notFullyReceived: committedCents != null && receivedCents < committedCents, notes };
}

export const AMOUNT_FILTERS = [
  { value: "all", label: "All investors" },
  { value: "differs", label: "Signed and committed differ" },
  { value: "not_received", label: "Not fully received" },
] as const;
export type AmountFilter = (typeof AMOUNT_FILTERS)[number]["value"];
export const amountFilterValue = (value: unknown): AmountFilter => AMOUNT_FILTERS.find((f) => f.value === value)?.value ?? "all";

export function matchesAmountFilter(a: Pick<InvestorAmounts, "differs" | "notFullyReceived">, filter: AmountFilter): boolean {
  return filter === "differs" ? a.differs : filter === "not_received" ? a.notFullyReceived : true;
}

/** Fund totals for the list header. Unknown amounts add nothing and are counted so the total is never read as complete. */
export function amountTotals(rows: Pick<InvestorAmounts, "signedCents" | "committedCents" | "receivedCents">[]) {
  return {
    signedCents: rows.reduce((s, r) => s + (r.signedCents ?? 0), 0),
    committedCents: rows.reduce((s, r) => s + (r.committedCents ?? 0), 0),
    receivedCents: rows.reduce((s, r) => s + r.receivedCents, 0),
    unsigned: rows.filter((r) => r.signedCents == null).length,
  };
}
