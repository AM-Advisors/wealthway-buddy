import { describe, expect, it } from "vitest";
import { amountFieldsChanged, amountReasonProblem, commitmentUpdatesFor, parseSubscriptionSigningMethod } from "./subscription-commitment";
import { staffInvestmentOnlyEdit } from "./routine-approval-policy";
import { questionnaireSubscriptionFlow, subscriptionSignedByQuestionnaire, withoutQuestionnaireSignedAgreement } from "./questionnaire-subscription";
import { pdfSafe, wrapText } from "./record-pdf";

describe("Harmonious amount edits", () => {
  it("saves the investment details box directly, and nothing else", () => {
    expect(staffInvestmentOnlyEdit({ onboardingId: "a", investment: { commitmentCents: 110_000_000 }, reason: "Capital call 2" })).toBe(true);
    expect(staffInvestmentOnlyEdit({ onboardingId: "a", investment: { commitmentCents: 1 }, person: { email: "x@example.com" } })).toBe(false);
    expect(staffInvestmentOnlyEdit({ onboardingId: "a", investment: { commitmentCents: 1 }, taxId: "123456789" })).toBe(false);
    expect(staffInvestmentOnlyEdit({ onboardingId: "a", person: { firstName: "A" } })).toBe(false);
  });
  it("asks Harmonious for a reason only after signing or funding", () => {
    expect(amountReasonProblem({ isStaff: true, windowOpen: false, amountChanged: true, reason: "" })).toMatch(/reason/i);
    expect(amountReasonProblem({ isStaff: true, windowOpen: false, amountChanged: true, reason: "Capital call 2 raised commitment" })).toBeNull();
    expect(amountReasonProblem({ isStaff: true, windowOpen: true, amountChanged: true })).toBeNull();
    expect(amountReasonProblem({ isStaff: true, windowOpen: false, amountChanged: false })).toBeNull();
    expect(amountReasonProblem({ isStaff: false, windowOpen: false, amountChanged: true })).toBeNull();
  });
  it("treats the three amounts as amount changes, not dates or notes", () => {
    expect(amountFieldsChanged({ commitment_amount_cents: 1 })).toBe(true);
    expect(amountFieldsChanged({ requested_amount_cents: 1 })).toBe(true);
    expect(amountFieldsChanged({ investment_date: "2025-12-22", manager_notes: "x" })).toBe(false);
  });
  it("shows investors only changes made after they signed, without the internal reason", () => {
    const rows = [
      { id: "1", previousCents: 100, newCents: 200, at: "2026-12-15T00:00:00Z", agreementTitle: "Subscription Agreement", agreementSigned: true, reason: "Capital call" },
      { id: "2", previousCents: 50, newCents: 100, at: "2026-12-01T00:00:00Z", agreementTitle: null, agreementSigned: false, reason: "Entry fix" },
    ];
    expect(commitmentUpdatesFor(rows, "team")).toHaveLength(2);
    expect(commitmentUpdatesFor(rows, "investor")).toEqual([{ ...rows[0], reason: null }]);
  });
});

describe("How investors sign the Subscription Agreement", () => {
  const agreement = { id: "sa", category: "subscription_agreement", requiresSignature: true };
  const joinder = { id: "oa", category: "operating_agreement", requiresSignature: true };
  it("follows the fund's choice", () => {
    expect(questionnaireSubscriptionFlow([agreement, joinder], "questionnaire")).toBe(true);
    expect(questionnaireSubscriptionFlow([agreement], "signing_window")).toBe(false);
    expect(questionnaireSubscriptionFlow([joinder], "questionnaire")).toBe(false);
  });
  it("keeps the earlier rule for funds with no choice saved", () => {
    expect(questionnaireSubscriptionFlow([{ ...agreement, requiresSignature: false }], null)).toBe(true);
    expect(questionnaireSubscriptionFlow([agreement], null)).toBe(false);
  });
  it("never reopens an investor who already signed when the fund's choice changes", () => {
    expect(subscriptionSignedByQuestionnaire({ signerName: "A", signedAt: "2026-01-01" }, [agreement], "questionnaire")).toBe(false);
    expect(subscriptionSignedByQuestionnaire({ signingMethod: "questionnaire_and_final_confirmation" }, [agreement], "signing_window")).toBe(true);
    expect(subscriptionSignedByQuestionnaire(null, [agreement], "questionnaire")).toBe(true);
  });
  it("drops only the agreement from the signing window; other documents still need their signature", () => {
    const needs = [{ id: "sa" }, { id: "oa" }];
    expect(withoutQuestionnaireSignedAgreement(needs, [agreement, joinder], true)).toEqual([{ id: "oa" }]);
    expect(withoutQuestionnaireSignedAgreement(needs, [agreement, joinder], false)).toEqual(needs);
  });
  it("accepts only the two saved choices", () => {
    expect(parseSubscriptionSigningMethod("questionnaire")).toBe("questionnaire");
    expect(parseSubscriptionSigningMethod("other")).toBeNull();
  });
});

describe("record pages", () => {
  it("keeps text printable and wraps long lines", () => {
    expect(pdfSafe("Fund’s “terms” — ok ✓")).toBe("Fund's \"terms\" - ok ");
    expect(wrapText("one two three four", (s) => s.length, 9)).toEqual(["one two", "three", "four"]);
  });
});
