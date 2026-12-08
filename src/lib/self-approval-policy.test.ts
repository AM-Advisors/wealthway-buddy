import { describe, expect, it } from "vitest";
import { capitalCallSegregationError, canActOnCapitalCall } from "@/lib/capital-calls-model";
import { canActOnDistribution } from "@/lib/distributions-model";
import { approvalError } from "@/lib/staff-verification-model";

// User rule: a preparer who holds approval rights may give the single approval; rights still decide.
describe("one approval, preparer allowed", () => {
  it("preparer with rights may approve and publish their own capital call", () => {
    expect(capitalCallSegregationError("jenner", "jenner", "review")).toBeNull();
    expect(capitalCallSegregationError("jenner", "jenner", "publish")).toBeNull();
  });
  it("people without approval rights are still refused", () => {
    expect(canActOnCapitalCall("investor", "review").allowed).toBe(false);
    expect(canActOnDistribution("investor", "final_approve").allowed).toBe(false);
  });
  it("an investor still cannot approve their own verification", () => {
    const base: any = { entry: { entered_by: "me", status: "review", kyc: null, aml: null }, deciderId: "me", deciderIsSuperAdmin: false, subjectUserId: "me", note: "", personDateOfBirth: null, personLegalName: null, today: "2026-12-08" };
    expect(approvalError(base)).toMatch(/your own/);
  });
});
