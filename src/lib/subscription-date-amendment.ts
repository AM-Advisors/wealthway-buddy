import { z } from "zod";
import { confirmedSignedAt, type ConfirmableSignature } from "./signature-confirmed";
export const DATE_APPROACHES = ["per_agreement", "effective_date"] as const;
export type DateApproach = typeof DATE_APPROACHES[number];
export type AmendmentSource = { key: string; title: string; version: string | null; signedAt: string | null; dateConfirmed: boolean; fingerprint: string };
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const amendmentInput = z.object({
 onboardingId: z.string().uuid(), approach: z.enum(DATE_APPROACHES), effectiveDate: date.nullable(), reason: z.string().trim().min(3).max(1000),
 agreements: z.array(z.object({ key: z.string().min(1).max(100), fingerprint: z.string().min(1).max(100), agreementDate: date.nullable(), signedDate: date.nullable(), evidence: z.string().trim().max(1000) })).min(2).max(100),
});
export type AmendmentInput = z.infer<typeof amendmentInput>;
export type AmendmentAgreement = AmendmentInput["agreements"][number] & { source: AmendmentSource };
export type DateAmendment = { id: string; approach: DateApproach; effectiveDate: string | null; agreements: AmendmentAgreement[]; reason: string; text: string; status: string; requestedAt: string; signerName: string | null; signedAt: string | null };
export function validDate(d: string | null): boolean {
 if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
 const at = new Date(`${d}T12:00:00Z`);
 return Number.isFinite(at.getTime()) && at.toISOString().slice(0,10) === d;
}
export function amendmentProblem(input: Pick<AmendmentInput,"approach"|"effectiveDate"|"reason"|"agreements">, today = new Date().toISOString().slice(0,10)): string | null {
 if (input.agreements.length < 2) return "Select at least two signed subscription agreements.";
 if (new Set(input.agreements.map((a) => a.key)).size !== input.agreements.length) return "Select each agreement only once.";
 if (input.reason.trim().length < 3) return "Explain why the dates need an amendment.";
 if (input.approach === "effective_date") return validDate(input.effectiveDate) ? null : "Enter a valid effective date.";
 for (const a of input.agreements) {
   if (!validDate(a.agreementDate) || !validDate(a.signedDate)) return "Enter both dates for every selected agreement.";
   if (a.signedDate! > today) return "A recorded signing-date correction cannot be in the future.";
   if (a.evidence.trim().length < 3) return "Explain the date evidence for every selected agreement.";
 }
 return null;
}
export function bindAmendmentSources(input: AmendmentInput, sources: AmendmentSource[]): AmendmentAgreement[] {
 return input.agreements.map((a) => { const source = sources.find((s) => s.key === a.key); if (!source || source.fingerprint !== a.fingerprint) throw new Error("A selected agreement changed or is no longer available. Reload and review it again."); return { ...a, source }; });
}
export function amendmentText(input: Pick<AmendmentInput,"approach"|"effectiveDate"|"reason">, agreements: AmendmentAgreement[]): string {
 const lines = ["Subscription agreement date amendment", `Reason: ${input.reason.trim()}`,
 input.approach === "effective_date" ? `The effective date for the agreements listed below is ${input.effectiveDate}. Each original agreement date and actual signing date remains unchanged.` : "The following date clarifications are recorded alongside the original agreements. They do not change the original documents or actual signing timestamps."];
 for (const [i,a] of agreements.entries()) {
  lines.push(`${i+1}. ${a.source.title}${a.source.version ? ` (version ${a.source.version})` : ""}`, `Original recorded signing date: ${a.source.signedAt ?? "Not confirmed"}${!a.source.dateConfirmed ? " (requires evidence review)" : ""}`);
  if (input.approach === "per_agreement") lines.push(`Amended recorded agreement date: ${a.agreementDate}`, `Amended recorded signing date: ${a.signedDate}`, `Date evidence: ${a.evidence}`);
 }
 lines.push("This amendment concerns dates only. It does not add commitments, change money received, move money, combine investments, remove an agreement or create a signature on any earlier document.", "All other terms remain unchanged. This amendment takes effect only when the investor signs this separate amendment.");
 return lines.join("\n\n");
}

/** An external completion time may be the fund's countersignature, not the investor's signing time. */
export function investorAgreementSigningDate(signature: ConfirmableSignature, investorDates:string[]) {
 const dates=investorDates.filter((d)=>Number.isFinite(Date.parse(d))).sort();
 const completion=confirmedSignedAt(signature);
 const native=!signature.provider||["native","internal"].includes(signature.provider);
 return {signedEvidence:!signature.cancelled_at&&(dates.length>0||Boolean(completion)),signedAt:dates[0]??(native?completion:null)};
}
