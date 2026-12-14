import { describe, expect, it } from "vitest";
import { sheetApprovalSteps } from "./distributions-inkind-model";

const nameOf = (id: string | null) => (id ? `Person ${id}` : null);

describe("distribution sheet approvals", () => {
  it("never names anyone on the sheet", () => {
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
    expect(steps.map((s) => s.by)).toEqual([null, null, null]);
  });

  it("omits fee approval without inventing dates for unfinished final approval", () => {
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

    expect(steps.map(s => s.step)).toEqual(["Prepared", "Fund manager approved", "Final approval"]);
    expect(steps[1]).toEqual({ step: "Fund manager approved", by: null, at: null });
    expect(steps[2]).toEqual({ step: "Final approval", by: null, at: null });
  });
});
