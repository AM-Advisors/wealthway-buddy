import { describe, expect, it } from "vitest";
import { patchRows, restoreRows, withBankCategory, withBankRelated, withBankVendor, withStatementLine } from "./money-optimistic";
import { isFundMoneyKey } from "./fund-query-keys";

const rows = [
  { id: "a", books: null, tag: null },
  { id: "b", books: { category: "Legal" }, tag: { onboarding_id: "inv-1", vendor_name: null, asset_label: null } },
  { id: "c", books: null, tag: { vendor_name: "Old Vendor" } },
];

describe("showing a picked value before the save returns", () => {
  it("changes only the chosen line and remembers what it was", () => {
    const r = patchRows(rows, ["a"], (row) => withBankCategory(row, "Bank fees"));
    expect(r.next[0]?.books).toEqual({ category: "Bank fees" });
    expect(r.next[1]).toBe(rows[1]);
    expect(r.previous).toEqual([rows[0]]);
  });

  it("puts a refused line back without undoing another line saved meanwhile", () => {
    const first = patchRows(rows, ["a"], (row) => withBankCategory(row, "Bank fees"));
    const second = patchRows(first.next, ["c"], (row) => withBankRelated(row, { vendor: "New Vendor" }));
    const back = restoreRows(second.next, first.previous);
    expect(back[0]).toBe(rows[0]);
    expect(back[2]?.tag).toMatchObject({ vendor_name: "New Vendor" });
  });

  it("keeps one Related to choice per line", () => {
    const next = withBankRelated(rows[1]!, { vendor: "Acme Bank" });
    expect(next.tag).toMatchObject({ onboarding_id: null, asset_label: null, vendor_name: "Acme Bank" });
  });

  it("leaves investor lines alone in a bulk vendor preview", () => {
    expect(withBankVendor(rows[1]!, "Acme Bank")).toBe(rows[1]);
    expect(withBankVendor(rows[2]!, "Acme Bank").tag).toMatchObject({ vendor_name: "Acme Bank" });
  });

  it("previews a statement line's assignment only when the assignment changed", () => {
    const line = { id: "l", confirmed_category: null, matched_vendor: "Old", matched_onboarding_id: null, skip: false };
    expect(withStatementLine(line, { category: "Legal", vendor: null, onboardingId: null, skip: true })).toMatchObject({ confirmed_category: "Legal", matched_vendor: "Old", skip: true });
    expect(withStatementLine(line, { category: null, assignmentChanged: true, onboardingId: "inv-1", vendor: null })).toMatchObject({ matched_vendor: null, matched_onboarding_id: "inv-1" });
  });
});

describe("reloading only the money screens", () => {
  it("matches this fund's money lists", () => {
    expect(isFundMoneyKey(["fund-books", "f1"], "f1")).toBe(true);
    expect(isFundMoneyKey(["bank-statement-detail", "f1", "s1"], "f1")).toBe(true);
    expect(isFundMoneyKey(["bank-statements", "f1", { page: 1 }], "f1")).toBe(true);
  });
  it("skips other fund screens and other funds", () => {
    expect(isFundMoneyKey(["client-fund", "f1"], "f1")).toBe(false);
    expect(isFundMoneyKey(["client-fund-cap", "f1"], "f1")).toBe(false);
    expect(isFundMoneyKey(["fund-books", "f2"], "f1")).toBe(false);
  });
});
