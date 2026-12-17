import { describe, expect, it } from "vitest";
import { buildLedger, type LedgerEntry } from "./fund-ledger-model";
import {
  ALL_TIME_START,
  codeCheckError,
  filterLedgerLines,
  groupLedger,
  isAllTime,
  outsideLinkError,
  periodLabel,
  priorPeriod,
  redactLedgerForAudience,
  seesFullLedger,
  shareOpenError,
  shareRequestError,
  snapshotForAudience,
  statementMoney,
  statementView,
  type FinancialSnapshot,
} from "./fund-statements-model";

const e = (
  id: string,
  date: string,
  category: string,
  direction: "in" | "out",
  dollars: number,
  description = "",
  voided = false,
): LedgerEntry => ({
  id,
  entry_date: date,
  description,
  category,
  direction,
  amount_cents: dollars * 100,
  bank_transaction_id: "bank-" + id,
  voided,
  void_reason: voided ? "Wrong investor: Jane Roe" : null,
});
const entries: LedgerEntry[] = [
  e("1", "2025-03-01", "Capital contribution", "in", 1000, "WIRE FROM JANE ROE TRUST"),
  e("2", "2025-06-01", "Legal fees", "out", 100, "Smith LLP invoice 12"),
  e("3", "2026-02-01", "Capital contribution", "in", 500, "WIRE FROM JOHN DOE"),
  e("4", "2026-03-01", "Legal fees", "out", 40, "Smith LLP invoice 19"),
  e("5", "2026-04-01", "Interest income", "in", 10, "Bank interest"),
  e("6", "2026-05-01", "Distribution", "out", 200, "WIRE TO JANE ROE TRUST"),
  e("7", "2026-05-02", "Capital contribution", "in", 99, "WIRE FROM MARY MAJOR", true),
];

describe("comparison period", () => {
  it("compares a full year with the year before", () => {
    expect(priorPeriod("2026-01-01", "2026-12-31")).toEqual({
      start: "2025-01-01",
      end: "2025-12-31",
    });
  });
  it("compares a quarter with the quarter before", () => {
    expect(priorPeriod("2026-04-01", "2026-06-30")).toEqual({
      start: "2026-01-01",
      end: "2026-03-31",
    });
    expect(priorPeriod("2026-01-01", "2026-03-31")).toEqual({
      start: "2025-10-01",
      end: "2025-12-31",
    });
  });
  it("otherwise uses the same number of days just before", () => {
    expect(priorPeriod("2026-04-10", "2026-04-19")).toEqual({
      start: "2026-03-31",
      end: "2026-04-09",
    });
  });
});

describe("all time", () => {
  it("has no earlier period to compare with", () => {
    expect(isAllTime(ALL_TIME_START)).toBe(true);
    expect(isAllTime("2026-01-01")).toBe(false);
    expect(priorPeriod(ALL_TIME_START, "2026-12-17")).toBeNull();
  });
  it("writes the period as All time", () => {
    expect(periodLabel(ALL_TIME_START, "2026-12-17")).toBe("All time");
    expect(periodLabel("2026-01-01", "2026-12-31")).toBe("Jan 1, 2026 to Dec 31, 2026");
  });
  it("leaves every comparison cell blank for an all-time statement", () => {
    const v = statementView({
      entries: entries.filter((x) => !x.voided),
      start: ALL_TIME_START,
      end: "2026-12-17",
      assets: [{ costCents: 0, valueCents: 0 }],
      liabilitiesCents: 0,
      priorLiabilitiesCents: 0,
    });
    expect(v.prior).toBeNull();
    expect(v.balanceSheet.every((r) => r.priorCents === null)).toBe(true);
    expect(v.incomeStatement.every((r) => r.priorCents === null)).toBe(true);
    expect(v.changesInCapital.every((r) => r.priorCents === null)).toBe(true);
    expect(v.incomeStatement.find((r) => r.key === "expense:Legal fees")!.cents).toBe(14000);
  });
  it("starts an all-time ledger with no opening balance", () => {
    const { accounts } = buildLedger(entries, ALL_TIME_START, "2026-12-17");
    const cash = accounts.find((a) => a.key === "cash")!;
    expect(cash.openingCents).toBe(0);
    expect(cash.closingCents).toBe(117000);
  });
});

describe("statement layout", () => {
  const v = statementView({
    entries: entries.filter((x) => !x.voided),
    start: "2026-01-01",
    end: "2026-12-31",
    assets: [{ costCents: 0, valueCents: 0 }],
    liabilitiesCents: 0,
    priorLiabilitiesCents: 0,
  });
  const find = (rows: typeof v.incomeStatement, key: string) => rows.find((r) => r.key === key)!;
  it("breaks income and expenses out by category with the earlier period beside them", () => {
    expect(find(v.incomeStatement, "expense:Legal fees")).toMatchObject({
      cents: 4000,
      priorCents: 10000,
      category: "Legal fees",
    });
    expect(find(v.incomeStatement, "income:Interest income")).toMatchObject({
      cents: 1000,
      priorCents: 0,
    });
    expect(find(v.incomeStatement, "net_income")).toMatchObject({
      cents: -3000,
      priorCents: -10000,
    });
  });
  it("totals agree with the lines above them", () => {
    const expenseLines = v.incomeStatement
      .filter((r) => r.key.startsWith("expense:"))
      .reduce((t, r) => t + (r.cents ?? 0), 0);
    expect(find(v.incomeStatement, "expenses_total").cents).toBe(expenseLines);
    expect(find(v.balanceSheet, "cash").cents).toBe(117000);
    expect(find(v.changesInCapital, "closing").cents).toBe(117000);
    expect(v.capitalDifferenceCents).toBe(0);
  });
  it("never invents an earlier investment value", () => {
    expect(find(v.balanceSheet, "investments").priorCents).toBeNull();
    expect(find(v.balanceSheet, "partners_capital").priorCents).toBeNull();
  });
  it("shows negatives in parentheses", () => {
    expect(statementMoney(-123456)).toBe("($1,234.56)");
    expect(statementMoney(5)).toBe("$0.05");
    expect(statementMoney(null)).toBe("");
  });
});

describe("ledger grouping and search", () => {
  const { accounts } = buildLedger(entries, "2026-01-01", "2026-12-31");
  it("groups accounts under headings with subtotals", () => {
    const groups = groupLedger(accounts);
    expect(groups.map((g) => g.label)).toEqual(["Assets", "Capital", "Income", "Expenses"]);
    expect(groups.find((g) => g.key === "expenses")!.outCents).toBe(4000);
  });
  it("finds entries by words or amount and hides corrections unless asked", () => {
    const cash = accounts.find((a) => a.key === "cash")!;
    expect(filterLedgerLines(cash.lines, "smith", false).map((l) => l.id)).toEqual(["4"]);
    expect(filterLedgerLines(cash.lines, "200", false).map((l) => l.id)).toEqual(["6"]);
    expect(filterLedgerLines(cash.lines, "", false).some((l) => l.voided)).toBe(false);
    expect(filterLedgerLines(cash.lines, "", true).some((l) => l.voided)).toBe(true);
  });
});

describe("what investors and outsiders may read", () => {
  const { accounts, agrees, differenceCents } = buildLedger(entries, "2026-01-01", "2026-12-31");
  const snapshot: FinancialSnapshot = {
    version: 1,
    fundName: "Fund",
    start: "2026-01-01",
    end: "2026-12-31",
    preparedAt: "2026-12-31T00:00:00Z",
    statements: null,
    ledger: {
      accounts,
      agrees,
      differenceCents,
      register: {
        assets: [],
        liabilities: [],
        investmentsCostCents: 0,
        investmentsValueCents: 0,
        changeInValueCents: 0,
        liabilitiesCents: 0,
        netAssetsCents: 0,
        purchasesVsAssetListCents: 0,
      },
    },
  };
  it("removes bank text from contributions and distributions, and every correction", () => {
    const text = JSON.stringify(redactLedgerForAudience(accounts));
    for (const name of ["JANE ROE", "JOHN DOE", "MARY MAJOR", "Jane Roe", "bank-"])
      expect(text).not.toContain(name);
    expect(text).toContain("Smith LLP invoice 19");
  });
  it("keeps every amount and balance", () => {
    const redacted = redactLedgerForAudience(accounts);
    expect(redacted.map((a) => [a.key, a.closingCents])).toEqual(
      accounts.map((a) => [a.key, a.closingCents]),
    );
    expect(
      redacted
        .find((a) => a.key === "Capital contribution")!
        .lines.map((l) => [l.description, l.inCents]),
    ).toEqual([["Capital contribution", 50000]]);
  });
  it("gives the full ledger only to staff, fund managers and auditors", () => {
    expect([
      seesFullLedger("staff"),
      seesFullLedger("manager"),
      seesFullLedger("auditor"),
      seesFullLedger("investor"),
      seesFullLedger("outside"),
    ]).toEqual([true, true, true, false, false]);
    expect(JSON.stringify(snapshotForAudience(snapshot, "auditor"))).toContain("JOHN DOE");
    expect(JSON.stringify(snapshotForAudience(snapshot, "investor"))).not.toContain("JOHN DOE");
    expect(JSON.stringify(snapshotForAudience(snapshot, "outside"))).not.toContain("JOHN DOE");
  });
});

describe("share rules", () => {
  const base = {
    includeStatements: true,
    includeLedger: false,
    start: "2026-01-01",
    end: "2026-06-30",
    audiences: ["investor"],
    outsideEmails: [] as string[],
    today: "2026-07-01",
  };
  it("needs something to share, a real period and someone to share with", () => {
    expect(shareRequestError(base)).toBeNull();
    expect(shareRequestError({ ...base, includeStatements: false })).toMatch(
      /Choose what to share/,
    );
    expect(shareRequestError({ ...base, end: "2025-12-31" })).toMatch(/on or after/);
    expect(shareRequestError({ ...base, end: "2026-08-01" })).toMatch(/future/);
    expect(shareRequestError({ ...base, audiences: [] })).toMatch(/who to share/);
    expect(shareRequestError({ ...base, audiences: [], outsideEmails: ["not-an-email"] })).toMatch(
      /email address/,
    );
  });
  it("opens only an approved, current copy", () => {
    expect(shareOpenError("approved")).toBeNull();
    expect(shareOpenError("pending")).toMatch(/not been approved/);
    expect(shareOpenError("stopped")).toMatch(/stopped/);
    expect(shareOpenError("replaced")).toMatch(/replaced/);
  });
  it("outside links expire, can be turned off and limit code tries", () => {
    const now = "2026-07-01T00:00:00.000Z";
    expect(
      outsideLinkError({ revokedAt: null, expiresAt: "2026-07-02T00:00:00.000Z", now }),
    ).toBeNull();
    expect(
      outsideLinkError({ revokedAt: null, expiresAt: "2026-06-30T00:00:00.000Z", now }),
    ).toMatch(/expired/);
    expect(
      outsideLinkError({ revokedAt: now, expiresAt: "2026-07-02T00:00:00.000Z", now }),
    ).toMatch(/turned off/);
    expect(
      codeCheckError({ codeExpiresAt: "2026-07-01T00:05:00.000Z", attempts: 0, now }),
    ).toBeNull();
    expect(codeCheckError({ codeExpiresAt: "2026-07-01T00:05:00.000Z", attempts: 5, now })).toMatch(
      /Too many/,
    );
    expect(codeCheckError({ codeExpiresAt: "2026-06-30T23:59:00.000Z", attempts: 0, now })).toMatch(
      /expired/,
    );
    expect(codeCheckError({ codeExpiresAt: null, attempts: 0, now })).toMatch(/Ask for a code/);
  });
});
