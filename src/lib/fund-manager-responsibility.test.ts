import { describe, expect, it } from "vitest";
import { MANAGER_RESPONSIBILITIES, managerNextAction, managerSetupWork, managesExactFund } from "./fund-manager-responsibility";

describe("fund manager responsibility", () => {
  it("covers all ten responsibility areas without granting authority", () => {
    expect(MANAGER_RESPONSIBILITIES.map(x => x.key)).toEqual(["disclosures", "terms", "signers", "documents", "reports", "capital", "bank", "verification", "formation", "templates"]);
  });
  it("allows an assigned manager for their exact fund", () => {
    expect(managesExactFund({ isStaff: false, offeringIds: ["fund-a"] }, "fund-a")).toBe(true);
  });
  it("denies unrelated funds and removed assignments", () => {
    expect(managesExactFund({ isStaff: false, offeringIds: ["fund-a"] }, "fund-b")).toBe(false);
    expect(managesExactFund({ isStaff: false, offeringIds: [] }, "fund-a")).toBe(false);
  });
  it("keeps staff visibility", () => {
    expect(managesExactFund({ isStaff: true, offeringIds: [] }, "fund-a")).toBe(true);
  });
  it("prioritizes recorded overdue work without changing it", () => {
    const items = [{ id: "first", title: "Terms", area: "setup" }, { id: "late", title: "Review report", area: "accounting", due: "2026-10-28" }];
    expect(managerNextAction(items, "2026-10-29")?.id).toBe("late");
    expect(items[0]?.id).toBe("first");
  });
  it("does not invent an action when there are no pending items", () => {
    expect(managerNextAction([], "2026-10-29")).toBeNull();
  });
  it("uses the exact canonical signatory action and excludes finished setup sections", () => {
    const work = managerSetupWork({
      fund_details: { status: "in_progress", next: "Choose the Fund Signatory and title" },
      offering_documents: { status: "complete", next: null },
      review: { status: "in_progress", next: "Choose the Fund Signatory and title" },
      classes: { status: "not_applicable", next: null },
    });
    expect(work).toEqual([{ id: "setup:fund_details", title: "Choose the Fund Signatory and title", area: "setup", waitingOn: null, due: null, review: false }]);
  });
  it("keeps document, banking and approval setup actions on their real destinations", () => {
    expect(managerSetupWork({
      offering_documents: { status: "in_progress", next: "Review offering documents" },
      banking: { status: "not_started", next: "Choose how the fund's bank account is set up" },
      offering_economics: { status: "in_progress", next: "Approve the saved economics version" },
    }).map((item) => ({ area: item.area, review: item.review }))).toEqual([
      { area: "documents", review: true },
      { area: "banking", review: false },
      { area: "setup", review: true },
    ]);
  });
});