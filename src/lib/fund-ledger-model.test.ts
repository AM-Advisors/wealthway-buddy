import { describe, expect, it } from "vitest";
import {
  booksStatus,
  buildLedger,
  ledgerAccountFor,
  ledgerCsv,
  type LedgerEntry,
} from "./fund-ledger-model";
import { buildStatements, cashThrough } from "./fund-books-model";

let n = 0;
const e = (
  date: string,
  category: string,
  direction: "in" | "out",
  dollars: number,
  extra: Partial<LedgerEntry> = {},
): LedgerEntry => ({
  id: `e${String(++n).padStart(3, "0")}`,
  entry_date: date,
  description: category,
  category,
  direction,
  amount_cents: dollars * 100,
  bank_transaction_id: null,
  voided: false,
  void_reason: null,
  ...extra,
});

const entries = [
  e("2026-03-10", "Capital contribution", "in", 500_000),
  e("2026-03-20", "Legal fees", "out", 5_000),
  e("2026-07-02", "Capital contribution", "in", 100_000),
  e("2026-07-05", "Investment purchase", "out", 400_000),
  e("2026-08-01", "Management fee", "out", 10_000),
  e("2026-08-15", "Interest income", "in", 1_200),
  e("2026-09-01", "Distribution", "out", 20_000),
  e("2026-09-02", "Bank fees", "out", 50, { voided: true, void_reason: "Entered twice" }),
  e("2026-09-03", "Transfer (not income)", "in", 9_999),
];

describe("general ledger from bookkeeping", () => {
  const ledger = buildLedger(entries, "2026-07-01", "2026-09-30");
  const acct = (key: string) => ledger.accounts.find((a) => a.key === key)!;

  it("carries earlier entries into the opening balance and period entries into the closing balance", () => {
    expect(acct("cash").openingCents).toBe(495_000_00);
    expect(acct("cash").inCents).toBe(101_200_00);
    expect(acct("cash").outCents).toBe(430_000_00);
    expect(acct("cash").closingCents).toBe(166_200_00);
    expect(acct("Capital contribution").openingCents).toBe(500_000_00);
    expect(acct("Capital contribution").closingCents).toBe(600_000_00);
    expect(acct("Legal fees").closingCents).toBe(5_000_00);
    expect(acct("investments").closingCents).toBe(400_000_00);
  });

  it("agrees with the cash and statement figures used elsewhere", () => {
    expect(ledger.agrees).toBe(true);
    const live = entries.filter((x) => !x.voided);
    expect(acct("cash").closingCents).toBe(cashThrough(live, "2026-09-30"));
    const st = buildStatements(live, "2026-07-01", "2026-09-30", [], 0);
    const sum = (kind: string) =>
      ledger.accounts
        .filter((a) => a.kind === kind)
        .reduce((t, a) => t + a.inCents - a.outCents, 0);
    expect(sum("income")).toBe(st.incomeStatement.incomeCents);
    expect(-sum("expense")).toBe(st.incomeStatement.expensesCents);
  });

  it("lists a voided entry without counting it, and leaves transfers out", () => {
    const fees = acct("Bank fees");
    expect(fees.closingCents).toBe(0);
    expect(fees.lines).toHaveLength(1);
    expect(fees.lines[0]?.voided).toBe(true);
    expect(fees.lines[0]?.balanceCents).toBeNull();
    expect(ledger.transfersLeftOut).toBe(1);
    expect(ledger.accounts.some((a) => a.name.includes("Transfer"))).toBe(false);
  });

  it("keeps a running balance on each line and orders accounts cash first", () => {
    expect(
      acct("cash")
        .lines.filter((l) => !l.voided)
        .map((l) => l.balanceCents),
    ).toEqual([595_000_00, 195_000_00, 185_000_00, 186_200_00, 166_200_00]);
    expect(ledger.accounts[0]?.key).toBe("cash");
    expect(ledgerAccountFor("Carried interest").kind).toBe("distribution");
    expect(ledgerAccountFor("Wire transfer fee").kind).toBe("expense");
  });

  it("exports counted entries only", () => {
    const csv = ledgerCsv(ledger.accounts);
    expect(csv.split("\n")[0]).toBe("Account,Date,Description,Money in,Money out,Balance,Attributed to,Vendor");
    expect(csv).toContain("Cash,2026-09-01,Distribution,,20000.00,166200.00");
    expect(csv).not.toContain("2026-09-02");
  });
});

describe("books status", () => {
  const base = {
    statementsInReview: 0,
    unmatchedLines: 0,
    assets: [],
    booksCashAtStatementCents: null,
    statementCashCents: null,
    statementAsOf: null,
    today: "2026-12-16",
  };
  it("is empty when the books are finished", () => {
    expect(
      booksStatus({
        ...base,
        assets: [{ valued: true, valueDate: "2026-11-30" }],
        booksCashAtStatementCents: 100,
        statementCashCents: 100,
      }),
    ).toEqual([]);
  });
  it("names each unfinished item", () => {
    const keys = booksStatus({
      ...base,
      statementsInReview: 1,
      unmatchedLines: 3,
      assets: [
        { valued: false, valueDate: null },
        { valued: true, valueDate: "2026-06-30" },
      ],
      booksCashAtStatementCents: 100_00,
      statementCashCents: 150_00,
      statementAsOf: "2026-11-30",
    }).map((w) => w.key);
    expect(keys).toEqual([
      "statements_in_review",
      "unmatched_lines",
      "unvalued_assets",
      "stale_values",
      "cash_difference",
    ]);
  });
  it("describes unassigned lines without saying they are missing from the books", () => {
    const warnings = booksStatus({ ...base, unmatchedLines: 3 });
    expect(warnings[0]?.text).toBe("3 bank lines have no Related to assignment.");
  });

  it("treats a value exactly 120 days old as current", () => {
    expect(booksStatus({ ...base, assets: [{ valued: true, valueDate: "2026-08-18" }] })).toEqual(
      [],
    );
    expect(
      booksStatus({ ...base, assets: [{ valued: true, valueDate: "2026-08-17" }] }).map(
        (w) => w.key,
      ),
    ).toEqual(["stale_values"]);
  });
});
