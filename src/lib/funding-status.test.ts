import { describe, expect, it } from "vitest";
import { effectiveFundingStatus as eff, recordedReceivedCents, isReconciledFunding } from "./funding-status";
describe("effectiveFundingStatus", () => {
  it("treats settled on the application as funded", () => expect(eff("not_funded", "settled")).toBe("funded"));
  it("treats not started and not funded as the same nothing-yet state", () => expect(eff("not_funded", "not_started")).toBe("not_funded"));
  it("keeps the investment record when it has progress", () => expect(eff("investor_reports_sent", "not_started")).toBe("investor_reports_sent"));
});
describe("received cash display", () => {
  it("shows $9,000 received against a partial investment without counting it as fully funded", () => {
    expect(recordedReceivedCents("partially_funded", 900000)).toBe(900000);
    expect(isReconciledFunding("partially_funded")).toBe(false);
  });
  it("shows $11,000 excess received without clearing its review", () => {
    expect(recordedReceivedCents("overfunded", 1100000)).toBe(1100000);
    expect(isReconciledFunding("overfunded")).toBe(false);
  });
  it("does not turn a reported wire into received cash", () => {
    expect(recordedReceivedCents("investor_reports_sent", 1000000)).toBeNull();
  });
  it("shows a recorded receipt even when no positive commitment is on file", () => {
    expect(recordedReceivedCents("not_funded", 500000)).toBe(500000);
    expect(isReconciledFunding("not_funded")).toBe(false);
  });
});
