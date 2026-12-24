// Pure general ledger built from the fund's bookkeeping entries. No I/O.
// Uses the same income, expense and cash rules as the statements, so the two cannot disagree.
import { managementFeeRecipient } from "./management-fee-attribution";
import { feeLabelName } from "./fund-money-names";
import { TRANSFER_CATEGORY, isExpenseCategory } from "@/lib/fund-books-model";

export type LedgerEntry = {
  id: string;
  entry_date: string;
  description: string;
  category: string;
  direction: "in" | "out";
  amount_cents: number;
  bank_transaction_id: string | null;
  voided: boolean;
  void_reason: string | null;
  /** The vendor or fee name saved on the entry's bank line. */
  vendor?: string | null;
};

export type LedgerAccountKind =
  "cash" | "investment" | "contribution" | "distribution" | "income" | "expense";

const KIND_ORDER: LedgerAccountKind[] = [
  "cash",
  "investment",
  "contribution",
  "distribution",
  "income",
  "expense",
];
export const LEDGER_KIND_LABELS: Record<LedgerAccountKind, string> = {
  cash: "Cash",
  investment: "Investments",
  contribution: "Contributions",
  distribution: "Distributions",
  income: "Income",
  expense: "Expenses",
};
/** The direction that makes each kind of account grow. */
const GROWS_WITH: Record<LedgerAccountKind, "in" | "out"> = {
  cash: "in",
  contribution: "in",
  income: "in",
  investment: "out",
  distribution: "out",
  expense: "out",
};

export function ledgerAccountFor(category: string): {
  key: string;
  name: string;
  kind: LedgerAccountKind;
} {
  if (category === "Capital contribution")
    return { key: category, name: "Capital contributions", kind: "contribution" };
  if (category === "Distribution")
    return { key: category, name: "Distributions", kind: "distribution" };
  if (category === "Carried interest")
    return { key: category, name: "Carried interest paid", kind: "distribution" };
  if (category === "Investment purchase" || category === "Investment sale")
    return { key: "investments", name: "Investments (purchases less sales)", kind: "investment" };
  if (isExpenseCategory(category)) return { key: category, name: category, kind: "expense" };
  return { key: category, name: category, kind: "income" };
}

export type LedgerLine = {
  attributedTo?: string | null;
  /** The vendor named on the bank line, when there is one. A label only. */
  vendor?: string | null;
  id: string;
  date: string;
  description: string;
  category: string;
  inCents: number;
  outCents: number;
  balanceCents: number | null;
  bankTransactionId: string | null;
  voided: boolean;
  voidReason: string | null;
};
export type LedgerAccount = {
  key: string;
  name: string;
  kind: LedgerAccountKind;
  openingCents: number;
  inCents: number;
  outCents: number;
  closingCents: number;
  lines: LedgerLine[];
};

/** Accounts for a period. Voided entries are listed for the record and never counted. Transfers are left out, as in the statements. */
export function buildLedger(entries: LedgerEntry[], start: string, end: string, manager?: string | null, feeNames: readonly string[] = []) {
  const accounts = new Map<string, LedgerAccount>();
  const account = (key: string, name: string, kind: LedgerAccountKind) => {
    let a = accounts.get(key);
    if (!a) {
      a = { key, name, kind, openingCents: 0, inCents: 0, outCents: 0, closingCents: 0, lines: [] };
      accounts.set(key, a);
    }
    return a;
  };
  account("cash", "Cash", "cash");
  let transfersLeftOut = 0;
  const sorted = [...entries]
    .filter((e) => e.entry_date <= end)
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.id.localeCompare(b.id));
  for (const e of sorted) {
    if (e.category === TRANSFER_CATEGORY) {
      if (!e.voided && e.entry_date >= start) transfersLeftOut += 1;
      continue;
    }
    const target = ledgerAccountFor(e.category);
    for (const a of [
      account("cash", "Cash", "cash"),
      account(target.key, target.name, target.kind),
    ]) {
      const signed = e.direction === GROWS_WITH[a.kind] ? e.amount_cents : -e.amount_cents;
      if (e.entry_date < start) {
        if (!e.voided) a.openingCents += signed;
        continue;
      }
      if (!e.voided) {
        if (e.direction === "in") a.inCents += e.amount_cents;
        else a.outCents += e.amount_cents;
        a.closingCents += signed;
      }
      a.lines.push({
        id: e.id,
        date: e.entry_date,
        description: e.description,
        category: e.category,
        // A fee name chosen on the line shows here; lines with no choice keep the recorded manager.
        attributedTo: managementFeeRecipient(e.category, feeLabelName(e.vendor, feeNames, manager)),
        vendor: e.category === "Management fee" && feeLabelName(e.vendor, feeNames, null) ? null : e.vendor?.trim() || null,
        inCents: e.direction === "in" ? e.amount_cents : 0,
        outCents: e.direction === "out" ? e.amount_cents : 0,
        balanceCents: e.voided ? null : a.openingCents + a.closingCents,
        bankTransactionId: e.bank_transaction_id,
        voided: e.voided,
        voidReason: e.void_reason,
      });
    }
  }
  const list = [...accounts.values()]
    .map((a) => ({ ...a, closingCents: a.openingCents + a.closingCents }))
    .filter((a) => a.key === "cash" || a.openingCents !== 0 || a.lines.length > 0)
    .sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name),
    );
  // Every entry moves cash and one other account, so cash must equal what came in less what went out.
  const others = list.filter((a) => a.key !== "cash");
  const expectedCash = others.reduce(
    (t, a) => t + (GROWS_WITH[a.kind] === "in" ? a.closingCents : -a.closingCents),
    0,
  );
  const cash = list.find((a) => a.key === "cash")!;
  return {
    accounts: list,
    agrees: cash.closingCents === expectedCash,
    differenceCents: cash.closingCents - expectedCash,
    transfersLeftOut,
  };
}

export const STALE_VALUE_DAYS = 120;

export type BooksWarning = {
  key:
    | "statements_in_review"
    | "unmatched_lines"
    | "unvalued_assets"
    | "stale_values"
    | "cash_difference";
  text: string;
  fix: "statements" | "transactions" | "assets";
};

/** What is unfinished in the books. Warnings only: they never block a draft. */
export function booksStatus(i: {
  statementsInReview: number;
  unmatchedLines: number;
  assets: { valued: boolean; valueDate: string | null }[];
  booksCashAtStatementCents: number | null;
  statementCashCents: number | null;
  statementAsOf: string | null;
  today: string;
}): BooksWarning[] {
  const out: BooksWarning[] = [];
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (i.statementsInReview > 0)
    out.push({
      key: "statements_in_review",
      fix: "statements",
      text: `${plural(i.statementsInReview, "bank statement is", "bank statements are")} still in review.`,
    });
  if (i.unmatchedLines > 0)
    out.push({
      key: "unmatched_lines",
      fix: "transactions",
      text: `${plural(i.unmatchedLines, "bank line is", "bank lines are")} not yet matched to an entry.`,
    });
  const unvalued = i.assets.filter((a) => !a.valued).length;
  if (unvalued > 0)
    out.push({
      key: "unvalued_assets",
      fix: "assets",
      text: `${plural(unvalued, "asset has", "assets have")} no approved value, so cost is used.`,
    });
  const cutoff = new Date(Date.parse(`${i.today}T00:00:00Z`) - STALE_VALUE_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const stale = i.assets.filter(
    (a) => a.valued && a.valueDate != null && a.valueDate < cutoff,
  ).length;
  if (stale > 0)
    out.push({
      key: "stale_values",
      fix: "assets",
      text: `${plural(stale, "asset value is", "asset values are")} older than ${STALE_VALUE_DAYS} days.`,
    });
  if (
    i.statementCashCents != null &&
    i.booksCashAtStatementCents != null &&
    i.statementCashCents !== i.booksCashAtStatementCents
  ) {
    const gap = Math.abs(i.statementCashCents - i.booksCashAtStatementCents) / 100;
    out.push({
      key: "cash_difference",
      fix: "statements",
      text: `Bookkeeping cash differs from the bank statement balance${i.statementAsOf ? ` as of ${i.statementAsOf}` : ""} by $${gap.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
    });
  }
  return out;
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) || /^[=+\-@]/.test(s)
    ? `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
    : s;
};
const dollars = (c: number) => (c / 100).toFixed(2);

/** Spreadsheet of every counted entry, by account, with running balances. */
export function ledgerCsv(accounts: LedgerAccount[]): string {
  const rows: (string | number)[][] = [
    ["Account", "Date", "Description", "Money in", "Money out", "Balance", "Attributed to", "Vendor"],
  ];
  for (const a of accounts) {
    rows.push([a.name, "", "Opening balance", "", "", dollars(a.openingCents), "", ""]);
    for (const l of a.lines.filter((x) => !x.voided))
      rows.push([
        a.name,
        l.date,
        l.description,
        l.inCents ? dollars(l.inCents) : "",
        l.outCents ? dollars(l.outCents) : "",
        dollars(l.balanceCents ?? 0),
        l.attributedTo ?? "",
        l.vendor ?? "",
      ]);
    rows.push([
      a.name,
      "",
      "Closing balance",
      dollars(a.inCents),
      dollars(a.outCents),
      dollars(a.closingCents),
      "",
      "",
    ]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}
