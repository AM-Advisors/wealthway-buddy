import { describe, expect, it } from "vitest";
import { pendingReviewStatusUpdate } from "./didit-delivered-decision";

describe("pendingReviewStatusUpdate", () => {
  it("marks untouched statuses as in review", () =>
    expect(pendingReviewStatusUpdate("In Review", { kyc_status: "not_started", aml_status: null })).toEqual({ kyc_status: "review", aml_status: "review" }));
  it("never downgrades an approved or declined decision", () =>
    expect(pendingReviewStatusUpdate("In Review", { kyc_status: "approved", aml_status: "declined" })).toEqual({}));
  it("does nothing for statuses other than In Review", () => {
    expect(pendingReviewStatusUpdate("Approved", { kyc_status: "not_started" })).toEqual({});
    expect(pendingReviewStatusUpdate("Declined", { kyc_status: "not_started" })).toEqual({});
    expect(pendingReviewStatusUpdate("In Progress", { kyc_status: "not_started" })).toEqual({});
  });
});
