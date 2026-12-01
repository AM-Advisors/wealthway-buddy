import type { FDItem } from "./form-d-layout";

/** Draws a filled Form D in the EDGAR printed-notice layout from fund records. */
export async function renderFilledFormDPdf(items: FDItem[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 40, CW = W - M * 2;
  const ink = rgb(0.1, 0.1, 0.1), grey = rgb(0.4, 0.4, 0.4), red = rgb(0.75, 0.1, 0.1), line = rgb(0.6, 0.6, 0.6);
  const clean = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\x7E]/g, "-");
  let page = doc.addPage([W, H]);
  let y = H - M;
  const need = (h: number) => { if (y - h < M + 20) { page = doc.addPage([W, H]); y = H - M; } };
  const fit = (s: string, f: typeof font, size: number, w: number) => { let t = clean(s); while (t && f.widthOfTextAtSize(t, size) > w) t = t.slice(0, -1); return t; };
  const wrap = (s: string, f: typeof font, size: number, w: number) => {
    const out: string[] = []; let cur = "";
    for (const word of clean(s).split(" ")) { const t = cur ? `${cur} ${word}` : word; if (f.widthOfTextAtSize(t, size) > w && cur) { out.push(cur); cur = word; } else cur = t; }
    if (cur) out.push(cur); return out;
  };

  // Header, as on the EDGAR notice
  page.drawText("FORM D", { x: M, y: y - 14, size: 14, font: bold, color: ink });
  page.drawText("Notice of Exempt Offering of Securities", { x: M, y: y - 28, size: 9, font, color: ink });
  page.drawText("UNITED STATES SECURITIES AND EXCHANGE COMMISSION", { x: 175, y: y - 14, size: 8, font: bold, color: ink });
  page.drawText("Washington, D.C. 20549", { x: 240, y: y - 26, size: 8, font, color: ink });
  page.drawRectangle({ x: W - M - 120, y: y - 40, width: 120, height: 40, borderColor: line, borderWidth: 0.6 });
  page.drawText("OMB APPROVAL", { x: W - M - 112, y: y - 12, size: 7, font: bold, color: ink });
  page.drawText("OMB Number: 3235-0076", { x: W - M - 112, y: y - 23, size: 7, font, color: ink });
  page.drawText("Est. burden hours per response: 4.0", { x: W - M - 112, y: y - 33, size: 6, font, color: ink });
  y -= 52;
  for (const l of wrap("Intentional misstatements or omissions of fact constitute federal criminal violations. See 18 U.S.C. 1001.", font, 7, CW)) { page.drawText(l, { x: M, y: y - 7, size: 7, font, color: grey }); y -= 9; }
  y -= 4;

  for (const item of items) {
    need(40);
    page.drawText(clean(item.title), { x: M, y: y - 11, size: 11, font: bold, color: ink });
    page.drawLine({ start: { x: M, y: y - 15 }, end: { x: W - M, y: y - 15 }, thickness: 0.8, color: ink });
    y -= 22;
    for (const b of item.blocks) {
      if (b.kind === "fields") {
        let col = 0, rowH = 30;
        need(rowH);
        for (const f of b.fields) {
          const span = f.span ?? 1;
          if (col + span > 4) { y -= rowH; col = 0; need(rowH); }
          const x = M + (CW / 4) * col, w = (CW / 4) * span - 8;
          if (f.label) {
            page.drawText(fit(f.label, font, 7, w), { x, y: y - 7, size: 7, font, color: grey });
            page.drawRectangle({ x, y: y - 26, width: w, height: 16, borderColor: f.needsEntry ? red : line, borderWidth: 0.6 });
            const v = f.needsEntry ? "Needs entry" : f.value;
            page.drawText(fit(v, f.needsEntry ? font : bold, 9, w - 8), { x: x + 4, y: y - 21, size: 9, font: f.needsEntry ? font : bold, color: f.needsEntry ? red : ink });
          }
          col += span;
        }
        y -= rowH + 4;
      } else {
        if (b.label) { const ls = wrap(b.label + (b.needsEntry ? "  (needs entry)" : ""), font, 8, CW); need(ls.length * 10 + 14); for (const l of ls) { page.drawText(l, { x: M, y: y - 8, size: 8, font, color: b.needsEntry ? red : grey }); y -= 10; } y -= 3; }
        else if (b.needsEntry) { need(12); page.drawText("Needs entry", { x: M, y: y - 8, size: 8, font, color: red }); y -= 12; }
        const cols = b.columns ?? 2, cw = CW / cols;
        b.options.forEach((o, n) => {
          const c = n % cols;
          if (c === 0) need(14);
          const x = M + c * cw + (o.indent ? 14 : 0);
          page.drawRectangle({ x, y: y - 10, width: 9, height: 9, borderColor: ink, borderWidth: 0.7, ...(o.checked ? { color: rgb(0.08, 0.15, 0.28) } : {}) });
          page.drawText(fit(o.label, o.checked ? bold : font, 8.5, cw - 20), { x: x + 14, y: y - 9, size: 8.5, font: o.checked ? bold : font, color: ink });
          if (c === cols - 1 || n === b.options.length - 1) y -= 14;
        });
        y -= 6;
      }
    }
    y -= 6;
  }
  const pages = doc.getPages();
  pages.forEach((p, n) => p.drawText(`Form D prepared from fund records for review before filing on EDGAR. Not a submitted filing.   Page ${n + 1} of ${pages.length}`, { x: M, y: 22, size: 7, font, color: grey }));
  return doc.save();
}
