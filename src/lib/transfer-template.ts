import { z } from "zod";
export const TRANSFER_TEMPLATE_FEE = 1500;
export const transferTemplateSchema = z.object({ payer: z.enum(["client", "transferor", "new_holder"]), confirmed: z.boolean() });
export type TransferTemplate = z.infer<typeof transferTemplateSchema>;
export function templateProblem(source: string, template?: TransferTemplate | null) {
  if (source !== "template") return null;
  if (!template?.payer) return "Choose who pays the $1,500 template fee.";
  if (!template.confirmed) return "Confirm the $1,500 template fee before saving.";
  return null;
}
export function templateFeeStatus(source: string, status: string) {
  return source !== "template" ? null : status === "cancelled" ? "not_due" : status === "completed" ? "billing_review" : "pending_approval";
}
export function transferTemplateText(input: { fund: string; from: string; to: string; kind: string; commitmentCents: number; fundedCents: number; date: string; reason: string }) {
  const money = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  return ["Harmonious membership transfer template", `Fund: ${input.fund}`, `Transferring holder: ${input.from}`, `Receiving holder: ${input.to}`, `${input.kind === "full" ? "Full" : "Partial"} transfer: ${money(input.commitmentCents)} commitment; ${money(input.fundedCents)} recorded receipts.`, `Proposed effective date: ${input.date}`, `Reason: ${input.reason}`, "The transferring holder assigns the stated membership interest to the receiving holder, subject to the fund's governing agreements, required consents and authorized approval. The receiving holder accepts the obligations attached to that interest. All other fund terms remain unchanged.", "This draft is not signed. Complete and file the parties' signed consent and any fund-required attachments before approval. Preparation or approval in Harmonious is not a signature on this document. No money moves through this document.", "Transferor signature: __________________  Date: __________", "Receiving holder signature: __________________  Date: __________", "Fund authorized signatory: __________________  Title: __________  Date: __________"].join("\n\n");
}
export function templateBillingLines(transfers: { id: string; offering_id: string; status: string; paperwork_source: string; template_fee_payer: string; template_fee_cents: number }[], billed: string[], offeringId?: string | null) {
  return transfers.filter(t => t.status === "completed" && t.paperwork_source === "template" && t.template_fee_payer === "client" && Number(t.template_fee_cents) === 150000 && (!offeringId || t.offering_id === offeringId) && !billed.includes(`transfer_template:${t.id}`)).map((t, i) => ({ source: "transfer_template", source_ref: `transfer_template:${t.id}`, service_key: "membership_transfer_template", label: "Harmonious membership transfer template", description: "Confirmed template fee, client payer, approved transfer.", quantity: 1, unit_cents: 150000, amount_cents: 150000, pricing_id: null, expense_id: null, offering_id: t.offering_id, sort_order: i }));
}
