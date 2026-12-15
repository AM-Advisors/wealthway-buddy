import { QUESTIONNAIRE_DISCLOSURE_VERSION, stableAnswersText } from "./questionnaire-signature";

type Doc = { id?: string; category?: string | null; requiresSignature?: boolean };
/** Only acknowledgment-only agreements use the questionnaire and final-confirmation flow. */
export function questionnaireSubscriptionFlow(documents: Doc[]): boolean {
  return documents.some(d => String(d.category ?? "").includes("subscription")) && !documents.some(d => d.requiresSignature);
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
  return s["signingMethod"] === "questionnaire_and_final_confirmation" && c?.["signedByUserId"] === userId
    && c["answersHash"] === answersHash && c["agreed"] === true && c["disclosureVersion"] === QUESTIONNAIRE_DISCLOSURE_VERSION
    && Array.isArray(c["disclosures"]) && c["disclosures"].length === 6 && typeof s["signerName"] === "string"
    && String(s["signerName"]).trim().length >= 2 && typeof s["signedAt"] === "string" && Number.isFinite(Date.parse(s["signedAt"]));
}