import { QUESTIONNAIRE_DISCLOSURE_VERSION, stableAnswersText } from "./questionnaire-signature";

type Doc = { id?: string; category?: string | null; requiresSignature?: boolean };
export const QUESTIONNAIRE_SIGNING_METHOD = "questionnaire_and_final_confirmation";
const isAgreement = (d: Doc) => String(d.category ?? "").toLowerCase().includes("subscription");

/**
 * Whether the Subscription Agreement is signed through the questionnaire and the final step.
 * The fund's setting decides; a fund with no setting keeps the earlier rule (acknowledgment-only agreements).
 */
export function questionnaireSubscriptionFlow(documents: Doc[], method?: string | null): boolean {
  if (!documents.some(isAgreement)) return false;
  if (method === "questionnaire") return true;
  if (method === "signing_window") return false;
  return !documents.some(d => d.requiresSignature);
}

/** A submitted investment keeps the way it was signed; a later change of the fund's setting never reopens it. */
export function subscriptionSignedByQuestionnaire(snapshot: unknown, documents: Doc[], method?: string | null): boolean {
  if (snapshot && typeof snapshot === "object") return (snapshot as Record<string, unknown>)["signingMethod"] === QUESTIONNAIRE_SIGNING_METHOD;
  return questionnaireSubscriptionFlow(documents, method);
}

/** With questionnaire signing, the agreement itself needs no signing window; other signature documents still do. */
export function withoutQuestionnaireSignedAgreement<T extends { id: string }>(needsSignature: T[], documents: Doc[], questionnaireSigning: boolean): T[] {
  if (!questionnaireSigning) return needsSignature;
  const agreements = new Set(documents.filter(isAgreement).map(d => String(d.id)));
  return needsSignature.filter(d => !agreements.has(String(d.id)));
}

export async function questionnaireAnswersHash(answers: Record<string, unknown>): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stableAnswersText(answers)))))
    .map(b => b.toString(16).padStart(2, "0")).join("");
}

/** Existing signatures must belong to this investor and the exact current answers. */
export function currentQuestionnaireSignature(raw: unknown, userId: string, answersHash: string, version: number | null): boolean {
  if (!raw || typeof raw !== "object") return false;
  const r = raw as Record<string, unknown>;
  return r["signedByUserId"] === userId && r["answersHash"] === answersHash && r["questionnaireVersion"] === version
    && r["disclosureVersion"] === QUESTIONNAIRE_DISCLOSURE_VERSION && typeof r["signerName"] === "string"
    && String(r["signerName"]).trim().length >= 2 && typeof r["signedAt"] === "string" && Number.isFinite(Date.parse(r["signedAt"]));
}

/** Readiness recognizes an explicit final signature, never just acknowledged documents or a typed browser name. */
export function finalQuestionnaireSubscriptionConfirmed(snapshot: unknown, userId: string, answersHash: string): boolean {
  if (!snapshot || typeof snapshot !== "object") return false;
  const s = snapshot as Record<string, unknown>;
  const c = s["finalConfirmation"] as Record<string, unknown> | null | undefined;
  return s["signingMethod"] === QUESTIONNAIRE_SIGNING_METHOD && c?.["signedByUserId"] === userId
    && c["answersHash"] === answersHash && c["agreed"] === true && c["disclosureVersion"] === QUESTIONNAIRE_DISCLOSURE_VERSION
    && Array.isArray(c["disclosures"]) && c["disclosures"].length === 6 && typeof s["signerName"] === "string"
    && String(s["signerName"]).trim().length >= 2 && typeof s["signedAt"] === "string" && Number.isFinite(Date.parse(s["signedAt"]));
}