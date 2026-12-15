/** How the money received compares with the amount expected, in words staff can act on. Display only. */
export type FundingGap = { kind: "none" | "short" | "exact" | "over"; cents: number; label: string };

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US")}`;

export function fundingGap(receivedCents: number | null | undefined, expectedCents: number | null | undefined): FundingGap {
  const received = Number(receivedCents ?? 0);
  const expected = Number(expectedCents ?? 0);
  if (received <= 0) return { kind: "none", cents: expected, label: "No money received yet" };
  if (expected <= 0) return { kind: "over", cents: received, label: "Money received, no commitment recorded" };
  if (received === expected) return { kind: "exact", cents: 0, label: "Funds reconciled" };
  return received < expected
    ? { kind: "short", cents: expected - received, label: `${usd(expected - received)} still to come` }
    : { kind: "over", cents: received - expected, label: `${usd(received - expected)} more than the commitment` };
}
