import { describe, expect, it } from "vitest";
import { investorSortDirection, investorSortValue, sortInvestorRows, type InvestorSortFacts, type InvestorSort } from "./investor-list-sort";
const rows: InvestorSortFacts[] = [
  { id: "c", name: "Charlie", date: null, amount: null, progress: null },
  { id: "b", name: "Bravo", date: "2026-02-01", amount: 20000, progress: { done: 2, total: 4 } },
  { id: "a", name: "Alpha", date: "2026-01-01", amount: 0, progress: { done: 1, total: 4 } },
];
const names = (sort: InvestorSort, direction: "asc" | "desc") => sortInvestorRows(rows, sort, direction, (r) => r).map((r) => r.name);
describe("Investor list sorting", () => {
  it("sorts displayed names in both directions", () => { expect(names("name", "asc")).toEqual(["Alpha", "Bravo", "Charlie"]); expect(names("name", "desc")).toEqual(["Charlie", "Bravo", "Alpha"]); });
  for (const sort of ["date", "amount", "progress"] as const) it(`sorts ${sort} both ways with missing values last`, () => { expect(names(sort, "asc")).toEqual(["Alpha", "Bravo", "Charlie"]); expect(names(sort, "desc")).toEqual(["Bravo", "Alpha", "Charlie"]); });
  it("compares progress fractions rather than raw completed counts", () => { const data = [{ id: "a", name: "Alpha", progress: { done: 4, total: 10 } }, { id: "b", name: "Bravo", progress: { done: 3, total: 3 } }]; expect(sortInvestorRows(data, "progress", "desc", (r) => r).map((r) => r.id)).toEqual(["b", "a"]); });
  it("does not substitute account creation dates", () => { const data = [{ id: "a", name: "Alpha", createdAt: "2020-01-01" }, { id: "b", name: "Bravo", date: "2026-01-01" }]; expect(sortInvestorRows(data, "date", "asc", (r) => r).map((r) => r.id)).toEqual(["b", "a"]); });
  it("uses name and stable ID for ties without mutating input", () => { const data = [{ id: "z", name: "Alpha", amount: 100 }, { id: "b", name: "Bravo", amount: 100 }, { id: "a", name: "Alpha", amount: 100 }]; expect(sortInvestorRows(data, "amount", "desc", (r) => r).map((r) => r.id)).toEqual(["a", "z", "b"]); expect(data.map((r) => r.id)).toEqual(["z", "b", "a"]); });
  it("places zero-total progress and invalid dates last", () => { const data = [{ id: "a", name: "Alpha", date: "bad", progress: { done: 0, total: 0 } }, { id: "b", name: "Bravo", date: "2026-01-01", progress: { done: 0, total: 4 } }]; for (const sort of ["date", "progress"] as const) expect(sortInvestorRows(data, sort, "desc", (r) => r).map((r) => r.id)).toEqual(["b", "a"]); });
  it("defaults invalid address choices to name ascending", () => { expect(investorSortValue("bad")).toBe("name"); expect(investorSortDirection("bad")).toBe("asc"); });
});
import { sortInvestorRows as sortRows } from "./investor-list-sort";
describe("amount sorting", () => {
  const rows = [{ id: "a", name: "A", signed: 5, received: null, remaining: 2 }, { id: "b", name: "B", signed: null, received: 9, remaining: 0 }, { id: "c", name: "C", signed: 1, received: 3, remaining: 7 }];
  it("sorts by signed, received and still to receive, missing values last", () => {
    expect(sortRows(rows, "signed", "desc", (r) => r).map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(sortRows(rows, "received", "asc", (r) => r).map((r) => r.id)).toEqual(["c", "b", "a"]);
    expect(sortRows(rows, "remaining", "desc", (r) => r).map((r) => r.id)).toEqual(["c", "a", "b"]);
  });
});
