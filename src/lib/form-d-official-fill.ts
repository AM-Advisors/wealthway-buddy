/**
 * Writes the prepared Form D answers onto the official SEC Form D PDF (which
 * has no fillable fields) at fixed positions. Values come only from the same
 * FDItem layout used by the filled notice; missing answers print "Needs entry".
 * Coordinates are PDF points (origin bottom-left), measured on the bundled form.
 */
import type { FDBlock, FDItem } from "./form-d-layout";

export type FillOp =
  | { kind: "text"; page: number; x: number; y: number; text: string; maxWidth: number; needsEntry?: boolean }
  | { kind: "check"; page: number; x: number; y: number }
  | { kind: "dot"; page: number; x: number; y: number };

const NEEDS = "Needs entry";

const item = (items: FDItem[], n: string) => items.find((i) => i.title.startsWith(n));
const fieldsOf = (blocks: FDBlock[]) => blocks.flatMap((b) => (b.kind === "fields" ? b.fields : []));
const checksOf = (blocks: FDBlock[]) => blocks.filter((b): b is Extract<FDBlock, { kind: "checks" }> => b.kind === "checks");

export function buildOfficialFormDOps(items: FDItem[]): FillOp[] {
  const ops: FillOp[] = [];
  const text = (page: number, x: number, y: number, maxWidth: number, f: { value: string; needsEntry?: boolean } | undefined) => {
    if (!f) return;
    if (f.needsEntry) ops.push({ kind: "text", page, x, y, text: NEEDS, maxWidth, needsEntry: true });
    else if (f.value.trim()) ops.push({ kind: "text", page, x, y, text: f.value, maxWidth });
  };
  const get = (n: string, label: string, nth = 0) => fieldsOf(item(items, n)?.blocks ?? []).filter((f) => f.label === label)[nth];
  const checked = (n: string, label: string) => checksOf(item(items, n)?.blocks ?? []).some((b) => b.options.some((o) => o.label === label && o.checked));
  const groupNeeds = (n: string, groupLabel?: string) => checksOf(item(items, n)?.blocks ?? []).some((b) => b.needsEntry && (groupLabel == null || b.label === groupLabel));
  const box = (page: number, x: number, y: number, on: boolean) => { if (on) ops.push({ kind: "check", page, x, y }); };
  const dot = (page: number, x: number, y: number, on: boolean) => { if (on) ops.push({ kind: "dot", page, x, y }); };
  const flag = (page: number, x: number, y: number, maxWidth = 110) => ops.push({ kind: "text", page, x, y, text: NEEDS, maxWidth, needsEntry: true });

  // Item 1 (page 1)
  text(0, 82, 564, 150, get("1.", "Name of Issuer"));
  if (get("1.", "Previous Name(s)")?.value === "None") box(0, 356, 581, true);
  text(0, 82, 510, 150, get("1.", "Jurisdiction of Incorporation/Organization"));
  const ent: [string, number][] = [["Corporation", 571], ["Limited Partnership", 556], ["Limited Liability Company", 541], ["General Partnership", 514], ["Business Trust", 499], ["Other", 484]];
  for (const [l, y] of ent) box(0, 419, y, checked("1.", l));
  if (groupNeeds("1.", "Entity Type")) flag(0, 436, 466, 90);
  box(0, 77, 444, checked("1.", "Over Five Years Ago"));
  const within = checked("1.", "Within Last Five Years (Specify Year)");
  box(0, 248, 444, within);
  if (within) text(0, 368, 436, 38, get("1.", "Year of Incorporation/Organization"));
  box(0, 419, 444, checked("1.", "Yet to Be Formed"));
  if (groupNeeds("1.", "Year of Incorporation/Organization")) flag(0, 82, 430, 150);

  // Item 2
  text(0, 82, 336, 205, get("2.", "Street Address 1"));
  text(0, 316, 336, 205, get("2.", "Street Address 2"));
  text(0, 82, 281, 105, get("2.", "City"));
  text(0, 206, 281, 92, get("2.", "State/Province/Country"));
  text(0, 316, 281, 60, get("2.", "ZIP/Postal Code"));
  text(0, 395, 281, 125, get("2.", "Phone No. of Issuer"));

  // Item 3: first person on page 1/2, the next three on the continuation page.
  const blocks3 = item(items, "3.")?.blocks ?? [];
  type Slot = { page: number; top: number; street: number; city: number; rel: [number, number] };
  const slots: Slot[] = [
    { page: 0, top: 201, street: 152, city: 101, rel: [1, 703] },
    { page: 14, top: 612, street: 565, city: 519, rel: [14, 491] },
    { page: 14, top: 425, street: 378, city: 332, rel: [14, 304] },
    { page: 14, top: 238, street: 190, city: 144, rel: [14, 117] },
  ];
  const people: { f: FDBlock; c?: FDBlock }[] = [];
  for (let k = 0; k < blocks3.length; k++) { const b = blocks3[k]!; if (b.kind === "fields") people.push({ f: b, ...(blocks3[k + 1]?.kind === "checks" ? { c: blocks3[k + 1]! } : {}) }); }
  people.slice(0, slots.length).forEach((p, idx) => {
    const s = slots[idx]!;
    const fs = p.f.kind === "fields" ? p.f.fields : [];
    const g = (l: string) => fs.find((f) => f.label === l);
    if (fs.length === 1) { text(s.page, 82, s.top, 400, fs[0]); return; }
    text(s.page, 82, s.top, 150, g("Last Name")); text(s.page, 248, s.top, 150, g("First Name")); text(s.page, 411, s.top, 110, g("Middle Name"));
    text(s.page, 82, s.street, 205, g("Street Address 1")); text(s.page, 316, s.street, 205, g("Street Address 2"));
    text(s.page, 82, s.city, 105, g("City")); text(s.page, 206, s.city, 92, g("State/Province/Country")); text(s.page, 316, s.city, 60, g("ZIP/Postal Code"));
    const opts = p.c?.kind === "checks" ? p.c.options : [];
    const on = (l: string) => opts.some((o) => o.label === l && o.checked);
    box(s.rel[0], 162, s.rel[1], on("Executive Officer")); box(s.rel[0], 291, s.rel[1], on("Director")); box(s.rel[0], 372, s.rel[1], on("Promoter"));
  });
  if (people.length > 1) box(1, 345, 646, true);
  if (people.length > slots.length) ops.push({ kind: "text", page: 14, x: 72, y: 80, text: `${people.length - slots.length} more related person(s) on file: attach another Item 3 Continuation Page.`, maxWidth: 460, needsEntry: true });

  // Item 4 (page 2)
  dot(1, 81, 583, checked("4.", "Banking & Financial Services"));
  box(1, 92, 506, checked("4.", "Pooled Investment Fund"));
  const funds: [string, number][] = [["Hedge Fund", 448], ["Private Equity Fund", 433], ["Venture Capital Fund", 419], ["Other Investment Fund", 404]];
  for (const [l, y] of funds) dot(1, 108, y + 3, checked("4.", l));
  dot(1, 122, 358, checked("4.", "Yes"));
  dot(1, 157, 358, checked("4.", "No"));
  // Item 5: aggregate net asset value column
  const nav: [string, number][] = [["No Aggregate Net Asset Value", 243], ["$1 - $5,000,000", 228], ["$5,000,001 - $25,000,000", 214], ["$25,000,001 - $50,000,000", 199], ["$50,000,001 - $100,000,000", 184], ["Over $100,000,000", 170], ["Decline to Disclose", 155], ["Not Applicable", 140]];
  for (const [l, y] of nav) dot(1, 359, y + 3, checked("5.", l));

  // Item 6-11 (page 3)
  const ex: [string, number][] = [["Rule 504(b)(1)", 670], ["Rule 506(b)", 610], ["Rule 506(c)", 595], ["Securities Act Section 4(a)(5)", 580]];
  for (const [l, y] of ex) box(2, 77, y, checked("6.", l));
  if (groupNeeds("6.")) flag(2, 82, 565, 150);
  dot(2, 78, 528, checked("7.", "New Notice"));
  dot(2, 252, 528, checked("7.", "Amendment"));
  const fsd = get("7.", "Date of First Sale");
  if (fsd) text(2, 252, 503, 100, fsd);
  box(2, 399, 499, checked("7.", "First Sale Yet to Occur"));
  box(2, 399, 446, checked("8.", "Yes")); box(2, 471, 446, checked("8.", "No"));
  box(2, 77, 398, checked("9.", "Equity")); box(2, 77, 382, checked("9.", "Debt"));
  box(2, 302, 398, checked("9.", "Pooled Investment Fund Interests")); box(2, 302, 340, checked("9.", "Other (describe)"));
  box(2, 370, 258, checked("10.", "Yes")); box(2, 421, 258, checked("10.", "No"));
  text(2, 350, 122, 180, get("11.", "Minimum investment accepted from any outside investor ($ USD)"));

  // Item 12 (page 4)
  const recip = get("12.", "Recipient");
  text(3, 82, 666, 160, recip);
  text(3, 261, 666, 175, get("12.", "Recipient CRD Number"));
  if (get("12.", "(Associated) Broker or Dealer")?.value === "None") box(3, 211, 645, true);
  text(3, 261, 629, 175, get("12.", "Broker or Dealer CRD Number"));
  const sol = get("12.", "State(s) of Solicitation")?.value ?? "";
  if (/all states/i.test(sol)) box(3, 219, 499, true);
  else {
    const grid: string[][] = [["AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID"], ["IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO"], ["MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA"], ["RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "PR"]];
    const ys = [480, 463, 446, 429];
    const picked = new Set(sol.split(/[,;]/).map((s) => s.trim().toUpperCase()));
    grid.forEach((row, r) => row.forEach((st, c) => box(3, 77 + c * 36, ys[r]!, picked.has(st))));
  }

  // Item 13
  const offer = get("13.", "Total Offering Amount ($ USD)");
  if (offer?.value === "Indefinite") box(3, 482, 347, true); else text(3, 234, 345, 180, offer);
  text(3, 234, 309, 180, get("13.", "Total Amount Sold ($ USD)"));
  const rem = get("13.", "Total Remaining to be Sold ($ USD)");
  if (rem?.value === "Indefinite") box(3, 482, 273, true); else text(3, 234, 271, 180, rem);

  // Item 14-16 (page 5)
  const nonAcc = fieldsOf(item(items, "14.")?.blocks ?? []).find((f) => /non-accredited/i.test(f.label));
  if (nonAcc?.needsEntry) flag(4, 453, 648, 85);
  else if (nonAcc) text(4, 453, 648, 85, { value: "0" });
  text(4, 453, 561, 85, get("14.", "Total number of investors who already have invested in the offering"));
  text(4, 350, 457, 120, get("15.", "Sales Commissions ($ USD)"));
  text(4, 350, 428, 120, get("15.", "Finders' Fees ($ USD)"));
  text(4, 367, 297, 100, get("16.", "Gross proceeds used for payments to persons named in Item 3 ($ USD)"));

  // Signature (page 6)
  text(5, 82, 323, 205, get("Signature", "Issuer"));
  text(5, 316, 323, 205, get("Signature", "Name of Signer"));
  text(5, 82, 271, 205, get("Signature", "Signature"));
  text(5, 316, 271, 205, get("Signature", "Title"));
  text(5, 278, 228, 32, { value: people.length > 1 ? "1" : "0" });
  text(5, 438, 221, 88, get("Signature", "Date"));
  return ops;
}

/** Overlays the ops onto the official blank Form D bytes. */
export async function fillOfficialFormD(blank: Uint8Array | ArrayBuffer, items: FDItem[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.load(blank);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  const clean = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\x7E]/g, "-");
  for (const op of buildOfficialFormDOps(items)) {
    const page = pages[op.page];
    if (!page) continue;
    if (op.kind === "text") {
      let size = 9; const t = clean(op.text);
      while (size > 5.5 && font.widthOfTextAtSize(t, size) > op.maxWidth) size -= 0.5;
      let s = t; while (s && font.widthOfTextAtSize(s, size) > op.maxWidth) s = s.slice(0, -1);
      page.drawText(s, { x: op.x, y: op.y, size, font: op.needsEntry ? bold : font, color: op.needsEntry ? rgb(0.75, 0.1, 0.1) : rgb(0.05, 0.05, 0.3) });
    } else if (op.kind === "check") {
      page.drawText("X", { x: op.x + 1.4, y: op.y + 2, size: 8.5, font: bold, color: rgb(0.05, 0.05, 0.3) });
    } else {
      page.drawCircle({ x: op.x - 1, y: op.y + 4, size: 2.6, color: rgb(0.05, 0.05, 0.3) });
    }
  }
  return doc.save();
}
