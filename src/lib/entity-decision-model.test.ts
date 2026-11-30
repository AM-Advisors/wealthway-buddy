import { describe, it, expect } from "vitest";
import { entityDecisionError, entityDecisionPatch, type EntityDecisionInput } from "./entity-decision-model";

const base: EntityDecisionInput = { action: "approve", kybStatus: "review", amlStatus: "approved", screeningCleared: false, deciderId: "rev", preparerIds: ["ran"], note: null };

describe("Harmonious business check decision", () => {
  it("approval clears both the business check and a reviewed screening match", () => {
    const i = { ...base, amlStatus: "review", screeningCleared: true };
    expect(entityDecisionError(i)).toBeNull();
    expect(entityDecisionPatch(i, "t")).toMatchObject({ kyb_status: "approved", entity_aml_status: "approved" });
  });
  it("the person who ran the check cannot approve it", () => {
    expect(entityDecisionError({ ...base, deciderId: "ran" })).toMatch(/another/);
  });
  it("an unreviewed screening match blocks approval", () => {
    expect(entityDecisionError({ ...base, amlStatus: "review" })).toMatch(/ruled out/);
  });
  it("a failed screening cannot be approved", () => {
    expect(entityDecisionError({ ...base, amlStatus: "declined" })).toMatch(/failed/);
  });
  it("only checks waiting for review can be decided", () => {
    expect(entityDecisionError({ ...base, kybStatus: "not_started" })).not.toBeNull();
  });
  it("declining needs a reason", () => {
    expect(entityDecisionError({ ...base, action: "decline" })).toMatch(/reason/);
  });
});
