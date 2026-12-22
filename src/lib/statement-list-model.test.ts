import { describe, expect, it } from "vitest";
import {
  filterStatements, lineNeedsAttention, normalizeStatementListOptions, sortStatementLines, sortStatements,
  statementAccountKey, statementDate, statementPage, statementReviewLabel, statementSource, statementSummary,
  STATEMENT_PAGE_SIZE, type StatementLine, type StatementListItem,
} from "./statement-list-model";

const row = (id: string, patch: Partial<StatementListItem> = {}): StatementListItem => ({
  id, file_name: `${id}.pdf`, status: "parsed", account_mask: "1234", bank_name: "Example Bank",
  period_start: "2026-01-01", period_end: "2026-01-31", opening_balance_cents: 0,
  closing_balance_cents: 10000, created_at: "2026-02-01T12:00:00Z", entered_manually: false,
  copyOf: null, tie: { known: true, ties: true, gapCents: 0 }, lineCount: 2, attentionCount: 0, ...patch,
});

describe("statement list filters and sorting", () => {
  const rows = [
    row("b", { file_name: "January original.pdf", status: "applied", period_end: "2026-01-31", closing_balance_cents: 10000 }),
    row("a", { file_name: "January copy.pdf", copyOf: { kind: "exact", fileName: "January original.pdf" } }),
    row("c", { file_name: "March corrected.csv", bank_name: "Second Bank", account_mask: "9999", period_end: "2026-03-31", tie: { known: true, ties: false, gapCents: 500 } }),
    row("d", { file_name: "No period.txt", period_start: null, period_end: null, created_at: "2026-04-02T00:00:00Z", closing_balance_cents: null }),
  ];

  it("searches file names, banks and masked accounts without case sensitivity", () => {
    expect(filterStatements(rows, { query: "second bank" }).map((r) => r.id)).toEqual(["c"]);
    expect(filterStatements(rows, { query: "COPY.PDF" }).map((r) => r.id)).toEqual(["a"]);
    expect(filterStatements(rows, { query: "9999" }).map((r) => r.id)).toEqual(["c"]);
  });

  it("combines review, copy, source, account and date filters", () => {
    expect(filterStatements(rows, { status: "needs_review", copies: "possible", source: "pdf" }).map((r) => r.id)).toEqual(["a"]);
    expect(filterStatements(rows, { status: "balance_mismatch", account: statementAccountKey(rows[2]!), from: "2026-03-01", to: "2026-03-31" }).map((r) => r.id)).toEqual(["c"]);
    expect(filterStatements(rows, { status: "applied", copies: "none" }).map((r) => r.id)).toEqual(["b"]);
  });

  it("uses statement end before upload date and labels missing periods honestly", () => {
    expect(statementDate(rows[0]!)).toBe("2026-01-31");
    expect(statementDate(rows[3]!)).toBe("2026-04-02");
    expect(sortStatements(rows, { sort: "statement_date", direction: "asc" }).map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("sorts names, banks, types, statuses and balances in both directions", () => {
    expect(sortStatements(rows, { sort: "file_name", direction: "asc" }).map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
    expect(sortStatements(rows, { sort: "bank_account", direction: "desc" })[0]?.id).toBe("c");
    expect(sortStatements(rows, { sort: "source", direction: "asc" }).map((r) => r.id)).toEqual(["c", "a", "b", "d"]);
    expect(sortStatements(rows, { sort: "status", direction: "asc" }).map((r) => r.id)).toEqual(["d", "c", "a", "b"]);
    expect(sortStatements(rows, { sort: "closing_balance", direction: "desc" }).at(-1)?.id).toBe("d");
  });

  it("keeps missing values last in either direction and breaks ties by ID", () => {
    const tied = [row("z", { period_end: null, created_at: null }), row("y", { period_end: null, created_at: null }), row("x")];
    expect(sortStatements(tied, { sort: "statement_date", direction: "asc" }).map((r) => r.id)).toEqual(["x", "y", "z"]);
    expect(sortStatements(tied, { sort: "statement_date", direction: "desc" }).map((r) => r.id)).toEqual(["x", "y", "z"]);
  });

  it("identifies manual, PDF, CSV and text sources", () => {
    expect(statementSource(row("manual", { entered_manually: true }))).toBe("manual");
    expect(statementSource(row("pdf"))).toBe("pdf");
    expect(statementSource(row("csv", { file_name: "export.CSV" }))).toBe("csv");
    expect(statementSource(row("text", { file_name: "export.txt" }))).toBe("text");
  });

  it("counts review, mismatches and possible copies across the filtered result", () => {
    expect(statementSummary(rows)).toEqual({ needsReview: 3, balanceMismatches: 1, possibleCopies: 1 });
    expect(statementSummary(filterStatements(rows, { status: "applied" }))).toEqual({ needsReview: 0, balanceMismatches: 0, possibleCopies: 0 });
  });

  it("paginates only after filtering and sorting, with a safe final page", () => {
    const many = Array.from({ length: STATEMENT_PAGE_SIZE + 2 }, (_, index) => row(String(index).padStart(3, "0"), { created_at: `2026-01-${String(index + 1).padStart(2, "0")}T00:00:00Z` }));
    const result = statementPage(many, { page: 2, sort: "created_at", direction: "asc" });
    expect(result.total).toBe(27);
    expect(result.pageCount).toBe(2);
    expect(result.statements.map((r) => r.id)).toEqual(["025", "026"]);
    expect(statementPage(many, { page: 999 }).page).toBe(2);
  });

  it("normalizes unknown URL values and clamps page numbers", () => {
    expect(normalizeStatementListOptions({ sort: "not-a-column", direction: "sideways", page: -4, from: "yesterday" })).toMatchObject({ sort: "created_at", direction: "desc", page: 1, from: undefined });
    expect(statementReviewLabel(rows[1]!)).toBe("Already applied");
    expect(statementReviewLabel(rows[2]!)).toBe("Balance mismatch");
  });
});

describe("statement line focused review", () => {
  const lines: StatementLine[] = [
    { id: "a", line_no: 2, posted_on: "2026-02-02", description: "Wire fee", amount_cents: 2500, direction: "out", confirmed_category: "Wire transfer fee" },
    { id: "b", line_no: 1, posted_on: "2026-01-01", description: "Investor deposit", amount_cents: 100000, direction: "in", confirmed_category: "Capital contribution" },
    { id: "c", line_no: 3, posted_on: "2026-03-01", description: "Unknown", amount_cents: 5000, direction: "out", duplicate_of: "tx" },
  ];

  it("brings unresolved categories, duplicates and unassigned contributions forward", () => {
    expect(lines.filter(lineNeedsAttention).map((line) => line.id)).toEqual(["b", "c"]);
    expect(lineNeedsAttention({ ...lines[1]!, matched_onboarding_id: "investor" })).toBe(false);
    expect(lineNeedsAttention({ ...lines[2]!, skip: true })).toBe(false);
  });

  it("sorts every review field with a stable line-number and ID tie-breaker", () => {
    expect(sortStatementLines(lines, "posted_on", "asc").map((line) => line.id)).toEqual(["b", "a", "c"]);
    expect(sortStatementLines(lines, "description", "desc").map((line) => line.id)).toEqual(["a", "c", "b"]);
    expect(sortStatementLines(lines, "amount", "desc").map((line) => line.id)).toEqual(["b", "c", "a"]);
    expect(sortStatementLines(lines, "category", "asc").map((line) => line.id)).toEqual(["b", "a", "c"]);
    expect(sortStatementLines(lines.map((line) => ({ ...line, assignment_label: line.id === "a" ? "Vendor" : null })), "assignment", "asc").at(-1)?.id).toBe("c");
    expect(sortStatementLines(lines, "status", "asc").map((line) => line.id)).toEqual(["c", "b", "a"]);
  });
});
