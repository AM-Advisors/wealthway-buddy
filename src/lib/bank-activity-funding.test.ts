import { describe, expect, it } from "vitest";
import { investorPickAction } from "./bank-activity-funding";

const base = { staff: true, incoming: true, pickedOnboardingId: "a", countedOnboardingId: null };

describe("picking an investor on Bank activity", () => {
  it("counts an incoming wire toward the investor when Harmonious staff pick them", () => {
    expect(investorPickAction(base)).toBe("count");
  });
  it("only labels the line when a fund manager picks the investor", () => {
    expect(investorPickAction({ ...base, staff: false })).toBe("tag_only");
  });
  it("never counts a payment going out", () => {
    expect(investorPickAction({ ...base, incoming: false })).toBe("tag_only");
  });
  it("only clears the label when no investor is picked", () => {
    expect(investorPickAction({ ...base, pickedOnboardingId: null })).toBe("tag_only");
  });
  it("does not count the same wire twice", () => {
    expect(investorPickAction({ ...base, countedOnboardingId: "a" })).toBe("already_counted");
  });
  it("refuses moving or clearing a wire that already counts toward an investor", () => {
    expect(investorPickAction({ ...base, pickedOnboardingId: "b", countedOnboardingId: "a" })).toBe("refuse_counted_elsewhere");
    expect(investorPickAction({ ...base, pickedOnboardingId: null, countedOnboardingId: "a" })).toBe("refuse_counted_elsewhere");
    expect(investorPickAction({ ...base, staff: false, pickedOnboardingId: "b", countedOnboardingId: "a" })).toBe("refuse_counted_elsewhere");
  });
});
