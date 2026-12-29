import { describe, expect, it } from "vitest";
import { isLeftoverReadinessTask } from "./investment-readiness";

const task = (requirement_key: string, created_at = "2026-11-20T00:00:00Z") => ({ requirement_key, created_at });
const summary = (status: string, over: Record<string, unknown> = {}) => ({ computed_at: "2026-12-20T00:00:00Z", terminal: null, checklist: [{ key: "aml", status }], ...over });

describe("leftover work items", () => {
  it("never lists an accept-subscription item, because acceptance is automatic", () => {
    expect(isLeftoverReadinessTask(task("acceptance"), null)).toBe(true);
  });
  it("drops an item once newer saved progress shows the step finished, not needed or not yet reachable", () => {
    for (const s of ["complete", "not_applicable", "not_started"]) expect(isLeftoverReadinessTask(task("aml"), summary(s))).toBe(true);
  });
  it("keeps an item that is still waiting on someone", () => {
    for (const s of ["needs_harmonious", "needs_investor", "under_review", "blocked"]) expect(isLeftoverReadinessTask(task("aml"), summary(s))).toBe(false);
  });
  it("keeps an item when the saved progress is older than the item or missing", () => {
    expect(isLeftoverReadinessTask(task("aml", "2026-12-25T00:00:00Z"), summary("complete"))).toBe(false);
    expect(isLeftoverReadinessTask(task("aml"), null)).toBe(false);
    expect(isLeftoverReadinessTask(task("tax_documentation"), summary("complete"))).toBe(false);
  });
  it("drops every item of a finished investment", () => {
    expect(isLeftoverReadinessTask(task("tax_documentation"), summary("needs_investor", { terminal: "closed" }))).toBe(true);
  });
});
