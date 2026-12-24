import { describe, expect, it } from "vitest";
import {
  bankActivitySummary, categoryChoices, categoryGroup, filterBankActivity, normalizeBankActivityView, resolveVendorName,
  rowAsset, rowNeeds, similarWithoutVendor, sortBankActivity, suggestedVendor, vendorChoices, type BankActivityRow,
} from "./bank-activity-model";

const row = (over: Partial<BankActivityRow> & { id: string }): BankActivityRow => ({ posted_on: "2026-01-01", amount_cents: 1000, name: "Line", direction: "out", books: null, tag: null, ...over });
const rows: BankActivityRow[] = [
  row({ id: "a", posted_on: "2026-03-01", amount_cents: -2500, name: "WIRE FEE 0031", books: { category: "Wire transfer fee" }, tag: { vendor_name: "Fictional Bank" } }),
  row({ id: "b", posted_on: "2026-01-15", amount_cents: 5000000, name: "Deposit Example Investor", direction: "in", tag: { onboarding_id: "i1" } }),
  row({ id: "c", posted_on: "2026-02-10", amount_cents: -90000, name: "WIRE FEE 0031" }),
  row({ id: "d", posted_on: "2026-02-20", amount_cents: -1200000, name: "Purchase", books: { category: "Investment purchase" }, tag: { asset_label: "Example Asset" } }),
];
const names = (id: string) => (id === "i1" ? "Example Investor" : null);
const view = (over = {}) => normalizeBankActivityView(over);
const ids = (list: BankActivityRow[]) => list.map((item) => item.id).join("");

describe("bank activity sorting", () => {
  it("defaults to newest first and rejects unknown columns", () => {
    expect(view({ sort: "nope", direction: "sideways" })).toMatchObject({ sort: "posted_on", direction: "desc" });
    expect(ids(sortBankActivity(rows, "posted_on", "desc", names))).toBe("adcb");
  });
  it("sorts by date, name, amount, category, vendor, investor and asset", () => {
    expect(ids(sortBankActivity(rows, "posted_on", "asc", names))).toBe("bcda");
    expect(ids(sortBankActivity(rows, "description", "asc", names))).toBe("bdac");
    expect(ids(sortBankActivity(rows, "amount", "asc", names))).toBe("dcab");
    expect(ids(sortBankActivity(rows, "amount", "desc", names))).toBe("bacd");
    expect(ids(sortBankActivity(rows, "category", "asc", names))).toBe("dabc");
  });
  it("keeps blank values last in both directions", () => {
    expect(ids(sortBankActivity(rows, "vendor", "asc", names))).toBe("abcd");
    expect(ids(sortBankActivity(rows, "vendor", "desc", names))).toBe("abcd");
    expect(ids(sortBankActivity(rows, "investor", "desc", names))[0]).toBe("b");
    expect(ids(sortBankActivity(rows, "asset", "asc", names))[0]).toBe("d");
  });
});

describe("bank activity search and filters", () => {
  it("searches description, vendor, investor, category and amount", () => {
    expect(ids(filterBankActivity(rows, view({ query: "fictional bank" }), names))).toBe("a");
    expect(ids(filterBankActivity(rows, view({ query: "example investor" }), names))).toBe("b");
    expect(ids(filterBankActivity(rows, view({ query: "purchase" }), names))).toBe("d");
    expect(ids(filterBankActivity(rows, view({ query: "$50,000" }), names))).toBe("b");
  });
  it("filters missing assignments without flagging investor or asset lines", () => {
    expect(ids(filterBankActivity(rows, view({ flow: "in" }), names))).toBe("b");
    expect(ids(filterBankActivity(rows, view({ show: "uncategorized" }), names))).toBe("bc");
    expect(ids(filterBankActivity(rows, view({ show: "no_vendor" }), names))).toBe("c");
    expect(ids(filterBankActivity(rows, view({ show: "unmatched" }), names))).toBe("c");
    expect(ids(filterBankActivity(rows, view({ category: "Wire transfer fee" }), names))).toBe("a");
  });
  it("totals money in and out and counts what is missing", () => {
    expect(bankActivitySummary(rows)).toEqual({ inCents: 5000000, outCents: 1292500, needCategory: 2, needVendor: 1 });
  });
  it("keeps full-fund category and assignment counts separate past 300 lines", () => {
    const lines = Array.from({ length: 412 }, (_, index) => row({
      id: `full-${index}`,
      books: { category: "Capital contribution" },
      tag: index < 28 ? null : { vendor_name: "Recorded vendor" },
    }));
    expect(bankActivitySummary(lines)).toMatchObject({ needCategory: 0, needVendor: 28 });
  });
});

describe("vendors", () => {
  it("reuses the saved spelling instead of adding a second copy", () => {
    expect(resolveVendorName("  fictional   bank ", ["Fictional Bank"])).toBe("Fictional Bank");
    expect(resolveVendorName("New Law Firm", ["Fictional Bank"])).toBe("New Law Firm");
    expect(resolveVendorName("   ", [])).toBeNull();
    expect(vendorChoices(["Fictional Bank"], "fictional bank").create).toBeNull();
    expect(vendorChoices(["Fictional Bank"], "Gusto").create).toBeNull();
    expect(vendorChoices(["Fictional Bank"], "New Law Firm").create).toBe("New Law Firm");
  });
  it("offers shared organizations separately from each fund's custom vendors", () => {
    const choices = vendorChoices(["Fictional Bank", "salesforce"], "");
    expect(choices.vendors).toEqual(["Fictional Bank", "salesforce"]);
    expect(choices.suggestions.some((vendor) => vendor.name === "Salesforce")).toBe(false);
    expect(choices.suggestions.some((vendor) => vendor.name === "Chase" && vendor.group === "Banks and cards")).toBe(true);
    expect(choices.suggestions.some((vendor) => vendor.name === "Google Workspace" && vendor.group === "Business software and services")).toBe(true);
  });
  it("suggests the vendor named on a line with the same bank description", () => {
    expect(suggestedVendor(rows[2]!, rows)).toBe("Fictional Bank");
    expect(suggestedVendor(rows[0]!, rows)).toBeNull();
    expect(suggestedVendor(rows[3]!, rows)).toBeNull();
    expect(similarWithoutVendor(rows[0]!, rows)).toEqual(["c"]);
  });
  it("does not show an imported vendor copy as an asset", () => {
    expect(rowAsset(row({ id: "x", tag: { vendor_name: "Law firm", asset_label: "Law firm" } }))).toBeNull();
    expect(rowNeeds(row({ id: "y" }))).toEqual(["Category", "Assignment"]);
    expect(rowNeeds(row({ id: "z", direction: "in" }))).toEqual(["Category"]);
  });
});

describe("categories", () => {
  it("offers Return of Capital for either direction in capital and investments and accepts its filter", () => {
    for (const direction of ["in", "out"] as const) {
      expect(categoryChoices(direction)).toContainEqual({ value: "Return of Capital", label: "Return of Capital", group: "Capital and investments" });
    }
    expect(view({ category: "Return of Capital" }).category).toBe("Return of Capital");
  });
  it("groups categories and lists the likely group first", () => {
    expect(categoryGroup("Legal fees")).toBe("Expenses");
    expect(categoryGroup("Capital contribution")).toBe("Capital and investments");
    expect(categoryChoices("out")[0]?.group).toBe("Expenses");
    expect(categoryChoices("in")[0]?.group).toBe("Capital and investments");
    expect(categoryChoices("in")).toHaveLength(categoryChoices("out").length);
  });
});
