import { describe, expect, it } from "vitest";
import {
  QUESTIONNAIRE_DISCLOSURE_VERSION as V,
  buildQuestionnaireSignature,
  questionnaireDisclosures,
  questionnaireSignatureForSnapshot,
  questionnaireSignatureProblem,
  questionnaireSignatureView,
  stableAnswersText,
} from "./questionnaire-signature";

describe("questionnaire signature", () => {
  it("refuses a submission with no signature, no agreement or no name", () => {
    expect(questionnaireSignatureProblem(null)).toMatch(/Sign the questionnaire/);
    expect(questionnaireSignatureProblem({ signerName: "Pat Lee", agreed: false, disclosureVersion: V })).toMatch(/Tick the box/);
    expect(questionnaireSignatureProblem({ signerName: " ", agreed: true, disclosureVersion: V })).toMatch(/full legal name/);
    expect(questionnaireSignatureProblem({ signerName: "Pat Lee", agreed: true, disclosureVersion: V + 1 })).toMatch(/updated/);
    expect(questionnaireSignatureProblem({ signerName: "Pat Lee", agreed: true, disclosureVersion: V })).toBeNull();
  });

  it("ties the disclosures to the subscription agreement", () => {
    const lines = questionnaireDisclosures("Sample Fund Subscription Agreement");
    expect(lines.some((l) => l.includes("part of my Subscription Agreement for this fund (Sample Fund Subscription Agreement)"))).toBe(true);
    expect(questionnaireDisclosures(null).some((l) => l.includes("part of my Subscription Agreement for this fund."))).toBe(true);
    expect(lines.join(" ")).not.toMatch(/ - |—|–/);
  });

  it("fingerprints the same answers the same way whatever their order", () => {
    expect(stableAnswersText({ b: "No", a: "Yes", c: "" })).toBe(stableAnswersText({ a: "Yes", b: "No" }));
    expect(stableAnswersText({ a: "Yes" })).not.toBe(stableAnswersText({ a: "No" }));
  });

  it("records what was signed and links it into the subscription record", () => {
    const rec = buildQuestionnaireSignature({ signerName: "  Pat Lee ", signedAt: "2026-12-15T19:00:00.000Z", userId: "u1", questionnaireVersion: 3, answersHash: "abc", subscriptionAgreement: { documentId: "d1", title: "Subscription Agreement" } });
    expect(rec.signerName).toBe("Pat Lee");
    expect(rec.disclosures).toEqual(questionnaireDisclosures("Subscription Agreement"));
    const view = questionnaireSignatureView(rec);
    expect(view).toMatchObject({ signerName: "Pat Lee", agreementTitle: "Subscription Agreement" });
    expect(view).not.toHaveProperty("signedByUserId");
    expect(questionnaireSignatureForSnapshot(rec)).toEqual({ signerName: "Pat Lee", signedAt: "2026-12-15T19:00:00.000Z", disclosureVersion: V, answersHash: "abc" });
    expect(questionnaireSignatureView(null)).toBeNull();
    expect(questionnaireSignatureForSnapshot({})).toBeNull();
  });
});
