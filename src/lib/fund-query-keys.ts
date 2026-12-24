import type { QueryClient } from "@tanstack/react-query";

/** Refresh every fund screen after any change to a fund fact (details, banking, team, fees, legal name). */
export function invalidateFund(qc: QueryClient, fundId: string) {
  return Promise.all([
    qc.invalidateQueries({ predicate: (q) => (q.queryKey as unknown[]).some((k) => k === fundId || (k && typeof k === "object" && Object.values(k as object).includes(fundId))) }),
    qc.invalidateQueries({ queryKey: ["managed-wire-instructions"] }),
    qc.invalidateQueries({ queryKey: ["staff-funds"] }),
    qc.invalidateQueries({ queryKey: ["fund-setup-list"] }),
  ]);
}

/** Screens that read a fund's bank lines, statements, books and the names used on them. */
export const FUND_MONEY_KEYS = [
  "fund-books", "accounting-summary", "bank-statement-detail", "bank-statements", "bank-suggestions", "bank-completion-matches",
  "bank-assignment-conflicts", "fund-books-figures", "fund-ledger", "fund-money-names", "fund-accounting", "k1-readiness",
] as const;

const keyNamesFund = (key: readonly unknown[], fundId: string) =>
  key.some((k) => k === fundId || (k && typeof k === "object" && Object.values(k as object).includes(fundId)));

export function isFundMoneyKey(key: readonly unknown[], fundId: string) {
  return (FUND_MONEY_KEYS as readonly string[]).includes(String(key[0])) && keyNamesFund(key, fundId);
}

/**
 * Refresh only the money screens after a label or category change on one line.
 * Anything that counts a wire, changes funding or applies a statement still uses invalidateFund.
 */
export function invalidateFundMoney(qc: QueryClient, fundId: string) {
  return qc.invalidateQueries({ predicate: (q) => isFundMoneyKey(q.queryKey, fundId) });
}
