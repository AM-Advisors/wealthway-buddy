import { z } from "zod";
import { EMPTY_DETAILS } from "./investor-changes-model";

export const transferFileSchema = z.object({ fileName: z.string().min(1).max(255), contentType: z.string().max(120), base64: z.string().min(1).max(14_000_000) });
export const paperworkSchema = z.object({
  file: transferFileSchema,
  reviewed: z.boolean(),
  requirements: z.array(z.object({ label: z.string().trim().min(1).max(300), source: z.string().max(150), answer: z.string().trim().max(1000) })).max(30),
});
export type TransferPaperwork = z.infer<typeof paperworkSchema>;
export type TransferReading = {
  fields: { key: string; value: string; source: string }[];
  requirements: { label: string; source: string; answer: string }[];
  warnings: string[];
};
export function paperworkProblem(p: Pick<TransferPaperwork, "reviewed" | "requirements"> | null | undefined): string | null {
  if (!p) return null;
  if (!p.reviewed) return "Review the paperwork against the transfer details before saving.";
  const missing = p.requirements.find((r) => !r.answer.trim());
  return missing ? `Complete the paperwork requirement: ${missing.label}` : null;
}
const keys = new Set([...Object.keys(EMPTY_DETAILS), "kind", "commitment", "funded", "effectiveDate", "reason", "fromName"]);
export function normalizeTransferReading(raw: unknown): TransferReading {
  const schema = z.object({ fields: z.array(z.object({ key: z.string(), value: z.string().max(300), source: z.string().max(150) })).max(40), requirements: z.array(z.object({ label: z.string().min(1).max(300), source: z.string().max(150) })).max(30), warnings: z.array(z.string().max(500)).max(20) });
  const r = schema.parse(raw);
  return { fields: r.fields.filter((f) => keys.has(f.key) && f.value.trim()), requirements: r.requirements.map((q) => ({ ...q, answer: "" })), warnings: r.warnings };
}
export const TRANSFER_READING_SCHEMA = {
  type: "object", additionalProperties: false, required: ["fields", "requirements", "warnings"], properties: {
    fields: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "value", "source"], properties: { key: { type: "string", enum: [...keys] }, value: { type: "string" }, source: { type: "string" } } } },
    requirements: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "source"], properties: { label: { type: "string" }, source: { type: "string" } } } },
    warnings: { type: "array", items: { type: "string" } },
  },
};
