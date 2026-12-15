/**
 * Subscription Agreements signed through the questionnaire and the final step:
 * the record screens show, the fund's typed confirmation, and the signed copy.
 * The executed snapshot is read, never rewritten. Callers authorize the
 * exact investment first.
 */
import { QUESTIONNAIRE_SIGNING_METHOD } from "@/lib/questionnaire-subscription";
import { commitmentUpdatesFor, usdCents } from "@/lib/subscription-commitment";

export const FUND_CONFIRMATION_STATEMENT = "On behalf of the fund, I accept this investor's subscription on the terms of the Subscription Agreement. Typing my full name is my signature and has the same effect as signing on paper.";

const day = (iso: unknown) => (typeof iso === "string" && Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", year: "numeric", month: "long", day: "numeric" }) : "Not recorded");

/** Pure: what the snapshot says about a questionnaire-signed agreement, or null when it was signed another way. */
export function questionnaireSigned(snapshot: unknown): { signerName: string; signedAt: string; agreementTitle: string | null; agreementId: string | null } | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  const s = snapshot as Record<string, any>;
  if (s["signingMethod"] !== QUESTIONNAIRE_SIGNING_METHOD || typeof s["signerName"] !== "string" || typeof s["signedAt"] !== "string") return null;
  const agreement = s["subscriptionAgreement"] ?? s["questionnaireSignatureRecord"]?.subscriptionAgreement ?? null;
  return { signerName: s["signerName"], signedAt: s["signedAt"], agreementTitle: typeof agreement?.title === "string" ? agreement.title : null, agreementId: typeof agreement?.documentId === "string" ? agreement.documentId : null };
}

export function fundConfirmationView(raw: unknown): { signerName: string; signedAt: string; role: "fund_manager" | "harmonious" } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r["signerName"] !== "string" || typeof r["signedAt"] !== "string") return null;
  return { signerName: r["signerName"], signedAt: r["signedAt"], role: r["role"] === "harmonious" ? "harmonious" : "fund_manager" };
}

export async function subscriptionRecord(db: any, access: { row: any; role: "staff" | "investor" | "manager"; actor: { userId: string } }) {
  const { listCommitmentUpdates } = await import("@/lib/subscription-commitment.server");
  const { row, role } = access;
  const signed = questionnaireSigned(row.executed_snapshot);
  const updates = commitmentUpdatesFor(await listCommitmentUpdates(db, row.id), role === "investor" ? "investor" : "team");
  const confirmation = fundConfirmationView(row.subscription_fund_confirmation);
  return {
    signed: signed ? { signerName: signed.signerName, signedAt: signed.signedAt, agreementTitle: signed.agreementTitle } : null,
    fundConfirmation: confirmation ? { signerName: confirmation.signerName, signedAt: confirmation.signedAt } : null,
    canConfirm: Boolean(signed) && !confirmation && role !== "investor" && row.investor_user_id !== access.actor.userId && !row.removed_at,
    statement: FUND_CONFIRMATION_STATEMENT,
    updates,
  };
}

/** The fund's typed confirmation: the countersignature and the approval in one deliberate step. */
export async function confirmQuestionnaireSubscription(db: any, userId: string, input: { onboardingId: string; signerName: string; agreed: boolean }) {
  const engine = await import("@/lib/investor-onboarding.server");
  const access = await engine.assertOnboardingAccess(userId, input.onboardingId);
  const { row, actor, role } = access;
  if (role === "investor" || row.investor_user_id === userId) engine.forbid("someone else at the fund must confirm your own subscription.");
  if (row.removed_at) throw new Error("This investment is no longer available.");
  if (!questionnaireSigned(row.executed_snapshot)) throw new Error("This investor has not signed through the questionnaire and final step yet.");
  if (input.agreed !== true) throw new Error("Tick the box to confirm before you sign.");
  const signerName = input.signerName.trim().slice(0, 120);
  if (signerName.length < 2) throw new Error("Type your full name to sign.");
  if (fundConfirmationView(row.subscription_fund_confirmation)) return { confirmed: true, already: true };
  // Same checks as every approval: identity, accreditation, documents and open issues must be clear.
  if (!row.approved_to_fund_at) await engine.approveToFund(userId, { onboardingId: row.id });
  const signedAt = new Date().toISOString();
  const confirmation = { signerName, signedAt, signedByUserId: actor.userId, role: actor.isStaff ? "harmonious" : "fund_manager", statement: FUND_CONFIRMATION_STATEMENT };
  const { data: saved, error } = await db.from("investor_onboardings").update({ subscription_fund_confirmation: confirmation })
    .eq("id", row.id).is("subscription_fund_confirmation", null).select("id").maybeSingle();
  if (error) throw new Error("The confirmation could not be saved. Please try again.");
  if (saved) {
    await db.from("investor_onboarding_events").insert({ onboarding_id: row.id, offering_id: row.offering_id, event: "fund_confirmed_subscription", actor_user_id: actor.userId, actor_role: actor.isStaff ? "harmonious" : "manager", detail: { signingMethod: QUESTIONNAIRE_SIGNING_METHOD } })
      .then(() => null, () => null);
  }
  return { confirmed: true, already: !saved };
}

/** Signed copy: the agreement (when it is a PDF) followed by the signature record page. */
export async function questionnaireSignedCopy(db: any, row: any, audience: "investor" | "team") {
  const signed = questionnaireSigned(row.executed_snapshot);
  if (!signed) throw new Error("A signed copy is not available for this investment.");
  const snap = row.executed_snapshot as Record<string, any>;
  const { investmentNames, listCommitmentUpdates, subscriptionAgreementFor, storeRecordCopy } = await import("@/lib/subscription-commitment.server");
  const names = await investmentNames(db, row);
  const agreementId = signed.agreementId ?? (await subscriptionAgreementFor(db, row.offering_id))?.id ?? null;
  const title = signed.agreementTitle ?? "Subscription Agreement";
  let agreementPdf: Uint8Array | null = null;
  if (agreementId) {
    try {
      const { investmentDocumentSource } = await import("@/lib/investment-document-source.server");
      const source = await investmentDocumentSource(db, agreementId, row.application_id ?? null);
      const b = source.bytes as Uint8Array | null;
      if (b && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) agreementPdf = b;
    } catch { agreementPdf = null; }
  }
  const disclosures: string[] = Array.isArray(snap["finalConfirmation"]?.disclosures) ? snap["finalConfirmation"].disclosures.filter((x: unknown) => typeof x === "string") : [];
  const confirmation = fundConfirmationView(row.subscription_fund_confirmation);
  const updates = commitmentUpdatesFor(await listCommitmentUpdates(db, row.id), audience).filter((u) => u.agreementSigned).reverse();
  const q = snap["questionnaireSignature"] ?? null;
  const { buildRecordPdf } = await import("@/lib/record-pdf");
  const bytes = await buildRecordPdf({
    appendTo: agreementPdf,
    title: "Signature record",
    subtitle: `${title} · ${names.fund}${snap["documentTemplateVersion"] != null ? ` · Version ${snap["documentTemplateVersion"]}` : ""}`,
    sections: [
      { heading: "Investor", lines: [names.investor, `Commitment at signing: ${usdCents(snap["requestedAmountCents"] ?? null)}`] },
      { heading: "Investor signature", lines: [
        `Signed by: ${signed.signerName}${typeof snap["attribution"] === "string" && snap["attribution"] !== signed.signerName ? ` (${snap["attribution"]})` : ""}`,
        `Signed on: ${day(signed.signedAt)}`,
        "How: typed full legal name with the investor questionnaire and at the final Submit subscription step, after agreeing to the statements below.",
        ...(q?.signedAt ? [`Questionnaire signed on: ${day(q.signedAt)}`] : []),
        ...(q?.answersHash ? [`Questionnaire answers reference: ${String(q.answersHash).slice(0, 16)}`] : []),
      ] },
      ...(disclosures.length ? [{ heading: "Statements the investor agreed to", lines: disclosures.map((d, i) => `${i + 1}. ${d}`) }] : []),
      { heading: "Fund signature", lines: confirmation
        ? [`Signed by: ${confirmation.signerName}`, `Signed on: ${day(confirmation.signedAt)}`, confirmation.role === "harmonious" ? "Signed by Harmonious as the fund's administrator." : "Signed for the fund by its manager.", FUND_CONFIRMATION_STATEMENT]
        : ["Not yet signed for the fund."] },
      ...(updates.length ? [{ heading: "Commitment updates after signing", lines: updates.map((u) => `${day(u.at)}: ${usdCents(u.previousCents)} to ${usdCents(u.newCents)}`) }] : []),
      ...(agreementPdf ? [] : [{ heading: "About this copy", lines: [`This record belongs to ${title}${snap["documentTemplateVersion"] != null ? `, version ${snap["documentTemplateVersion"]}` : ""}, which is kept in the fund's documents.`] }]),
    ],
    footer: `Signature record · ${title} · ${names.fund}`,
  });
  return storeRecordCopy(db, `questionnaire-signed/${row.id}/subscription-agreement${confirmation ? "-fully-signed" : ""}.pdf`, bytes);
}
