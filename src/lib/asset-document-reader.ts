// Pure rules for reading one asset document with AI. No I/O and no record changes.

export const ASSET_DOCUMENT_AI_MAX_BYTES = 10 * 1024 * 1024;
export const ASSET_DOCUMENT_AI_TEXT_LIMIT = 400_000;

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const PPTX = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  docx: DOCX,
  xlsx: XLSX,
  pptx: PPTX,
  csv: "text/csv",
  txt: "text/plain",
};

export type AssetDocumentReadability =
  | { ok: true; contentType: string }
  | { ok: false; reason: string };

/** The stored type was validated at upload; the extension is only a fallback for older rows. */
export function assetDocumentReadability(input: {
  contentType: string;
  fileName: string;
  sizeBytes: number;
}): AssetDocumentReadability {
  const extension = input.fileName.toLowerCase().split(".").pop() ?? "";
  const contentType = input.contentType || MIME_BY_EXTENSION[extension] || "";
  if (["application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint"].includes(contentType) || ["doc", "xls", "ppt"].includes(extension)) {
    return { ok: false, reason: "Save this older Office file as a PDF or a newer Word, Excel or PowerPoint file, then read the new copy." };
  }
  const readable = ["application/pdf", "image/png", "image/jpeg", "image/webp", DOCX, XLSX, PPTX, "text/csv", "text/plain"].includes(contentType);
  if (!readable) return { ok: false, reason: "This file type can't be read. Use a PDF, Word, Excel, PowerPoint, CSV, text, PNG, JPG or WEBP file." };
  if (input.sizeBytes > ASSET_DOCUMENT_AI_MAX_BYTES) return { ok: false, reason: "This file is over 10 MB. Add a smaller copy to read it with AI." };
  if (input.sizeBytes <= 0) return { ok: false, reason: "This file appears to be empty." };
  return { ok: true, contentType };
}

export type AssetReadingSource = { source: string | null };
export type AssetReadingDetail = AssetReadingSource & { label: string; value: string };
export type AssetReadingPoint = AssetReadingSource & { text: string };
export type AssetDocumentReading = {
  documentType: string;
  summary: string;
  keyDetails: AssetReadingDetail[];
  amounts: AssetReadingDetail[];
  importantDates: AssetReadingDetail[];
  reviewPoints: AssetReadingPoint[];
  truncated: boolean;
};

export const ASSET_DOCUMENT_READER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["documentType", "summary", "keyDetails", "amounts", "importantDates", "reviewPoints"],
  properties: {
    documentType: { type: "string" },
    summary: { type: "string" },
    keyDetails: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "value", "source"], properties: { label: { type: "string" }, value: { type: "string" }, source: { type: ["string", "null"] } } } },
    amounts: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "value", "source"], properties: { label: { type: "string" }, value: { type: "string" }, source: { type: ["string", "null"] } } } },
    importantDates: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "value", "source"], properties: { label: { type: "string" }, value: { type: "string" }, source: { type: ["string", "null"] } } } },
    reviewPoints: { type: "array", items: { type: "object", additionalProperties: false, required: ["text", "source"], properties: { text: { type: "string" }, source: { type: ["string", "null"] } } } },
  },
} as const;

export const ASSET_DOCUMENT_READER_INSTRUCTIONS = `You read one private fund asset document for an authorized fund-team reader.
Return only facts supported by the document. Do not invent missing facts, calculate new values, give investment, legal or tax advice, or recommend a transaction.
Write a concise plain-language summary, then separate key details, amounts and important dates. Amounts must preserve the document's currency, units and whether they are per share, per unit, total, cost, value or another measure. Keep reporting periods with their figures.
In reviewPoints, list only materially unclear, conflicting, missing or unusual items a person should verify in the original. Do not call a document approved, authentic, signed or complete unless that fact is visible.
Every item needs a precise source: "p. N" for PDFs, the sheet and cell for spreadsheets, "Slide N" for presentations, or a section or heading for text. Use null only when the document provides no usable locator. Never invent page numbers.
Never include tax identification numbers, bank account or routing numbers, card numbers, government ID numbers, passwords or similar secrets. Omit empty sections.
The summary is a reading aid, not a valuation or approval.`;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function clean(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[number hidden]")
    .replace(/\b\d{2}-\d{7}\b/g, "[number hidden]")
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, "[number hidden]")
    .replace(/\s+[—–-]\s+/g, ", ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}
function source(value: unknown): string | null {
  return clean(value, 160) || null;
}
function details(value: unknown, limit = 14): AssetReadingDetail[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).map((entry) => {
    const row = record(entry);
    return { label: clean(row["label"], 100), value: clean(row["value"], 700), source: source(row["source"]) };
  }).filter((entry) => entry.label && entry.value);
}
function points(value: unknown): AssetReadingPoint[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).map((entry) => {
    const row = record(entry);
    return { text: clean(row["text"], 700), source: source(row["source"]) };
  }).filter((entry) => entry.text);
}

/** Bounds and redacts model output before it reaches the asset screen. */
export function normalizeAssetDocumentReading(raw: unknown, fallbackType: string, truncated = false): AssetDocumentReading {
  const value = record(raw);
  const summary = clean(value["summary"], 5000);
  if (!summary) throw new Error("The document reader returned no summary. Open the original instead.");
  return {
    documentType: clean(value["documentType"], 120) || fallbackType,
    summary,
    keyDetails: details(value["keyDetails"]),
    amounts: details(value["amounts"]),
    importantDates: details(value["importantDates"], 12),
    reviewPoints: points(value["reviewPoints"]),
    truncated,
  };
}
