import { describe, expect, it } from "vitest";
import { Document, Packer, Paragraph } from "docx";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { assetDocumentReadability, normalizeAssetDocumentReading } from "./asset-document-reader";
import { assetDocumentTextForReading } from "./asset-document-ai.server";

describe("asset document AI reader", () => {
  it("reads supported private asset formats and rejects legacy Office files", () => {
    expect(assetDocumentReadability({ contentType: "application/pdf", fileName: "report.pdf", sizeBytes: 1000 })).toEqual({ ok: true, contentType: "application/pdf" });
    expect(assetDocumentReadability({ contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", fileName: "terms.docx", sizeBytes: 1000 })).toMatchObject({ ok: true });
    expect(assetDocumentReadability({ contentType: "application/msword", fileName: "terms.doc", sizeBytes: 1000 })).toMatchObject({ ok: false, reason: expect.stringContaining("newer Word") });
  });

  it("rejects empty and oversized files before an AI call", () => {
    expect(assetDocumentReadability({ contentType: "application/pdf", fileName: "empty.pdf", sizeBytes: 0 })).toMatchObject({ ok: false, reason: expect.stringContaining("empty") });
    expect(assetDocumentReadability({ contentType: "application/pdf", fileName: "large.pdf", sizeBytes: 11 * 1024 * 1024 })).toMatchObject({ ok: false, reason: expect.stringContaining("10 MB") });
  });

  it("keeps exact source locators, currencies and units", () => {
    const result = normalizeAssetDocumentReading({
      documentType: "Valuation report",
      summary: "The report values the holding as of September 30.",
      keyDetails: [{ label: "Holding", value: "10,000 preferred shares", source: "p. 2" }],
      amounts: [{ label: "Value per share", value: "USD 12.50 per share", source: "p. 4" }],
      importantDates: [{ label: "Value date", value: "September 30, 2026", source: "p. 1" }],
      reviewPoints: [{ text: "The final page is illegible.", source: "p. 8" }],
    }, "Other");
    expect(result.amounts[0]).toEqual({ label: "Value per share", value: "USD 12.50 per share", source: "p. 4" });
    expect(result.keyDetails[0]?.source).toBe("p. 2");
    expect(result.reviewPoints[0]?.text).toContain("illegible");
  });

  it("bounds output and hides common sensitive numbers", () => {
    const result = normalizeAssetDocumentReading({
      documentType: "Other",
      summary: "Tax ID 12-3456789 and SSN 123-45-6789 should not be repeated.",
      keyDetails: [], amounts: [], importantDates: [], reviewPoints: [],
    }, "Other");
    expect(result.summary).not.toContain("12-3456789");
    expect(result.summary).not.toContain("123-45-6789");
    expect(result.summary).toContain("[number hidden]");
  });

  it("marks partial text readings and refuses an empty summary", () => {
    const result = normalizeAssetDocumentReading({ documentType: "Spreadsheet", summary: "Partial reading.", keyDetails: [], amounts: [], importantDates: [], reviewPoints: [] }, "Other", true);
    expect(result.truncated).toBe(true);
    expect(() => normalizeAssetDocumentReading({ summary: "" }, "Other")).toThrow("no summary");
  });

  it("extracts invented Word document text in memory", async () => {
    const buffer = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph("Holding: 10,000 preferred shares"), new Paragraph("Value: USD 12.50 per share")] }] }));
    const result = await assetDocumentTextForReading(new Uint8Array(buffer), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "valuation.docx");
    expect(result.text).toContain("10,000 preferred shares");
    expect(result.text).toContain("USD 12.50 per share");
  });

  it("keeps sheet names and cells when reading an invented workbook", async () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([["Value per share", "USD 12.50"]]), "Valuation");
    const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const result = await assetDocumentTextForReading(new Uint8Array(bytes), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "valuation.xlsx");
    expect(result.text).toContain('Sheet "Valuation"');
    expect(result.text).toContain("A1: Value per share");
    expect(result.text).toContain("B1: USD 12.50");
  });

  it("keeps slide order and notes when reading an invented presentation", async () => {
    const zip = new JSZip();
    zip.file("ppt/slides/slide1.xml", "<p><a:t>Valuation as of September 30</a:t></p>");
    zip.file("ppt/notesSlides/notesSlide1.xml", "<a:t>Confirm the share class</a:t>");
    const bytes = await zip.generateAsync({ type: "uint8array" });
    const result = await assetDocumentTextForReading(bytes, "application/vnd.openxmlformats-officedocument.presentationml.presentation", "valuation.pptx");
    expect(result.text).toContain("Slide 1: Valuation as of September 30");
    expect(result.text).toContain("Speaker notes: Confirm the share class");
  });

  it("reads plain text and refuses blank content", async () => {
    const read = await assetDocumentTextForReading(new TextEncoder().encode("Total value,USD 125000"), "text/csv", "valuation.csv");
    expect(read.text).toContain("USD 125000");
    await expect(assetDocumentTextForReading(new TextEncoder().encode("   "), "text/plain", "blank.txt")).rejects.toThrow("no readable text");
  });
});
