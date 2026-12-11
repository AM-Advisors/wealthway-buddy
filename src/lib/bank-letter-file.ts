import { DOCX_MIME } from "@/lib/drive-picker-model";
import { legacyOfficeHint, officeTextParts, officeTypeForName } from "@/lib/office-text";

export const BANK_LETTER_ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.xls,.pptx,.csv,.txt";
export const BANK_LETTER_MAX_BYTES = 10 * 1024 * 1024;
const DIRECT: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const OFFICE = new Set(["docx", "xlsx", "xls", "pptx", "csv", "txt"]);

export function bankLetterType(name: string, size: number): string {
  if (size > BANK_LETTER_MAX_BYTES) throw new Error("Files must be 10 MB or smaller.");
  if (size === 0) throw new Error("This file is empty. Choose another copy.");
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const direct = DIRECT[ext];
  if (direct) return direct;
  if (OFFICE.has(ext)) return ext === "docx" ? DOCX_MIME : officeTypeForName(name) ?? "text/plain";
  throw new Error(legacyOfficeHint(name) ?? "Choose a PDF, Word (.docx), Excel, PowerPoint (.pptx), CSV, text file or PNG, JPG or WEBP photo.");
}

/** Office text becomes an in-memory PDF for the existing bank reader; the original is filed on Save. */
export async function prepareBankLetter(file: File): Promise<{ contentType: string; base64: string }> {
  const type = bankLetterType(file.name, file.size);
  let bytes = new Uint8Array(await file.arrayBuffer());
  if (!Object.values(DIRECT).includes(type)) {
    let text: string;
    if (type === DOCX_MIME) {
      const mammoth = await import("mammoth/mammoth.browser");
      text = (await mammoth.extractRawText({ arrayBuffer: bytes.buffer })).value;
    } else {
      text = (await officeTextParts(bytes.buffer, type, file.name)).join("\n\n");
    }
    if (!text.trim()) throw new Error("This file has no readable text. Upload a PDF or photo instead.");
    // Never silently omit later sheets, slides or account details.
    if (text.length > 200_000) throw new Error("This document is too long for the bank letter reader. Upload only the bank letter pages.");
    const { PDFDocument, StandardFonts } = await import("pdf-lib");
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Courier);
    let page = pdf.addPage([612, 792]);
    let y = 752;
    for (const line of text.split(/\r?\n/)) {
      // Standard PDF fonts cannot encode arbitrary Unicode; digits and ASCII bank details stay exact.
      const safe = line.replace(/[^\x20-\x7e]/g, " ");
      for (let i = 0; i < Math.max(1, safe.length); i += 85) {
        if (y < 40) { page = pdf.addPage([612, 792]); y = 752; }
        page.drawText(safe.slice(i, i + 85), { x: 40, y, size: 10, font });
        y -= 14;
      }
    }
    bytes = new Uint8Array(await pdf.save());
  }
  if (bytes.byteLength > BANK_LETTER_MAX_BYTES) throw new Error("The readable copy is over 10 MB. Upload only the bank letter pages.");
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return { contentType: Object.values(DIRECT).includes(type) ? type : "application/pdf", base64: btoa(binary) };
}