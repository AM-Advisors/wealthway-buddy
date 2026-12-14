import { describe, expect, it } from "vitest";
import { sheetApprovalSteps } from "./distributions-inkind-model";

const nameOf = (id: string | null) => (id ? `Person ${id}` : null);

describe("distribution sheet approvals", () => {
  it("never names the person who prepared the sheet", () => {
    const steps = sheetApprovalSteps({
      preparedAt: "2026-11-13",
      feeApprovedBy: "f",
      feeApprovedAt: "2026-11-13",
      managerApprovedBy: "m",
      managerApprovedAt: "2026-11-14",
      finalApprovedBy: "a",
      finalApprovedAt: "2026-11-15",
      nameOf,
    });

    const prepared = steps.find((s) => s.step === "Prepared");
    expect(prepared?.by).toBeNull();
    expect(prepared?.at).toBe("2026-11-13");
    expect(steps.map((s) => s.by)).toEqual([null, "Person f", "Person m", "Person a"]);
  });

  it("keeps the standard-fee label and leaves unfinished steps unnamed", () => {
    const steps = sheetApprovalSteps({
      preparedAt: null,
      feeApprovedBy: null,
      feeApprovedAt: "2026-11-13",
      managerApprovedBy: null,
      managerApprovedAt: null,
      finalApprovedBy: null,
      finalApprovedAt: null,
      nameOf,
    });

    expect(steps[1]).toEqual({ step: "Fee approved", by: "Standard fee", at: "2026-11-13" });
    expect(steps[2]!.by).toBeNull();
    expect(steps[3]!.by).toBeNull();
  });
});
