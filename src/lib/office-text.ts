// Turns spreadsheets, slide decks and text files into labeled plain text for the setup AI reader.
// Runs in the browser; nothing is stored.

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const XLS_MIME = "application/vnd.ms-excel";
export const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
export const ODS_MIME = "application/vnd.oasis.opendocument.spreadsheet";
export const ODP_MIME = "application/vnd.oasis.opendocument.presentation";
export const ODT_MIME = "application/vnd.oasis.opendocument.text";
export const GOOGLE_SHEET_MIME = "application/vnd.google-apps.spreadsheet";
export const GOOGLE_SLIDES_MIME = "application/vnd.google-apps.presentation";

const SHEETS = [XLSX_MIME, XLS_MIME, ODS_MIME, "text/csv"];
const SLIDES = [PPTX_MIME, ODP_MIME];
const TEXT = ["text/plain", "application/rtf", "text/rtf", ODT_MIME];
export const OFFICE_MIMES: readonly string[] = [...SHEETS, ...SLIDES, ...TEXT];
export const OFFICE_ACCEPT = ".xlsx,.xls,.csv,.ods,.pptx,.odp,.txt,.rtf,.odt";

const BY_EXT: Record<string, string> = { xlsx: XLSX_MIME, xls: XLS_MIME, csv: "text/csv", ods: ODS_MIME, pptx: PPTX_MIME, odp: ODP_MIME, txt: "text/plain", rtf: "application/rtf", odt: ODT_MIME };
/** Office type from a file name, or null. */
export function officeTypeForName(name: string): string | null {
  return BY_EXT[name.toLowerCase().split(".").pop() ?? ""] ?? null;
}
/** Old binary formats we can't open. */
export function legacyOfficeHint(name: string): string | null {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "ppt") return "Old PowerPoint files can't be read. Save it as .pptx and try again.";
  if (ext === "doc") return "Old Word files can't be read. Save it as .docx and try again.";
  return null;
}

const PART_CHARS = 200_000;
/** Split long text into labeled chunks the AI can take. */
export function chunkText(text: string, label: string): string[] {
  if (text.length <= PART_CHARS) return [text];
  const out: string[] = [];
  for (let i = 0; i < text.length; i += PART_CHARS) out.push(`${label} (continued, part ${out.length + 1})\n${text.slice(i, i + PART_CHARS)}`);
  return out;
}

/** Rows from one sheet as "A1: value | B1: value" lines, empty cells skipped. */
export function sheetRowsToText(name: string, rows: unknown[][]): string {
  const col = (n: number) => { let s = ""; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const lines = rows.map((r, ri) => r.map((v, ci) => (v == null || String(v).trim() === "" ? null : `${col(ci)}${ri + 1}: ${String(v).trim()}`)).filter(Boolean).join(" | ")).filter(Boolean);
  return `Sheet "${name}"\n${lines.join("\n")}`;
}

/** Paragraph and table text from a Word document's main XML part. */
export function wordXmlToText(xml: string): string {
  const text = xml
    .replace(/<w:tab\b[^>]*\/?>(?:<\/w:tab>)?/g, "\t")
    .replace(/<w:br\b[^>]*\/?>(?:<\/w:br>)?/g, "\n")
    .replace(/<\/w:tc>/g, "\t")
    .replace(/<\/w:(?:p|tr)>/g, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeXml(text).split("\n").map((line) => line.replace(/[\t ]+$/g, "").trim()).filter(Boolean).join("\n");
}

/** Plain text from slide XML (a:t runs, or text:p for OpenDocument). */
export function slideXmlToText(xml: string): string {
  const runs = [...xml.matchAll(/<(?:a:t|text:span|text:p)[^>]*>([^<]*)</g)].map((m) => decodeXml(m[1]!)).filter((t) => t.trim());
  return runs.join(" ").replace(/\s+/g, " ").trim();
}
function decodeXml(s: string) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&amp;/g, "&");
}
/** Very small RTF to text: drops control words and groups. */
export function rtfToText(rtf: string): string {
  return rtf.replace(/\\par[d]?/g, "\n").replace(/\{\\\*[^}]*\}/g, "").replace(/\\'[0-9a-f]{2}/gi, "").replace(/\\[a-z]+-?\d* ?/gi, "").replace(/[{}]/g, "").replace(/\n{3,}/g, "\n\n").trim();
}

/** Labeled text parts for one office file. Throws a plain reason when nothing is readable. */
export async function officeTextParts(buf: ArrayBuffer, mime: string, fileName: string): Promise<string[]> {
  let text = "";
  if (SHEETS.includes(mime)) {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(buf, { type: "array", cellDates: true });
    const parts = wb.SheetNames.map((n) => sheetRowsToText(n, XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[n]!, { header: 1, blankrows: false, raw: false })));
    const out = parts.filter((p) => p.includes("\n") && p.split("\n")[1]).flatMap((p) => chunkText(p, p.split("\n")[0]!));
    if (!out.length) throw new Error("This spreadsheet has no readable cells.");
    return out.map((p) => `File "${fileName}". Cite the sheet name and cell in sources.\n${p}`);
  }
  if (SLIDES.includes(mime) || mime === ODT_MIME) {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(buf);
    if (mime === PPTX_MIME) {
      const num = (p: string) => Number(p.match(/(\d+)\.xml$/)?.[1] ?? 0);
      const slides = Object.keys(zip.files).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort((a, b) => num(a) - num(b));
      const blocks: string[] = [];
      for (const p of slides) {
        const n = num(p);
        const body = slideXmlToText(await zip.file(p)!.async("string"));
        const notesFile = zip.file(`ppt/notesSlides/notesSlide${n}.xml`);
        const notes = notesFile ? slideXmlToText(await notesFile.async("string")) : "";
        if (body || notes) blocks.push(`Slide ${n}: ${body}${notes ? `\nSpeaker notes: ${notes}` : ""}`);
      }
      text = blocks.join("\n\n");
    } else {
      const c = zip.file("content.xml");
      text = c ? slideXmlToText(await c.async("string")) : "";
    }
  } else if (mime === "application/rtf" || mime === "text/rtf") {
    text = rtfToText(new TextDecoder().decode(buf));
  } else {
    text = new TextDecoder().decode(buf);
  }
  if (!text.trim()) throw new Error("This file has no readable text.");
  const head = SLIDES.includes(mime) ? `File "${fileName}". Cite the slide number in sources.` : `File "${fileName}".`;
  return chunkText(text, head).map((p) => `${head}\n${p}`);
}
