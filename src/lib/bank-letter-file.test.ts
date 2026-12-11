import { describe, expect, it } from "vitest";
import { Document, Packer, Paragraph } from "docx";
import * as XLSX from "xlsx";
import JSZip from "jszip";
import { extractText } from "unpdf";
import { bankLetterType, prepareBankLetter } from "./bank-letter-file";
import { DOCUMENT_KINDS, validateUpload } from "./upload-validation";

async function readPrepared(file: File) {
  const prepared = await prepareBankLetter(file);
  expect(prepared.contentType).toBe("application/pdf");
  const bytes = new Uint8Array(Buffer.from(prepared.base64, "base64"));
  return (await extractText(bytes, { mergePages: true })).text;
}

describe("bank letter formats", () => {
  it.each(["pdf", "png", "jpg", "jpeg", "webp", "docx", "xlsx", "xls", "pptx", "csv", "txt"])("accepts %s even when browser MIME is absent", (ext) => {
    expect(bankLetterType(`Bank Letter.${ext.toUpperCase()}`, 100)).toBeTruthy();
  });
  it.each(["doc", "ppt", "zip", "exe", "heic"])("rejects unsupported %s", (ext) => {
    expect(() => bankLetterType(`letter.${ext}`, 100)).toThrow();
  });
  it("keeps the 10 MB limit and refuses empty files", () => {
    expect(bankLetterType("letter.docx", 10 * 1024 * 1024)).toContain("wordprocessingml");
    expect(() => bankLetterType("letter.docx", 10 * 1024 * 1024 + 1)).toThrow("10 MB");
    expect(() => bankLetterType("letter.txt", 0)).toThrow("empty");
  });
  it("passes original photos through without conversion", async () => {
    const prepared = await prepareBankLetter(new File([new Uint8Array([137, 80, 78, 71])], "letter.png"));
    expect(prepared).toEqual({ contentType: "image/png", base64: "iVBORw==" });
  });
  it("reads Word bank details and leaves the original acceptable for filing", async () => {
    const buffer = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph("Bank: Example Community Bank"), new Paragraph("Account: 001234567890"), new Paragraph("Routing: 021000021")] }] }));
    const file = new File([new Uint8Array(buffer)], "letter.docx");
    const text = await readPrepared(file);
    expect(text).toContain("Example Community Bank");
    expect(text).toContain("001234567890");
    expect(text).toContain("021000021");
    expect(validateUpload(new Uint8Array(await file.arrayBuffer()), file.name, { allowed: DOCUMENT_KINDS, maxBytes: 10 * 1024 * 1024 }).kind).toBe("docx");
  });
  it("reads every spreadsheet sheet while retaining leading zeroes", async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Account", "001234567890"]]), "Account");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Routing", "021000021"]]), "Routing");
    const bytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const text = await readPrepared(new File([bytes], "letter.xlsx"));
    expect(text).toContain('Sheet "Account"');
    expect(text).toContain("001234567890");
    expect(text).toContain("021000021");
  });
  it("reads slide text and speaker notes", async () => {
    const zip = new JSZip();
    zip.file("ppt/slides/slide1.xml", "<p><a:t>Bank: Example Bank</a:t></p>");
    zip.file("ppt/notesSlides/notesSlide1.xml", "<a:t>Routing: 021000021</a:t>");
    const text = await readPrepared(new File([await zip.generateAsync({ type: "arraybuffer" })], "letter.pptx"));
    expect(text).toContain("Example Bank");
    expect(text).toContain("021000021");
  });
  it.each(["csv", "txt"])("reads %s bank details", async (ext) => {
    const text = await readPrepared(new File(["Account,001234567890\nRouting,021000021"], `letter.${ext}`));
    expect(text).toContain("001234567890");
    expect(text).toContain("021000021");
  });
  it("refuses blank extracted text", async () => {
    await expect(prepareBankLetter(new File(["   "], "letter.txt"))).rejects.toThrow("readable text");
  });
});