import { z } from "zod";
import { balanceTie, type StatementCopyIdentity } from "./fund-books-model";

export const STATEMENT_PAGE_SIZE = 25;
export const STATEMENT_SORTS = ["created_at", "statement_date", "file_name", "bank_account", "source", "status", "closing_balance"] as const;
export const LINE_SORTS = ["posted_on", "description", "category", "amount", "assignment", "status"] as const;

export const statementUrlSearchShape = {
  statementQuery: z.string().optional().catch(undefined),
  statementStatus: z.string().optional().catch(undefined),
  statementCopies: z.string().optional().catch(undefined),
  statementSource: z.string().optional().catch(undefined),
  statementAccount: z.string().optional().catch(undefined),
  statementFrom: z.string().optional().catch(undefined),
  statementTo: z.string().optional().catch(undefined),
  statementSort: z.string().optional().catch(undefined),
  statementDirection: z.string().optional().catch(undefined),
  statementPage: z.number().int().optional().catch(undefined),
  statementOpen: z.string().optional().catch(undefined),
  lineSort: z.string().optional().catch(undefined),
  lineDirection: z.string().optional().catch(undefined),
  lineAttention: z.boolean().optional().catch(undefined),
};

export function statementUrlSearch(search: Record<string, unknown>) {
  return z.object(statementUrlSearchShape).parse(search);
}

export const statementListInputSchema = z.object({
  query: z.string().max(200).optional(),
  status: z.string().max(40).optional(),
  copies: z.string().max(40).optional(),
  source: z.string().max(40).optional(),
  account: z.string().max(240).optional(),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
  sort: z.string().max(40).optional(),
  direction: z.string().max(10).optional(),
  page: z.number().int().optional(),
});

export type StatementListOptions = z.infer<typeof statementListInputSchema>;
export type StatementSort = (typeof STATEMENT_SORTS)[number];
export type LineSort = (typeof LINE_SORTS)[number];
export type SortDirection = "asc" | "desc";
export type StatementTie = ReturnType<typeof balanceTie>;
export type StatementCopy = ReturnType<typeof import("./fund-books-model").statementCopyOf>;

export type StatementListItem = StatementCopyIdentity & {
  created_at: string | null;
  bank_name: string | null;
  entered_manually: boolean | null;
  copyOf: StatementCopy;
  tie: StatementTie;
  lineCount?: number;
  attentionCount?: number;
};

export type StatementLine = {
  id: string;
  line_no: number;
  posted_on: string;
  description: string;
  amount_cents: number | string;
  direction: string;
  suggested_category?: string | null;
  confirmed_category?: string | null;
  matched_onboarding_id?: string | null;
  matched_asset_id?: string | null;
  matched_vendor?: string | null;
  assignment_label?: string | null;
  duplicate_of?: string | null;
  applied_tx_id?: string | null;
  skip?: boolean | null;
  /** Set by the statement reader when this line is, or already exists as, a Bank activity record. */
  activity?: { state: "applied" | "recorded" } | null;
};

const oneOf = <T extends string>(value: string | undefined, values: readonly T[], fallback: T): T =>
  value && values.includes(value as T) ? value as T : fallback;
const isoDate = (value: string | undefined) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;

type NormalizedStatementListOptions = {
  query: string;
  status: "all" | "needs_review" | "applied" | "balance_mismatch" | "already_applied";
  copies: "all" | "possible" | "none";
  source: "all" | "pdf" | "csv" | "text" | "manual";
  account: string | undefined;
  from: string | undefined;
  to: string | undefined;
  sort: StatementSort;
  direction: SortDirection;
  page: number;
};

export function normalizeStatementListOptions(input: StatementListOptions): NormalizedStatementListOptions {
  return {
    query: input.query?.trim() ?? "",
    status: oneOf(input.status, ["all", "needs_review", "applied", "balance_mismatch", "already_applied"] as const, "all"),
    copies: oneOf(input.copies, ["all", "possible", "none"] as const, "all"),
    source: oneOf(input.source, ["all", "pdf", "csv", "text", "manual"] as const, "all"),
    account: input.account || undefined,
    from: isoDate(input.from),
    to: isoDate(input.to),
    sort: oneOf(input.sort, STATEMENT_SORTS, "created_at"),
    direction: oneOf(input.direction, ["asc", "desc"] as const, "desc"),
    page: Math.max(1, Math.min(100_000, Math.floor(input.page ?? 1))),
  };
}

export function statementSource(statement: Pick<StatementListItem, "file_name" | "entered_manually">): "pdf" | "csv" | "text" | "manual" | "other" {
  if (statement.entered_manually) return "manual";
  const extension = statement.file_name.split(".").pop()?.toLowerCase();
  if (extension === "pdf") return "pdf";
  if (extension === "csv") return "csv";
  if (extension === "txt") return "text";
  return "other";
}

export const statementSourceLabel = (statement: Pick<StatementListItem, "file_name" | "entered_manually">) => ({
  pdf: "PDF", csv: "CSV", text: "Text", manual: "Typed by hand", other: "File",
} as const)[statementSource(statement)];

export const statementAccountKey = (statement: Pick<StatementListItem, "bank_name" | "account_mask">) => `${statement.bank_name ?? ""}|${statement.account_mask ?? ""}`;
export const statementAccountLabel = (statement: Pick<StatementListItem, "bank_name" | "account_mask">) =>
  [statement.bank_name || "Bank not read", statement.account_mask ? `••••${statement.account_mask}` : "Account not read"].join(" · ");
export const statementDate = (statement: Pick<StatementListItem, "period_end" | "created_at">) => statement.period_end ?? statement.created_at?.slice(0, 10) ?? null;
export const statementDateSource = (statement: Pick<StatementListItem, "period_end">) => statement.period_end ? "Statement end" : "Uploaded";

export function statementReviewLabel(statement: Pick<StatementListItem, "status" | "copyOf" | "tie">) {
  if (statement.status === "applied") return "Applied";
  if (statement.copyOf?.kind === "exact") return "Already applied";
  if (statement.tie.known && !statement.tie.ties) return "Balance mismatch";
  return "Needs review";
}

function reviewRank(statement: StatementListItem) {
  return ({ "Needs review": 0, "Balance mismatch": 1, "Already applied": 2, Applied: 3 } as const)[statementReviewLabel(statement)];
}

export function filterStatements(rows: StatementListItem[], rawOptions: StatementListOptions) {
  const options = normalizeStatementListOptions(rawOptions);
  const query = options.query.toLowerCase();
  return rows.filter((statement) => {
    if (query && ![statement.file_name, statement.bank_name ?? "", statement.account_mask ?? ""].some((value) => value.toLowerCase().includes(query))) return false;
    if (options.status === "needs_review" && statement.status === "applied") return false;
    if (options.status === "applied" && statement.status !== "applied") return false;
    if (options.status === "balance_mismatch" && !(statement.status !== "applied" && statement.tie.known && !statement.tie.ties)) return false;
    if (options.status === "already_applied" && statement.copyOf?.kind !== "exact") return false;
    if (options.copies === "possible" && !statement.copyOf) return false;
    if (options.copies === "none" && statement.copyOf) return false;
    if (options.source !== "all" && statementSource(statement) !== options.source) return false;
    if (options.account && statementAccountKey(statement) !== options.account) return false;
    const date = statementDate(statement);
    if (options.from && (!date || date < options.from)) return false;
    if (options.to && (!date || date > options.to)) return false;
    return true;
  });
}

function compareValues(left: string | number | null, right: string | number | null, direction: SortDirection) {
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  const result = typeof left === "number" && typeof right === "number"
    ? left - right
    : String(left).localeCompare(String(right), "en", { numeric: true, sensitivity: "base" });
  return direction === "asc" ? result : -result;
}

export function sortStatements(rows: StatementListItem[], rawOptions: StatementListOptions) {
  const options = normalizeStatementListOptions(rawOptions);
  const value = (statement: StatementListItem): string | number | null => {
    switch (options.sort) {
      case "statement_date": return statementDate(statement);
      case "file_name": return statement.file_name;
      case "bank_account": return statementAccountLabel(statement);
      case "source": return statementSourceLabel(statement);
      case "status": return reviewRank(statement);
      case "closing_balance": return statement.closing_balance_cents == null ? null : Number(statement.closing_balance_cents);
      case "created_at": return statement.created_at;
    }
  };
  return [...rows].sort((left, right) => compareValues(value(left), value(right), options.direction) || left.id.localeCompare(right.id));
}

export function statementSummary(rows: StatementListItem[]) {
  return {
    needsReview: rows.filter((row) => row.status !== "applied").length,
    balanceMismatches: rows.filter((row) => row.status !== "applied" && row.tie.known && !row.tie.ties).length,
    possibleCopies: rows.filter((row) => row.copyOf).length,
  };
}

export function statementPage(rows: StatementListItem[], rawOptions: StatementListOptions) {
  const options = normalizeStatementListOptions(rawOptions);
  const filtered = filterStatements(rows, options);
  const sorted = sortStatements(filtered, options);
  const pageCount = Math.max(1, Math.ceil(sorted.length / STATEMENT_PAGE_SIZE));
  const page = Math.min(options.page, pageCount);
  return {
    statements: sorted.slice((page - 1) * STATEMENT_PAGE_SIZE, page * STATEMENT_PAGE_SIZE),
    total: sorted.length,
    page,
    pageCount,
    pageSize: STATEMENT_PAGE_SIZE,
    summary: statementSummary(filtered),
  };
}

export function lineNeedsAttention(line: StatementLine) {
  if (line.applied_tx_id || line.skip) return false;
  // Bank activity already holds this line, so its review there stands.
  if (line.activity?.state === "recorded") return false;
  const category = line.confirmed_category ?? line.suggested_category;
  if (line.duplicate_of || !category) return true;
  return line.direction === "in" && category === "Capital contribution" && !line.matched_onboarding_id;
}

export function lineReviewLabel(line: StatementLine) {
  if (line.applied_tx_id) return "Applied";
  if (line.skip) return "Skipped";
  if (line.activity?.state === "recorded") return "Already in Bank activity";
  if (line.duplicate_of) return "Already in books";
  if (!(line.confirmed_category ?? line.suggested_category)) return "Needs category";
  if (lineNeedsAttention(line)) return "Needs assignment";
  return "Ready";
}

export function sortStatementLines(rows: StatementLine[], rawSort: string | undefined, rawDirection: string | undefined) {
  const sort = oneOf(rawSort, LINE_SORTS, "posted_on");
  const direction = oneOf(rawDirection, ["asc", "desc"] as const, "asc");
  const value = (line: StatementLine): string | number | null => {
    switch (sort) {
      case "posted_on": return line.posted_on || null;
      case "description": return line.description || null;
      case "category": return line.confirmed_category ?? line.suggested_category ?? null;
      case "amount": return Number(line.amount_cents);
      case "assignment": return line.assignment_label ?? line.matched_vendor ?? line.matched_onboarding_id ?? line.matched_asset_id ?? null;
      case "status": return lineReviewLabel(line);
    }
  };
  return [...rows].sort((left, right) => compareValues(value(left), value(right), direction) || left.line_no - right.line_no || left.id.localeCompare(right.id));
}
