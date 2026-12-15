import { describe, expect, it } from "vitest";
import { describeChanges, formatSuggestionValue, humanizeKey, pendingApprovalRequestId } from "./locked-edit-format";

describe("locked edit formatting", () => {
  it("shows investment amounts as dollars with readable labels", () => {
    expect(describeChanges({ onboardingId: "x", investment: { amountCents: 21281343, commitmentCents: 21281343, acceptedCents: 21281343 } })).toEqual([
      { label: "Investment amount", value: "$212,813.43" },
      { label: "Commitment amount", value: "$212,813.43" },
      { label: "Accepted amount", value: "$212,813.43" },
    ]);
  });
  it("never shows a full tax ID", () => {
    expect(describeChanges({ taxId: "472152676" })).toEqual([{ label: "Tax ID", value: "Ending in 2676" }]);
  });

  it("shows imported investment cents as dollars and a plain-language label", () => {
    expect(humanizeKey("requested_amount_cents")).toBe("Investment amount");
    expect(formatSuggestionValue("requested_amount_cents", 4_100_000)).toBe("$41,000.00");
    expect(formatSuggestionValue("requested_amount_cents", 5_000_000)).toBe("$50,000.00");
  });

  it("keeps blank and text suggestions readable without changing their values", () => {
    expect(formatSuggestionValue("legal_name", null)).toBe("Not recorded");
    expect(formatSuggestionValue("legal_name", "Example Investor")).toBe("Example Investor");
  });

  it("extracts only a valid approval request id for the direct review link", () => {
    expect(pendingApprovalRequestId(new Error("Locked. Request ID: 123e4567-e89b-42d3-a456-426614174000"))).toBe("123e4567-e89b-42d3-a456-426614174000");
    expect(pendingApprovalRequestId(new Error("Locked without an id"))).toBeNull();
  });
});
