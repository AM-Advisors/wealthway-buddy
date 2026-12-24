import { describe, expect, it } from "vitest";
import { investorPickAction, mayCountFunding } from "./bank-activity-funding";

const base = { canCount: true, incoming: true, pickedOnboardingId: "a", countedOnboardingId: null };

describe("picking an investor on Bank activity", () => {
  it("counts an incoming wire toward the investor when Harmonious staff pick them", () => {
    expect(investorPickAction(base)).toBe("count");
  });
  it("only labels the line when the person may not count funding", () => {
    expect(investorPickAction({ ...base, canCount: false })).toBe("tag_only");
  });
  it("lets Harmonious and the fund's own listed manager count, and nobody else", () => {
    expect(mayCountFunding({ staff: true, listedManagerOfFund: false })).toBe(true);
    expect(mayCountFunding({ staff: false, listedManagerOfFund: true })).toBe(true);
    expect(mayCountFunding({ staff: false, listedManagerOfFund: false })).toBe(false);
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
    expect(investorPickAction({ ...base, canCount: false, pickedOnboardingId: "b", countedOnboardingId: "a" })).toBe("refuse_counted_elsewhere");
  });
});
