import { saleTotalCents, type DeductionItem } from "@/lib/distributions-inkind-model";
import logo from "@/assets/logo-navy.png.asset.json";

/** Harmonious-branded distribution sheet. Brand values are PDF colors, not UI tokens. */
const NAVY: [number, number, number] = [20, 38, 71];
const TEAL: [number, number, number] = [93, 198, 209];
const INK: [number, number, number] = [34, 31, 32];
const MUTED: [number, number, number] = [110, 116, 128];
const usd = (c: number | null | undefined) => ((c ?? 0) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

type Batch = {
  id: string; title: string | null; kind: string; paymentDate: string | null; cashCents: number; status: string;
  shareIssuer?: string | null; shareClass?: string | null; shareCount?: number | null;
  harmoniousFeeCents: number; custodianCostCents: number; feePaidOn?: string | null;
  saleShareCount?: number | null; salePricePerShare?: number | null;
};
type Row = { investor: string; ownershipPct: number; cashCents: number; shares?: number | null; withholdingCents: number; netCents: number };

async function logoData(): Promise<string | null> {
  try {
    const blob = await (await fetch((logo as { url: string }).url)).blob();
    return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(null); r.readAsDataURL(blob); });
  } catch { return null; }
}

export async function buildDistributionSheetPdf(b: Batch, rows: Row[], o: { hasCash: boolean; hasShares: boolean }, deductions: DeductionItem[] = []): Promise<{ blob: Blob; filename: string }> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 48;
  const img = await logoData();

  const header = () => {
    if (img) { const p = doc.getImageProperties(img); const h = 26; doc.addImage(img, "PNG", M, 34, (p.width / p.height) * h, h); }
    else { doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.setTextColor(...NAVY); doc.text("Harmonious", M, 54); }
    doc.setDrawColor(...TEAL); doc.setLineWidth(2); doc.line(M, 72, W - M, 72);
  };
  const footer = (page: number) => {
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...MUTED);
    doc.text("Prepared by Harmonious · harmonious.co · Confidential", M, H - 28);
    doc.text(`Page ${page}`, W - M, H - 28, { align: "right" });
  };

  header();
  doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(...NAVY);
  doc.text("Distribution Sheet", M, 106);
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(...INK);
  doc.text(b.title ?? "Distribution", M, 124);

  // Summary cards
  const totalNet = rows.reduce((s, r) => s + r.netCents, 0);
  const cards: [string, string][] = [
    ["Payment date", b.paymentDate ?? "Not set"],
    [o.hasCash ? "Cash to investors" : "Shares", o.hasCash ? usd(b.cashCents) : (b.shareCount ?? 0).toLocaleString()],
    ["Investors", String(rows.length)],
    ["Harmonious fee", `${usd(b.harmoniousFeeCents + b.custodianCostCents)}${b.feePaidOn ? " · paid" : ""}`],
  ];
  const cw = (W - 2 * M - 3 * 10) / 4;
  cards.forEach(([k, v], i) => {
    const x = M + i * (cw + 10);
    doc.setFillColor(242, 246, 250); doc.roundedRect(x, 140, cw, 52, 6, 6, "F");
    doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text(k.toUpperCase(), x + 10, 158);
    doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...NAVY); doc.text(v, x + 10, 178);
    doc.setFont("helvetica", "normal");
  });

  let y = 220, page = 1;
  const saleTotal = saleTotalCents(b.saleShareCount, b.salePricePerShare);
  if (saleTotal != null) {
    doc.setFillColor(...TEAL); doc.rect(M, 204, 3, 30, "F");
    doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text("SALE DETAILS", M + 12, 214);
    doc.setFont("helvetica", "bold"); doc.setFontSize(10.5); doc.setTextColor(...NAVY);
    const price = b.salePricePerShare!.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
    doc.text(`${b.saleShareCount!.toLocaleString()} shares sold  ·  ${price} per share  ·  ${usd(saleTotal)} total`, M + 12, 229);
    doc.setFont("helvetica", "normal");
    y = 252;
  }
  // Table
  const cols: { h: string; w: number; a?: "right"; v: (r: Row) => string }[] = [
    { h: "Investor", w: 0, v: (r) => r.investor },
    { h: "Share", w: 60, a: "right", v: (r) => `${r.ownershipPct.toFixed(2)}%` },
    ...(o.hasCash ? [{ h: "Gross", w: 86, a: "right" as const, v: (r: Row) => usd(r.cashCents) }] : []),
    ...(o.hasShares ? [{ h: "Shares", w: 70, a: "right" as const, v: (r: Row) => (r.shares ?? 0).toLocaleString() }] : []),
    { h: "Withholding", w: 76, a: "right", v: (r) => usd(r.withholdingCents) },
    { h: "Net", w: 86, a: "right", v: (r) => usd(r.netCents) },
  ];
  const fixed = cols.reduce((s, c) => s + c.w, 0);
  cols[0]!.w = W - 2 * M - fixed;
  const head = () => {
    doc.setFillColor(...NAVY); doc.rect(M, y, W - 2 * M, 22, "F");
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(255, 255, 255);
    let x = M; for (const c of cols) { doc.text(c.h, c.a ? x + c.w - 8 : x + 8, y + 15, { align: c.a ?? "left" }); x += c.w; }
    y += 22; doc.setFont("helvetica", "normal");
  };
  head();
  rows.forEach((r, i) => {
    if (y > H - 110) { footer(page); doc.addPage(); page++; header(); y = 96; head(); }
    if (i % 2) { doc.setFillColor(247, 249, 251); doc.rect(M, y, W - 2 * M, 20, "F"); }
    doc.setFontSize(9); doc.setTextColor(...INK);
    let x = M;
    for (const c of cols) {
      const t = c === cols[0] ? doc.splitTextToSize(c.v(r), c.w - 16)[0] : c.v(r);
      doc.text(t, c.a ? x + c.w - 8 : x + 8, y + 13.5, { align: c.a ?? "left" }); x += c.w;
    }
    y += 20;
  });
  doc.setDrawColor(...TEAL); doc.setLineWidth(1.5); doc.line(M, y, W - M, y);
  doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...NAVY);
  doc.text("Total to investors", M + 8, y + 16);
  doc.text(usd(totalNet), W - M - 8, y + 16, { align: "right" });
  y += 40;

  if (deductions.length) {
    if (y > H - 160) { footer(page); doc.addPage(); page++; header(); y = 96; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...NAVY); doc.text("Fees and deductions", M, y); y += 10;
    doc.setFillColor(...NAVY); doc.rect(M, y, W - 2 * M, 20, "F");
    doc.setFontSize(9); doc.setTextColor(255, 255, 255);
    doc.text("Item", M + 8, y + 13.5); doc.text("Status", M + 260, y + 13.5); doc.text("Amount", W - M - 8, y + 13.5, { align: "right" });
    y += 20; doc.setFont("helvetica", "normal");
    deductions.forEach((d, i) => {
      if (y > H - 80) { footer(page); doc.addPage(); page++; header(); y = 96; }
      if (i % 2) { doc.setFillColor(247, 249, 251); doc.rect(M, y, W - 2 * M, 20, "F"); }
      doc.setTextColor(...INK);
      doc.text(doc.splitTextToSize(d.label, 240)[0], M + 8, y + 13.5);
      doc.text(d.kind === "carry" ? "To the general partner" : d.paidOn ? `Already paid ${d.paidOn}` : "Deducted before split", M + 260, y + 13.5);
      doc.text(usd(d.amountCents), W - M - 8, y + 13.5, { align: "right" });
      y += 20;
    });
    y += 20;
  }
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
  const notes = [
    "Fees marked already paid were paid by the fund earlier and are not taken from investors' amounts. Unpaid fees were deducted before the split.",
    "Carried interest follows the fund agreement: each investor first receives their capital contribution back, then any balance is shared with the general partner.",
    "Shares are each investor's portion of the total paid in. Payments are made only after approval and verified bank details.",
  ];
  for (const n of notes) { const l = doc.splitTextToSize(n, W - 2 * M); if (y > H - 60) { footer(page); doc.addPage(); page++; header(); y = 96; } doc.text(l, M, y); y += l.length * 11 + 4; }
  footer(page);
  const filename = `distribution-sheet-${(b.title ?? b.id.slice(0, 8)).replace(/[^\w-]+/g, "-").toLowerCase()}.pdf`;
  return { blob: doc.output("blob"), filename };
}

export async function downloadDistributionSheetPdf(...args: Parameters<typeof buildDistributionSheetPdf>) {
  const { deliverFile } = await import("@/lib/deliver-file");
  const { blob, filename } = await buildDistributionSheetPdf(...args);
  await deliverFile(blob, filename);
}
