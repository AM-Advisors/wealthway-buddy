import { statementCopyOf } from "@/lib/fund-books-model";

/** Invented statements only. Calls never reach the real backend. */
export function createQaStatements() {
  const base = { status: "parsed", account_mask: "1234", bank_name: "Fictional bank", period_start: "2025-01-01", period_end: "2025-01-31", opening_balance_cents: 0, closing_balance_cents: 1500000, entered_manually: false };
  const line = { line_no: 1, posted_on: "2025-01-15", description: "Fictional investor deposit", amount_cents: 1500000, direction: "in", suggested_category: "Capital contribution", confirmed_category: null, matched_onboarding_id: null, skip: false, applied_tx_id: null };
  return [
    { ...base, id: "qa-applied", file_name: "January original.pdf", status: "applied", lines: [{ ...line, id: "qa-line-a", applied_tx_id: "qa-tx" }] },
    { ...base, id: "qa-copy", file_name: "January copy.pdf", lines: [{ ...line, id: "qa-line-b" }] },
    { ...base, id: "qa-corrected", file_name: "January corrected.pdf", closing_balance_cents: 1600000, lines: [{ ...line, id: "qa-line-c", amount_cents: 1600000 }] },
    { ...base, id: "qa-march", file_name: "March ready.pdf", period_start: "2025-03-01", period_end: "2025-03-31", lines: [{ ...line, id: "qa-line-d", posted_on: "2025-03-15" }] },
  ];
}
export function qaStatementList(rows: ReturnType<typeof createQaStatements>) {
  return rows.map((u) => ({ ...u, copyOf: statementCopyOf(u, rows), investments: [], vendors: [], tie: { known: true, ties: true, gapCents: 0 } }));
}
