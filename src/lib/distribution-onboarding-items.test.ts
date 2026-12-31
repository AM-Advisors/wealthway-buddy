import { describe, expect, it } from "vitest";
import type { ChecklistItem } from "@/lib/onboarding-checklist";
import { outstandingOnboardingItems } from "@/lib/distribution-onboarding-items";

function item(key: string, label: string, state: ChecklistItem["state"] = "todo"): ChecklistItem {
  return { key, step: "provide", label, state, status: state === "done" ? "complete" : "needs_investor", waitingOn: state === "done" ? null : "investor", reason: null };
}

describe("outstandingOnboardingItems", () => {
  it("lists every unfinished onboarding item in checklist order", () => {
    expect(outstandingOnboardingItems([
      item("identity_verification", "Identity verification"),
      item("tax_documentation", "Tax documentation", "waiting"),
      item("subscription_documents", "Subscription documents", "blocked"),
    ])).toEqual(["Identity verification", "Tax documentation", "Subscription documents"]);
  });

  it("omits completed items and automatic admission", () => {
    expect(outstandingOnboardingItems([
      item("investment_profile", "Investment profile", "done"),
      item("acceptance", "Subscription accepted", "waiting"),
      item("tax_documentation", "Tax documentation"),
    ])).toEqual(["Tax documentation"]);
  });

  it("returns no note for a complete or missing checklist and removes duplicate labels", () => {
    expect(outstandingOnboardingItems([item("a", "Same item"), item("b", "Same item")])).toEqual(["Same item"]);
    expect(outstandingOnboardingItems([item("identity_verification", "Identity verification", "done")])).toEqual([]);
    expect(outstandingOnboardingItems(null)).toEqual([]);
  });
});
