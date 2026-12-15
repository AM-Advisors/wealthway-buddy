import { describe, expect, it } from "vitest";
import { fundIdFromPath, managerTourSteps, samePath, tourPath } from "./manager-tour";

describe("manager tour", () => {
  it("leaves fund pages out when the manager has no fund", () => {
    const steps = managerTourSteps({ hasFund: false });
    expect(steps.every((s) => s.page === "home" || s.page === null)).toBe(true);
    expect(steps.some((s) => s.id === "no-fund")).toBe(true);
  });

  it("walks the fund pages when there is a fund", () => {
    const pages = managerTourSteps({ hasFund: true }).map((s) => s.page);
    for (const p of ["fund", "fund-settings", "fund-investors", "fund-documents", "fund-approvals", "fund-money"]) expect(pages).toContain(p);
  });

  it("uses each step id once", () => {
    const ids = managerTourSteps({ hasFund: true }).map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("only ever opens the manager's own pages", () => {
    expect(tourPath("home", null)).toBe("/manager");
    expect(tourPath("fund", "f1")).toBe("/manager/fund/f1");
    expect(tourPath("fund-money", "f1")).toBe("/manager/fund/f1/transactions");
    expect(tourPath("fund-money", null)).toBeNull();
    expect(tourPath(null, "f1")).toBeNull();
  });

  it("keeps the fund that is already open", () => {
    expect(fundIdFromPath("/manager/fund/abc/investors")).toBe("abc");
    expect(fundIdFromPath("/manager")).toBeNull();
    expect(samePath("/manager/fund/abc/", "/manager/fund/abc")).toBe(true);
  });
});
