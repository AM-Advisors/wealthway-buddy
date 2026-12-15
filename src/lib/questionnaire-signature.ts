/**
 * Investor signature on the questionnaire. The investor reads the disclosures, agrees, and
 * types their full legal name when they submit their answers. The record is tied to the
 * fund's Subscription Agreement and copied into the executed subscription record.
 * Pure: shared by the investor form, the server save and the staff review view.
 */
export const QUESTIONNAIRE_DISCLOSURE_VERSION = 1;

const AGREEMENT_FALLBACK = "Subscription Agreement";

/** The exact statements shown to the investor; the saved record keeps the text they saw. */
export function questionnaireDisclosures(agreementTitle?: string | null): string[] {
  const title = (agreementTitle ?? "").trim();
  const agreement = title && title.toLowerCase() !== AGREEMENT_FALLBACK.toLowerCase() ? `Subscription Agreement for this fund (${title})` : "Subscription Agreement for this fund";
  return [
    "The answers I gave in this questionnaire are true, complete and correct.",
    `My answers and this signature are part of my ${agreement}. The fund, its manager and Harmonious will rely on them to decide whether I may invest.`,
    "I will tell the fund promptly if any answer changes before my investment is accepted.",
    "I received the fund's offering documents and had the chance to ask questions. This investment is not registered with securities regulators, may be hard to sell, and I could lose all of the money I invest.",
    "If I am signing for a company, trust or another person, I have the authority to sign for them.",
    "I agree to sign electronically. Typing my full legal name below is my signature and has the same effect as signing on paper.",
  ];
}

export type QuestionnaireSignatureInput = { signerName: string; agreed: boolean; disclosureVersion: number };

/** Why a signature can't be accepted, in the investor's words; null when it can. */
export function questionnaireSignatureProblem(input: Partial<QuestionnaireSignatureInput> | null | undefined): string | null {
  if (!input) return "Sign the questionnaire before you submit: agree to the statements and type your full legal name.";
  if (input.agreed !== true) return "Tick the box to agree to the statements before you sign.";
  if (String(input.signerName ?? "").trim().length < 2) return "Type your full legal name to sign.";
  if (input.disclosureVersion !== QUESTIONNAIRE_DISCLOSURE_VERSION) return "The statements were updated. Reload the page, read them again and sign.";
  return null;
}

/** Answers in a fixed order, so the same answers always produce the same fingerprint. */
export function stableAnswersText(answers: Record<string, unknown>): string {
  return JSON.stringify(
    Object.keys(answers)
      .sort()
      .filter((k) => answers[k] != null && answers[k] !== "")
      .map((k) => [k, answers[k]]),
  );
}

export type QuestionnaireSignatureRecord = {
  signerName: string;
  signedAt: string;
  signedByUserId: string;
  disclosureVersion: number;
  disclosures: string[];
  questionnaireVersion: number | null;
  answersHash: string;
  subscriptionAgreement: { documentId: string; title: string } | null;
};

export function buildQuestionnaireSignature(input: {
  signerName: string;
  signedAt: string;
  userId: string;
  questionnaireVersion: number | null;
  answersHash: string;
  subscriptionAgreement: { documentId: string; title: string } | null;
}): QuestionnaireSignatureRecord {
  return {
    signerName: input.signerName.trim().slice(0, 120),
    signedAt: input.signedAt,
    signedByUserId: input.userId,
    disclosureVersion: QUESTIONNAIRE_DISCLOSURE_VERSION,
    disclosures: questionnaireDisclosures(input.subscriptionAgreement?.title),
    questionnaireVersion: input.questionnaireVersion,
    answersHash: input.answersHash,
    subscriptionAgreement: input.subscriptionAgreement,
  };
}

export type QuestionnaireSignatureView = { signerName: string; signedAt: string; agreementTitle: string | null; disclosures: string[] };

/** What screens may show: who signed, when, and what they agreed to. Never the account id. */
export function questionnaireSignatureView(raw: unknown): QuestionnaireSignatureView | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const signerName = typeof r["signerName"] === "string" ? r["signerName"] : "";
  const signedAt = typeof r["signedAt"] === "string" ? r["signedAt"] : "";
  if (!signerName || !signedAt) return null;
  const agreement = r["subscriptionAgreement"] as { title?: unknown } | null | undefined;
  return {
    signerName,
    signedAt,
    agreementTitle: agreement && typeof agreement.title === "string" ? agreement.title : null,
    disclosures: Array.isArray(r["disclosures"]) ? (r["disclosures"] as unknown[]).filter((x): x is string => typeof x === "string") : [],
  };
}

/** The part copied into the executed subscription record, linking the two signatures. */
export function questionnaireSignatureForSnapshot(raw: unknown) {
  const view = questionnaireSignatureView(raw);
  if (!view) return null;
  const r = raw as Record<string, unknown>;
  return {
    signerName: view.signerName,
    signedAt: view.signedAt,
    disclosureVersion: typeof r["disclosureVersion"] === "number" ? r["disclosureVersion"] : null,
    answersHash: typeof r["answersHash"] === "string" ? r["answersHash"] : null,
  };
}
