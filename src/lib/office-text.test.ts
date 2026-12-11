import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { GOOGLE_SHEET_MIME, PPTX_MIME, XLSX_MIME, legacyOfficeHint, officeTextParts, officeTypeForName, sheetRowsToText } from "./office-text";
import { readableAs } from "./drive-picker-model";

describe("office text", () => {
  it("labels cells with references", () => {
    expect(sheetRowsToText("Terms", [["Minimum", "$1,000,000"], [null, "x"]])).toBe('Sheet "Terms"\nA1: Minimum | B1: $1,000,000\nB2: x');
  });
  it("reads every sheet of a workbook", async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Fee", "2%"]]), "Economics");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Carry", "20%"]]), "Carry");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const parts = await officeTextParts(buf, XLSX_MIME, "t.xlsx");
    expect(parts).toHaveLength(2);
    expect(parts[1]).toContain('Sheet "Carry"\nA1: Carry | B1: 20%');
  });
  it("reads slides in order with notes", async () => {
    const zip = new JSZip();
    zip.file("ppt/slides/slide10.xml", "<p><a:t>Ten</a:t></p>");
    zip.file("ppt/slides/slide2.xml", "<p><a:t>Fund &amp; terms</a:t></p>");
    zip.file("ppt/notesSlides/notesSlide2.xml", "<a:t>Say this</a:t>");
    const parts = await officeTextParts(await zip.generateAsync({ type: "arraybuffer" }), PPTX_MIME, "d.pptx");
    expect(parts[0]).toMatch(/Slide 2: Fund & terms\nSpeaker notes: Say this\n\nSlide 10: Ten/);
  });
  it("recognizes types and old formats", () => {
    expect(officeTypeForName("A.XLSX")).toBe(XLSX_MIME);
    expect(legacyOfficeHint("deck.ppt")).toMatch(/pptx/);
    expect(readableAs(GOOGLE_SHEET_MIME, null, { allowDocx: true })).toEqual({ ok: true, as: XLSX_MIME });
    expect(readableAs(GOOGLE_SHEET_MIME, null).ok).toBe(false);
  });
});
