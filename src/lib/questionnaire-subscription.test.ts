import { describe, expect, it } from "vitest";
import { buildQuestionnaireSignature, questionnaireDisclosures } from "./questionnaire-signature";
import { currentQuestionnaireSignature, finalQuestionnaireSubscriptionConfirmed, questionnaireAnswersHash, questionnaireSubscriptionFlow } from "./questionnaire-subscription";

describe("questionnaire and final subscription signature", () => {
  it("uses acknowledgment-only subscriptions but preserves other document signatures", () => {
    expect(questionnaireSubscriptionFlow([{ category: "subscription_agreement", requiresSignature: false }])).toBe(true);
    expect(questionnaireSubscriptionFlow([{ category: "subscription_agreement", requiresSignature: false }, { category: "operating_agreement", requiresSignature: true }])).toBe(false);
    expect(questionnaireSubscriptionFlow([{ category: "ppm" }])).toBe(false);
  });
  it("requires the exact investor, answer fingerprint and questionnaire version", async () => {
    const hash = await questionnaireAnswersHash({ amount: "25000" });
    const q = buildQuestionnaireSignature({ signerName: "Pat Lee", signedAt: "2026-12-15T21:00:00Z", userId: "investor", questionnaireVersion: 1, answersHash: hash, subscriptionAgreement: { documentId: "sub", title: "Subscription Agreement" } });
    expect(currentQuestionnaireSignature(q, "investor", hash, 1)).toBe(true);
    expect(currentQuestionnaireSignature(q, "other", hash, 1)).toBe(false);
    expect(currentQuestionnaireSignature(q, "investor", await questionnaireAnswersHash({ amount: "30000" }), 1)).toBe(false);
    expect(currentQuestionnaireSignature(q, "investor", hash, 2)).toBe(false);
  });
  it("does not count questionnaire-only signing, acknowledgments or a bare snapshot as final confirmation", () => {
    expect(finalQuestionnaireSubscriptionConfirmed(null, "u", "hash")).toBe(false);
    expect(finalQuestionnaireSubscriptionConfirmed({ signedAt: "2026-12-15T21:00:00Z", signerName: "Pat Lee" }, "u", "hash")).toBe(false);
    const snapshot = { signingMethod: "questionnaire_and_final_confirmation", signedAt: "2026-12-15T21:00:00Z", signerName: "Pat Lee", finalConfirmation: { signedByUserId: "u", answersHash: "hash", agreed: true, disclosureVersion: 1, disclosures: questionnaireDisclosures() } };
    expect(finalQuestionnaireSubscriptionConfirmed(snapshot, "u", "hash")).toBe(true);
    expect(finalQuestionnaireSubscriptionConfirmed(snapshot, "other", "hash")).toBe(false);
    expect(finalQuestionnaireSubscriptionConfirmed(snapshot, "u", "changed")).toBe(false);
    expect(finalQuestionnaireSubscriptionConfirmed({ ...snapshot, finalConfirmation: { ...snapshot.finalConfirmation, agreed: false } }, "u", "hash")).toBe(false);
  });
});