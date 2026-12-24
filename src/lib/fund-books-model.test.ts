import { describe, expect, it } from "vitest";
import { balanceTie, buildStatements as bs2, deriveK1Totals, investorBasis, investorDistributions, liabilitiesAt, ruleCategory, statementWireFeeDefaults } from "./fund-books-model";

describe("wire fee recognition", () => {
  it.each(["Wire Fee", "WIRE IN FEE", "wire out fee", "Incoming wire fee", "Outgoing wire transfer fee", "Wire-in fee", "Wire out transfer fee", "WIRE   TRANSFER   FEE", "Harmonious wire fee interest"])("categorizes %s as Wire transfer fee in either direction", (description) => {
    for (const direction of ["in", "out"] as const) expect(ruleCategory(description, direction)).toBe("Wire transfer fee");
  });
  it("uses the source statement's bank even when another name appears in the fee", () => {
    expect(statementWireFeeDefaults("Wire in fee Example Investor One", " Texas Capital Bank ")).toEqual({ category: "Wire transfer fee", vendor: "Texas Capital Bank" });
    expect(statementWireFeeDefaults("Wire out fee", "Customer's Bank")).toEqual({ category: "Wire transfer fee", vendor: "Customer's Bank" });
  });
  it("never guesses an unknown bank", () => expect(statementWireFeeDefaults("Wire Fee", null)).toEqual({ category: "Wire transfer fee", vendor: null }));
  it.each(["WIRE IN EXAMPLE INVESTOR", "OUTGOING WIRE PAYMENT", "Wire transfer", "Software fee"])("does not mistake %s for a wire fee", (description) => {
    expect(statementWireFeeDefaults(description, "Texas Capital Bank")).toBeNull();
  });
});

const e = (entry_date: string, category: string, direction: "in" | "out", amount_cents: number, onboarding_id: string | null = null) => ({ entry_date, category, direction, amount_cents, onboarding_id });

describe("fund books model", () => {
  const rows = [
    e("2025-01-10", "Capital contribution", "in", 100_00, "a"), e("2025-02-10", "Capital contribution", "in", 300_00, "b"),
    e("2025-03-01", "Interest income", "in", 12_00), e("2025-04-01", "Management fee", "out", 5_00), e("2025-05-01", "Dividend income", "in", 7_00),
    e("2025-06-01", "Distribution", "out", 20_00, "b"), e("2024-06-01", "Interest income", "in", 99_00),
  ];
  it("derives K-1 totals for the year only", () => {
    expect(deriveK1Totals(rows, 2025)).toMatchObject({ interest: 12_00, dividends: 7_00, deductions: 5_00, distributions: 20_00 });
  });
  it("bases shares on tagged contributions and keeps distributions per investor", () => {
    expect(investorBasis(rows, 2025).get("b")).toBe(300_00);
    expect(investorDistributions(rows, 2025).get("b")).toBe(20_00);
  });
  it("checks the statement balance tie", () => {
    expect(balanceTie(1000, 1500, [{ amount_cents: 600, direction: "in" }, { amount_cents: 100, direction: "out" }]).ties).toBe(true);
    expect(balanceTie(1000, 1400, [{ amount_cents: 600, direction: "in" }]).gapCents).toBe(-200);
  });
});


it("liabilities reduce partners' capital and drop once settled", () => {
  const ls = [{ amount_cents: 500, incurred_on: "2025-01-10", settled_on: "2025-03-01" }, { amount_cents: 200, incurred_on: "2025-02-01", settled_on: null }];
  expect(liabilitiesAt(ls, "2025-02-15")).toBe(700);
  expect(liabilitiesAt(ls, "2025-03-01")).toBe(200);
  const s = bs2([{ entry_date: "2025-01-05", category: "Capital contribution", direction: "in", amount_cents: 10000 }], "2025-01-01", "2025-12-31", [], 200);
  expect(s.balanceSheet.partnersCapitalCents).toBe(9800);
});

import { statementLineBooksAction } from "./fund-books-model";
import { canTransitionJournal } from "./accounting-model";
describe("statement application never double-books", () => {
  it("a line already linked to a posted bank fee books nothing new", () => {
    expect(statementLineBooksAction({ category: "Bank fees", alreadyBooked: true })).toBe("skip");
    expect(statementLineBooksAction({ category: "Bank fees", alreadyBooked: false })).toBe("ledger");
    expect(statementLineBooksAction({ category: "Transfer (not income)", alreadyBooked: false })).toBe("skip");
  });
  it("drafts can be voided; posted entries cannot", () => {
    expect(canTransitionJournal("draft", "voided")).toBe(true);
    expect(canTransitionJournal("reviewed", "voided")).toBe(true);
    expect(canTransitionJournal("approved", "voided")).toBe(false);
    expect(canTransitionJournal("posted", "voided")).toBe(false);
    expect(canTransitionJournal("voided", "posted")).toBe(false);
  });
});

import { statementCopyOf, type StatementCopyIdentity } from "./fund-books-model";

describe("statement copy warning", () => {
  const applied: StatementCopyIdentity = { id: "original", file_name: "January original.pdf", status: "applied", account_mask: "1234", period_start: "2025-01-01", period_end: "2025-01-31", opening_balance_cents: 0, closing_balance_cents: 1500000 };
  const upload = { ...applied, id: "copy", status: "parsed" };
  it("flags an exact same-account copy", () => {
    expect(statementCopyOf(upload, [applied])).toEqual({ kind: "exact", fileName: applied.file_name });
  });
  it("leaves a different balance available for review", () => {
    expect(statementCopyOf({ ...upload, closing_balance_cents: 1600000 }, [applied])?.kind).toBe("same_period");
  });
  it("does not flag another account", () => {
    expect(statementCopyOf({ ...upload, account_mask: "5678" }, [applied])).toBeNull();
  });
  it("does not flag the applied original itself", () => {
    expect(statementCopyOf(applied, [applied])).toBeNull();
  });
  it("requires both dates", () => {
    expect(statementCopyOf({ ...upload, period_end: null }, [applied])).toBeNull();
  });
  it("does not treat unknown balances or accounts as proof of a copy", () => {
    expect(statementCopyOf({ ...upload, opening_balance_cents: null }, [applied])?.kind).toBe("same_period");
    expect(statementCopyOf({ ...upload, account_mask: null }, [applied])?.kind).toBe("same_period");
  });
  it("prefers an exact match over a same-period warning", () => {
    expect(statementCopyOf(upload, [{ ...applied, closing_balance_cents: 5 }, applied])?.kind).toBe("exact");
  });
  it("ignores unapplied uploads and different periods", () => {
    expect(statementCopyOf(upload, [{ ...applied, status: "parsed" }])).toBeNull();
    expect(statementCopyOf({ ...upload, period_start: "2025-02-01" }, [applied])).toBeNull();
  });
});
