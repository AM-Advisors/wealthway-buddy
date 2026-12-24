import { describe, expect, it } from "vitest";
import { handleQaCapitalActivity } from "./capital-activity-fixture";
import { QA_FUND_ID } from "./fictional-data";

describe("isolated capital activity examples", () => {
  it.each(["capitalCallBoardFn", "fundDistributionsFn"])("%s refuses a real fund", (fn) => {
    expect(() => handleQaCapitalActivity(fn, { offeringId: "other-fund" }, "staff")).toThrow("Only the fictional fund");
    expect(handleQaCapitalActivity(fn, { offeringId: QA_FUND_ID }, "staff")).toBeDefined();
  });
  it("refuses unmodeled money actions", () => {
    expect(() => handleQaCapitalActivity("publishCapitalCallFn", {}, "staff")).toThrow("not modeled");
  });
});
