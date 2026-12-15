import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

/** Plain record pages (signature records, commitment updates) in Harmonious colors. Pure. */
export type RecordSection = { heading: string; lines: string[] };

const NAVY = rgb(0x14 / 255, 0x26 / 255, 0x47 / 255);
const TEAL = rgb(0x5d / 255, 0xc6 / 255, 0xd1 / 255);
const INK = rgb(0x22 / 255, 0x1f / 255, 0x20 / 255);
const W = 612, H = 792, M = 56;

/** Standard PDF fonts only cover Latin-1; swap typographic marks and drop the rest. */
export function pdfSafe(text: string): string {
  return String(text ?? "")
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...").replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "");
}

export function wrapText(text: string, width: (s: string) => number, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of pdfSafe(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && width(next) > max) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

export async function buildRecordPdf(input: { title: string; subtitle?: string | null; sections: RecordSection[]; footer?: string | null; appendTo?: Uint8Array | null }): Promise<Uint8Array> {
  let pdf: PDFDocument;
  try { pdf = input.appendTo ? await PDFDocument.load(input.appendTo) : await PDFDocument.create(); }
  catch { pdf = await PDFDocument.create(); }
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const footer = (p: PDFPage) => { if (input.footer) p.drawText(pdfSafe(input.footer).slice(0, 140), { x: M, y: 32, size: 8, font: regular, color: INK }); };
  const room = (need: number) => { if (y - need < 56) { footer(page); page = pdf.addPage([W, H]); y = H - M; } };
  const write = (text: string, font: PDFFont, size: number, color = INK, gap = 4) => {
    for (const l of wrapText(text, (s) => font.widthOfTextAtSize(s, size), W - M * 2)) {
      room(size + gap);
      page.drawText(l, { x: M, y: y - size, size, font, color });
      y -= size + gap;
    }
  };
  write("Harmonious", bold, 11, NAVY, 6);
  write(input.title, bold, 18, NAVY, 6);
  if (input.subtitle) write(input.subtitle, regular, 10, INK, 6);
  page.drawRectangle({ x: M, y: y - 4, width: W - M * 2, height: 2, color: TEAL });
  y -= 18;
  for (const s of input.sections) {
    room(40);
    write(s.heading, bold, 11, NAVY, 5);
    for (const l of s.lines) write(l, regular, 10, INK, 4);
    y -= 10;
  }
  footer(page);
  return pdf.save();
}
