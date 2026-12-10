/** Pure rules for cash, cash & shares, and share distributions. No I/O. */

export const DISTRIBUTION_KINDS = ["cash", "cash_and_shares", "shares"] as const;
export type DistributionKind = (typeof DISTRIBUTION_KINDS)[number];
export const DISTRIBUTION_KIND_LABELS: Record<DistributionKind, string> = {
  cash: "Cash",
  cash_and_shares: "Cash & shares",
  shares: "Shares only",
};

/** Standard Harmonious fee for a cash distribution, charged to the fund once per distribution. */
export const CASH_DISTRIBUTION_FEE_CENTS = 250_000;

/** Fee rule: cash is the fixed standard fee (pre-approved); other kinds need an approved custom quote. */
/** Sale total in cents from shares sold and a per-share price (up to 4 decimals). Reference only. */
export function saleTotalCents(shares: number | null | undefined, price: number | null | undefined) {
  if (!shares || !price || shares <= 0 || price <= 0) return null;
  return Math.round(shares * Math.round(price * 10000) / 100);
}

/** Any two of shares, price per share (USD) and proceeds (cents) fill in the third. Price keeps 4 decimals. */
export function completeSaleFigures(f: { shares?: number | null; price?: number | null; proceedsCents?: number | null }) {
  const shares = f.shares && f.shares > 0 ? f.shares : null;
  const price = f.price && f.price > 0 ? f.price : null;
  const proceeds = f.proceedsCents && f.proceedsCents > 0 ? f.proceedsCents : null;
  if (shares && price && !proceeds) return { shares, price, proceedsCents: saleTotalCents(shares, price), derived: "proceeds" as const };
  if (shares && proceeds && !price) return { shares, price: Math.round((proceeds / 100 / shares) * 10000) / 10000, proceedsCents: proceeds, derived: "price" as const };
  if (price && proceeds && !shares) return { shares: Math.round(proceeds / 100 / price), price, proceedsCents: proceeds, derived: "shares" as const };
  return { shares, price, proceedsCents: proceeds, derived: null };
}

export function distributionFee(kind: DistributionKind, quote?: { harmoniousFeeCents?: number | null | undefined; custodianCostCents?: number | null | undefined }) {
  if (kind === "cash") {
    // A typed cash fee replaces the standard one; anything below standard is a quote that needs CEO/CRO approval.
    const typed = quote?.harmoniousFeeCents;
    const h = typed == null ? CASH_DISTRIBUTION_FEE_CENTS : Math.max(0, Math.round(typed));
    return { harmoniousFeeCents: h, custodianCostCents: 0, needsApproval: h < CASH_DISTRIBUTION_FEE_CENTS };
  }
  const h = Math.max(0, Math.round(quote?.harmoniousFeeCents ?? 0));
  const c = Math.max(0, Math.round(quote?.custodianCostCents ?? 0));
  return { harmoniousFeeCents: h, custodianCostCents: c, needsApproval: true };
}

/**
 * Allocate whole shares by weight using largest remainder. Never creates or loses a
 * share: the sum equals totalShares. Ties go to the earlier key for determinism.
 */
export function allocateShares(totalShares: number, weights: { key: string; weight: number }[]) {
  const total = Math.floor(totalShares);
  const sum = weights.reduce((s, w) => s + Math.max(0, w.weight), 0);
  if (total <= 0 || sum <= 0) return { allocations: weights.map((w) => ({ key: w.key, shares: 0 })), unallocated: Math.max(0, total) };
  const raw = weights.map((w, i) => {
    const exact = (Math.max(0, w.weight) / sum) * total;
    return { key: w.key, i, base: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let left = total - raw.reduce((s, r) => s + r.base, 0);
  const order = [...raw].sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const r of order) { if (left <= 0) break; r.base += 1; left -= 1; }
  return { allocations: raw.map((r) => ({ key: r.key, shares: r.base })), unallocated: left };
}

export function validateSetup(input: { kind: DistributionKind; cashCents?: number | null | undefined; shareCount?: number | null | undefined; sharePriceCents?: number | null | undefined; issuer?: string | null | undefined; custodian?: string | null | undefined }): string[] {
  const p: string[] = [];
  if (input.kind !== "shares" && !(Number(input.cashCents) > 0)) p.push("Enter the cash amount to distribute.");
  if (input.kind !== "cash") {
    if (!(Number(input.shareCount) > 0) || !Number.isInteger(Number(input.shareCount))) p.push("Enter a whole number of shares.");
    if (!(Number(input.sharePriceCents) > 0)) p.push("Enter the value per share.");
    if (!input.issuer?.trim()) p.push("Enter the company issuing the shares.");
    if (!input.custodian?.trim()) p.push("Enter the custodian or transfer agent.");
  }
  return p;
}

export const K1_FEE_CENTS = 250_000;
export type DeductionKind = "harmonious_fee" | "k1_fee" | "carry" | "legal" | "other";
export type DeductionItem = { kind: DeductionKind; label: string; amountCents: number; paidOn: string | null; note: string | null };

/** Unpaid deductions (other than computed carry) come out of cash before the split; paid ones are record-only. */
export function poolAfterDeductions(cashCents: number, items: DeductionItem[]) {
  const unpaid = items.filter((i) => i.kind !== "carry" && !i.paidOn).reduce((s, i) => s + Math.max(0, i.amountCents), 0);
  return { unpaidCents: unpaid, poolCents: cashCents - unpaid };
}

/**
 * One limited partner's waterfall for a distribution: 100% to the LP until cumulative
 * distributions equal contributed capital, then the balance splits by carry (e.g. 2000 bps = 20% GP).
 */
export function lpWaterfall(input: { amountCents: number; contributedCents: number; priorDistributedCents: number; carryBps: number }) {
  const amount = Math.max(0, Math.round(input.amountCents));
  const capitalLeft = Math.max(0, input.contributedCents - Math.max(0, input.priorDistributedCents));
  const roc = Math.min(amount, capitalLeft);
  const excess = amount - roc;
  const gp = Math.round((excess * Math.max(0, input.carryBps)) / 10_000);
  return { lpCents: amount - gp, gpCents: gp, returnOfCapitalCents: roc };
}
