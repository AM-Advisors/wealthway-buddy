import { z } from "zod";
import { validDate, type AmendmentSource } from "./subscription-date-amendment";
export const partyAmendmentInput = z.object({ onboardingId: z.string().uuid(), agreements: z.array(z.object({ key: z.string(), fingerprint: z.string() })).min(1).max(100), addedIds: z.array(z.string().uuid()).max(30), removedIds: z.array(z.string().uuid()).max(30), reason: z.string().trim().min(3).max(1000), effectiveDate: z.string(), reviewed: z.boolean() });
export type PartyAmendmentInput = z.infer<typeof partyAmendmentInput>;
export type AmendmentParty = { id: string; person_id: string; name: string; role: string; status: string; is_authorized_signer: boolean; ownership_percent: number | null; verified: boolean };
export type PartySigner = { key: string; personId: string; name: string; role: "continuing" | "added" | "removed" | "fund" };
export type PartySignature = { signer_key: string; person_id: string; status: "signed" | "excused"; signed_name: string | null; recorded_at: string; reason: string | null };
export type PartyAmendment = { id: string; onboardingId: string; text: string; status: string; effectiveDate: string; signers: PartySigner[]; signatures: PartySignature[]; addedIds: string[]; removedIds: string[]; problem: string | null; mySignerKeys: string[] };
export function partyAmendmentProblem(input: PartyAmendmentInput, parties: AmendmentParty[]) {
  if (!input.reviewed) return "Review the exact amendment before requesting signatures.";
  if (!validDate(input.effectiveDate)) return "Enter a valid effective date.";
  if (!input.addedIds.length && !input.removedIds.length) return "Select a party to add or remove.";
  const ids = [...input.addedIds, ...input.removedIds];
  if (new Set(ids).size !== ids.length) return "Select each party only once.";
  if (new Set(input.agreements.map(a => a.key)).size !== input.agreements.length) return "Select each agreement only once.";
  if (input.addedIds.some(id => !parties.some(p => p.id === id && p.status === "pending_amendment"))) return "Select a proposed new party.";
  if (input.removedIds.some(id => !parties.some(p => p.id === id && p.status === "active"))) return "Select a current party to remove.";
  return null;
}
export function partyEffectProblem(signers: PartySigner[], signatures: PartySignature[], added: AmendmentParty[], effectiveDate: string, today = new Date().toISOString().slice(0, 10)) {
  if (signers.some(s => !signatures.some(x => x.signer_key === s.key && x.person_id === s.personId && (x.status === "signed" || (s.role === "removed" && x.status === "excused"))))) return "Required signatures or reviewed inability evidence are missing.";
  if (added.some(p => !p.verified)) return "Signed, waiting for added-party identity checks and screening.";
  if (effectiveDate > today) return "Waiting for the effective date.";
  return null;
}
export function partyAmendmentText(input: Pick<PartyAmendmentInput, "reason" | "effectiveDate" | "addedIds" | "removedIds">, parties: AmendmentParty[], sources: AmendmentSource[]) {
  return ["Subscription agreement party amendment", `Reason: ${input.reason}`, `Proposed effective date: ${input.effectiveDate}`, `Original related parties: ${parties.filter(p => p.status === "active").map(p => p.name).join(", ") || "Main investing holder, unchanged"}`, "Affected original agreements:", ...sources.map(s => `${s.title} · Original signing date: ${s.signedAt ?? "Not confirmed"}`), `Added parties: ${parties.filter(p => input.addedIds.includes(p.id)).map(p => p.name).join(", ") || "None"}`, `Removed parties: ${parties.filter(p => input.removedIds.includes(p.id)).map(p => p.name).join(", ") || "None"}`, "The listed subscription agreements are amended only as to these parties. Continuing and added parties consent to the amended party list and remain bound by the applicable subscription terms. All other terms remain unchanged. This amendment does not transfer commitment amounts, move money, grant account access, replace an original document or alter any actual signing timestamp.", "The change takes effect only when all required signatures and any reviewed inability evidence for a removed person are complete, every added person's identity and screening are approved, and the effective date has arrived. An inability exception is not a signature."].join("\n\n");
}