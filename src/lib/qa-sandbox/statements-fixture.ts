import { balanceTie, statementCopyOf } from "@/lib/fund-books-model";
import { lineNeedsAttention, statementAccountKey, statementAccountLabel, statementPage, type StatementListItem, type StatementListOptions, type StatementLine } from "@/lib/statement-list-model";

/** Invented statements only. Calls never reach the real backend. */
export function createQaStatements() {
  const base = { status: "parsed", account_mask: "1234", bank_name: "Fictional bank", period_start: "2025-01-01", period_end: "2025-01-31", opening_balance_cents: 0, closing_balance_cents: 1500000, entered_manually: false, created_at: "2025-02-02T12:00:00Z", offering_id: "11111111-1111-4111-8111-111111111111" };
  const line = { line_no: 1, posted_on: "2025-01-15", description: "Fictional investor deposit", amount_cents: 1500000, direction: "in", suggested_category: "Capital contribution", confirmed_category: null, matched_onboarding_id: null, matched_asset_id: null, matched_vendor: null, duplicate_of: null, skip: false, applied_tx_id: null };
  const marchLines = [
    { ...line, id: "qa-line-d", line_no: 1, posted_on: "2025-03-15" },
    { ...line, id: "qa-line-e", line_no: 2, posted_on: "2025-03-16", description: "Fictional wire fee", amount_cents: 2500, direction: "out", suggested_category: "Wire transfer fee", matched_vendor: "Fictional bank" },
    { ...line, id: "qa-line-f", line_no: 3, posted_on: "2025-03-17", description: "Unclassified duplicate", amount_cents: 5000, direction: "out", suggested_category: null, duplicate_of: "qa-existing" },
  ];
  const special = [
    { ...base, id: "qa-applied", file_name: "January original.pdf", status: "applied", lines: [{ ...line, id: "qa-line-a", applied_tx_id: "qa-tx" }] },
    { ...base, id: "qa-copy", file_name: "January copy.pdf", created_at: "2025-02-03T12:00:00Z", lines: [{ ...line, id: "qa-line-b" }] },
    { ...base, id: "qa-corrected", file_name: "January corrected.pdf", created_at: "2025-02-04T12:00:00Z", closing_balance_cents: 1700000, lines: [{ ...line, id: "qa-line-c", amount_cents: 1600000 }] },
    { ...base, id: "qa-march", file_name: "March ready.pdf", created_at: "2025-04-01T12:00:00Z", period_start: "2025-03-01", period_end: "2025-03-31", opening_balance_cents: 100000, closing_balance_cents: 1592500, lines: marchLines },
  ];
  const fillers = Array.from({ length: 23 }, (_, index) => {
    const number = index + 1;
    const month = (index % 12) + 1;
    const extension = index % 4 === 1 ? "csv" : index % 4 === 2 ? "txt" : "pdf";
    const manual = index % 4 === 3;
    const applied = index % 3 === 0;
    return {
      ...base,
      id: `qa-history-${number}`,
      file_name: manual ? `Hand entered ${number}` : `History ${number}.${extension}`,
      status: applied ? "applied" : "parsed",
      bank_name: number % 2 ? "Fictional bank" : "Second fictional bank",
      account_mask: number % 2 ? "1234" : "9999",
      entered_manually: manual,
      period_start: `2024-${String(month).padStart(2, "0")}-01`,
      period_end: `2024-${String(month).padStart(2, "0")}-28`,
      created_at: `2024-${String(month).padStart(2, "0")}-28T12:00:00Z`,
      lines: [{ ...line, id: `qa-history-line-${number}`, posted_on: `2024-${String(month).padStart(2, "0")}-15`, description: `Fictional history deposit ${number}`, applied_tx_id: applied ? `qa-history-tx-${number}` : null }],
    };
  });
  return [...special, ...fillers];
}

function listItem(upload: ReturnType<typeof createQaStatements>[number], rows: ReturnType<typeof createQaStatements>): StatementListItem {
  const lines = upload.lines as StatementLine[];
  return {
    ...upload,
    copyOf: statementCopyOf(upload, rows),
    tie: balanceTie(upload.opening_balance_cents, upload.closing_balance_cents, upload.lines),
    lineCount: upload.lines.length,
    attentionCount: lines.filter(lineNeedsAttention).length,
  };
}

export function qaStatementList(rows: ReturnType<typeof createQaStatements>, options: StatementListOptions = {}) {
  const items = rows.map((row) => listItem(row, rows));
  const accounts = [...new Map(items.map((row) => [statementAccountKey(row), { value: statementAccountKey(row), label: statementAccountLabel(row) }])).values()]
    .sort((left, right) => left.label.localeCompare(right.label));
  return { ...statementPage(items, options), accounts };
}

export function qaStatementDetail(rows: ReturnType<typeof createQaStatements>, uploadId: string) {
  const upload = rows.find((row) => row.id === uploadId);
  if (!upload) throw new Error("Statement not found.");
  return {
    ...upload,
    copyOf: statementCopyOf(upload, rows),
    investments: [],
    vendors: ["Fictional bank"],
    tie: balanceTie(upload.opening_balance_cents, upload.closing_balance_cents, upload.lines),
  };
}
