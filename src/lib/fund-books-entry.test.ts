import { describe, expect, it } from "vitest";
import { balanceTie, dedupeKey, fundLineKey, manualLineError, pastDateError, statementLineError, statementLineKeys } from "./fund-books-model";

describe("hand-entered books", () => {
  it("a typed statement ties when opening plus lines equals closing", () => {
    expect(balanceTie(100_000, 125_000, [{ amount_cents: 50_000, direction: "in" }, { amount_cents: 25_000, direction: "out" }]).ties).toBe(true);
    expect(balanceTie(100_000, 125_000, [{ amount_cents: 50_000, direction: "in" }]).gapCents).toBe(-25_000);
  });
  it("the duplicate key matches the same date, amount, direction and description", () => {
    expect(dedupeKey("2026-10-01", 5_000_000, "in", "WIRE Kevin Sykes")).toBe(dedupeKey("2026-10-01", 5_000_000, "in", "wire  kevin sykes"));
    expect(dedupeKey("2026-10-01", 5_000_000, "in", "x")).not.toBe(dedupeKey("2026-10-01", 5_000_000, "out", "x"));
  });
  it("two identical wire fees on the same day save as separate bank lines", () => {
    const fee = { posted_on: "2025-07-30", amount_cents: 2_000, direction: "out", description: "Wire Trsfr Out Fee OUTGOING WIRE FEE" };
    const keys = statementLineKeys("fund-a", [{ id: "l1", line_no: 4, ...fee }, { id: "l2", line_no: 6, ...fee }, { id: "l3", line_no: 5, ...fee, amount_cents: 2_500 }]);
    expect(new Set([...keys.values()].map((k) => k.key)).size).toBe(3);
    expect(keys.get("l1")?.key).not.toBe(keys.get("l2")?.key);
    expect(keys.get("l2")?.legacyKey).toBeNull();
  });
  it("the same statement applied twice produces the same keys, so the repeat is still refused", () => {
    const fee = { posted_on: "2025-07-30", amount_cents: 2_000, direction: "out", description: "OUTGOING WIRE FEE" };
    const first = statementLineKeys("fund-a", [{ id: "a1", line_no: 1, ...fee }, { id: "a2", line_no: 2, ...fee }]);
    const again = statementLineKeys("fund-a", [{ id: "b2", line_no: 2, ...fee }, { id: "b1", line_no: 1, ...fee }]);
    expect([again.get("b1")?.key, again.get("b2")?.key]).toEqual([first.get("a1")?.key, first.get("a2")?.key]);
    expect(first.get("a1")?.legacyKey).toBe(dedupeKey(fee.posted_on, fee.amount_cents, fee.direction, fee.description));
  });
  it("the same fee in two funds never collides", () => {
    const base = dedupeKey("2025-07-30", 2_000, "out", "OUTGOING WIRE FEE");
    expect(fundLineKey("fund-a", base)).not.toBe(fundLineKey("fund-b", base));
  });
  it("a bank-line failure names the statement line and the database reason", () => {
    const message = statementLineError(
      { line_no: 14, posted_on: "2025-07-30", description: "Wire Trsfr Out Fee   OUTGOING WIRE FEE" },
      "bank",
      'new row violates row-level security policy for table "bank_transactions"',
    );
    expect(message).toBe('Couldn\'t record line 14 ("Wire Trsfr Out Fee OUTGOING WIRE FEE" on 2025-07-30) in Banking: new row violates row-level security policy for table "bank_transactions"');
  });
  it("a books-entry failure names the same line and its own database reason", () => {
    const message = statementLineError(
      { line_no: 6, posted_on: "2025-08-01", description: "Management fee" },
      "ledger",
      'invalid input value for enum ledger_category: "Unknown"',
    );
    expect(message).toContain('Couldn\'t record line 6 ("Management fee" on 2025-08-01) in Bookkeeping:');
    expect(message).toContain('invalid input value for enum ledger_category: "Unknown"');
  });
  it("a missing database reason is stated instead of disappearing", () => {
    expect(statementLineError({ line_no: 2, posted_on: "2025-07-30", description: "Wire fee" }, "bank", null)).toContain("The database returned no error description.");
  });
  it("a paid date is required and can't be in the future", () => {
    expect(pastDateError(null, "2026-10-21")).not.toBeNull();
    expect(pastDateError("2026-10-22", "2026-10-21")).toMatch(/future/);
    expect(pastDateError("2026-10-21", "2026-10-21")).toBeNull();
  });
  it("typed lines must fall inside the statement period and be above zero", () => {
    const p = { start: "2026-09-01", end: "2026-09-30" };
    expect(manualLineError({ postedOn: "2026-08-31", description: "x", amountCents: 100, direction: "in" }, p, "2026-10-21")).toMatch(/before/);
    expect(manualLineError({ postedOn: "2026-09-15", description: "x", amountCents: 0, direction: "in" }, p, "2026-10-21")).toMatch(/above zero/);
    expect(manualLineError({ postedOn: "2026-09-15", description: "Wire", amountCents: 100, direction: "out" }, p, "2026-10-21")).toBeNull();
  });
});
