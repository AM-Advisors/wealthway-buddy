import { saleTotalCents, enrichDistributionRows, returnPct, bankReconciliation, gainCents, type DeductionItem } from "@/lib/distributions-inkind-model";
import logo from "@/assets/logo-navy.png.asset.json";

/** Harmonious-branded distribution sheet and per-investor statements. Brand values are PDF colors, not UI tokens. */
const NAVY: [number, number, number] = [20, 38, 71];
const TEAL: [number, number, number] = [93, 198, 209];
const INK: [number, number, number] = [34, 31, 32];
const MUTED: [number, number, number] = [110, 116, 128];
const usd = (c: number | null | undefined) => ((c ?? 0) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const perShare = (p: number) => p.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const longDate = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "Not set");
/** Planned timing for the sheet: every chosen date, never the manager's internal note. */
const plannedText = (b: { paymentDate: string | null; payoutTiming?: string | null; payoutDates?: string[] }, tbc: string) =>
  b.payoutTiming === "as_ready" ? "As each investor's bank details are confirmed"
    : b.payoutTiming === "set_dates" && b.payoutDates?.length ? b.payoutDates.map(longDate).join(", ")
      : b.payoutTiming === "other" ? tbc
        : b.paymentDate ? longDate(b.paymentDate) : tbc;
const pct = (p: number | null) => (p == null ? "-" : `${p.toFixed(1)}%`);
const slug = (s: string) => s.replace(/[^\w-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").toLowerCase();

type Batch = {
  payoutTiming?: string | null; payoutDates?: string[];
  id: string; title: string | null; kind: string; paymentDate: string | null; cashCents: number; status: string;
  shareIssuer?: string | null; shareClass?: string | null; shareCount?: number | null;
  harmoniousFeeCents: number; custodianCostCents: number; feePaidOn?: string | null;
  saleShareCount?: number | null; salePricePerShare?: number | null; saleProceedsCents?: number | null;
  saleCompany?: string | null; saleShareClass?: string | null; saleDate?: string | null; saleBuyer?: string | null;
  openingBalanceCents?: number | null; bankBalanceCents?: number | null; bankBalanceOn?: string | null;
  preparedAt?: string | null; actualSentDates?: string[];
  finalApproved?: boolean;
};
type Row = {
  actualSentDates?: string[];
  /** The set date chosen by or for this investor. */
  payoutDateChoice?: string | null;
  investor: string; ownershipPct: number; cashCents: number; shares?: number | null; withholdingCents: number; netCents: number;
  paidInCents?: number; priorDistributionsCents?: number; destination?: string | null;
};
export type SheetExtra = {
  fundName: string;
  carry: { pct: number; returnOfCapitalFirst: boolean } | null;
  approvals: { step: string; by: string | null; at: string | null }[];
};

async function logoData(): Promise<string | null> {
  try {
    const blob = await (await fetch((logo as { url: string }).url)).blob();
    return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(null); r.readAsDataURL(blob); });
  } catch { return null; }
}

const isDraft = (b: Batch) => !b.finalApproved && !["approved", "executing", "completed"].includes(b.status);
const TBC = "To be confirmed with fund manager";
/** Paid only once an investor payment is recorded; before that every amount is a proposal. */
export const isPaidOut = (b: { actualSentDates?: string[] }) => (b.actualSentDates?.length ?? 0) > 0;
const saleProceeds = (b: Batch) => b.saleProceedsCents ?? saleTotalCents(b.saleShareCount, b.salePricePerShare);

async function newDoc(options: { orientation?: "portrait" | "landscape" } = {}) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter", orientation: options.orientation ?? "portrait" });
  const img = await logoData();
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 48;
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
  const watermark = () => {
    const g = (doc as any).GState ? new (doc as any).GState({ opacity: 0.08 }) : null;
    if (g) (doc as any).setGState(g);
    doc.setFont("helvetica", "bold"); doc.setFontSize(110); doc.setTextColor(...NAVY);
    doc.text("DRAFT", W / 2, H / 2 + 40, { align: "center", angle: 35 });
    if (g) (doc as any).setGState(new (doc as any).GState({ opacity: 1 }));
    doc.setFont("helvetica", "normal");
  };
  return { doc, W, H, M, header, footer, watermark };
}

type Ctx = Awaited<ReturnType<typeof newDoc>>;

/** Two-column label/amount statement. Both sides wrap into their own space instead of crossing. */
function ledger(c: Ctx, y: number, title: string, lines: [string, string, boolean?][]) {
  const { doc, W, M } = c;
  doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...NAVY); doc.text(title, M, y); y += 8;
  doc.setDrawColor(...TEAL); doc.setLineWidth(1); doc.line(M, y, W - M, y); y += 4;
  const valueWidth = Math.min(220, (W - 2 * M) * 0.4);
  const labelWidth = W - 2 * M - valueWidth - 28;
  for (const [k, v, strong] of lines) {
    doc.setFont("helvetica", strong ? "bold" : "normal"); doc.setFontSize(9.5);
    const labelLines = doc.splitTextToSize(k, labelWidth) as string[];
    const valueLines = doc.splitTextToSize(v, valueWidth) as string[];
    const rowHeight = Math.max(20, Math.max(labelLines.length, valueLines.length) * 12 + 8);
    if (strong) { doc.setFillColor(242, 246, 250); doc.rect(M, y, W - 2 * M, rowHeight, "F"); }
    doc.setTextColor(...(strong ? NAVY : INK));
    doc.text(labelLines, M + 8, y + 13.5);
    doc.text(valueLines, W - M - 8, y + 13.5, { align: "right" });
    y += rowHeight;
  }
  doc.setFont("helvetica", "normal");
  return y + 14;
}

function saleLine(b: Batch) {
  const proceeds = saleProceeds(b);
  return [
    b.saleCompany, b.saleShareClass,
    b.saleShareCount ? `${b.saleShareCount.toLocaleString()} shares` : null,
    b.salePricePerShare ? `${perShare(b.salePricePerShare)} per share` : null,
    proceeds ? `${usd(proceeds)} proceeds` : null,
    b.saleDate ? `sold ${longDate(b.saleDate)}` : null,
    b.saleBuyer ? `to ${b.saleBuyer}` : null,
  ].filter(Boolean).join("  ·  ");
}

function walkLines(b: Batch, deductions: DeductionItem[], totalNet: number, paid: boolean): [string, string, boolean?][] {
  const out: [string, string, boolean?][] = [];
  const proceeds = saleProceeds(b);
  if (proceeds) out.push(["Sale proceeds received", usd(proceeds)]);
  out.push(["Cash available for this distribution", usd(b.cashCents), true]);
  const unpaidFees = deductions.filter((x) => x.kind !== "carry" && !x.paidOn).reduce((sum, d) => sum + d.amountCents, 0);
  if (unpaidFees) out.push(["Total unpaid fees (see Fees)", `(${usd(unpaidFees)})`]);
  const carry = deductions.find((x) => x.kind === "carry");
  out.push(["Carried interest to the general partner", carry?.amountCents ? `(${usd(carry.amountCents)})` : usd(0)]);
  out.push([paid ? "Distributed to investors" : "Proposed distribution to investors", usd(totalNet), true]);
  return out;
}

function carryNote(extra: SheetExtra | undefined, rows: Row[], deductions: DeductionItem[], paid = true) {
  const carry = deductions.find((x) => x.kind === "carry");
  if (!extra?.carry) return carry?.note ?? "No carried interest terms are recorded for this fund.";
  const paidIn = rows.reduce((s, r) => s + (r.paidInCents ?? 0), 0);
  const returned = rows.reduce((s, r) => s + (r.priorDistributionsCents ?? 0) + r.cashCents, 0);
  const base = `Under the fund agreement, investors first receive 100% of their capital contributions back, then the balance is split ${100 - extra.carry.pct}% to investors and ${extra.carry.pct}% carried interest to the general partner.`;
  if (!carry?.amountCents && !paid && returned < paidIn) return `${base} No carried interest is due on this proposed distribution because investors would not yet have received their full capital back.`;
  if (!carry?.amountCents) return `${base} Carried interest on this distribution is $0: investors have received ${usd(returned)} of their ${usd(paidIn)} back, including this distribution.`;
  return `${base} ${carry.note ?? ""}`.trim();
}

function approvalBlock(c: Ctx, y: number, extra: SheetExtra | undefined) {
  const { doc, W, M } = c;
  const list = extra?.approvals ?? [];
  if (!list.length) return y;
  doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...NAVY); doc.text("Approvals", M, y); y += 8;
  doc.setDrawColor(...TEAL); doc.setLineWidth(1); doc.line(M, y, W - M, y); y += 4;
  const cw = (W - 2 * M - 3 * 8) / 4;
  list.forEach((a, i) => {
    const x = M + i * (cw + 8);
    doc.setFillColor(242, 246, 250); doc.roundedRect(x, y, cw, 58, 5, 5, "F");
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
    doc.text(doc.splitTextToSize(a.step.toUpperCase(), cw - 16), x + 8, y + 14, { lineHeightFactor: 1.15 });
    doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(...(a.at ? NAVY : MUTED));
    // No individual internal names are printed; every step shows its date or pending state.
    const label = a.at ? longDate(a.at) : "Pending";
    doc.text(doc.splitTextToSize(label, cw - 16), x + 8, y + 39);
  });
  doc.setFont("helvetica", "normal");
  return y + 68;
}

export async function buildDistributionSheetPdf(b: Batch, rows: Row[], o: { hasCash: boolean; hasShares: boolean }, deductions: DeductionItem[] = [], extra?: SheetExtra): Promise<{ blob: Blob; filename: string }> {
  const c = await newDoc({ orientation: "landscape" });
  const { doc, W, H, M, header, footer, watermark } = c;
  const draft = isDraft(b);
  const paid = isPaidOut(b);
  let page = 1;
  const newPage = () => { footer(page); doc.addPage(); page++; header(); if (draft) watermark(); return 96; };

  header(); if (draft) watermark();
  doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(...NAVY);
  doc.text("Distribution Sheet", M, 106);
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(...INK);
  const subtitle = doc.splitTextToSize(`${extra?.fundName ? `${extra.fundName} · ` : ""}${b.title ?? "Distribution"}${draft ? " · Draft for review" : ""}`, W - 2 * M) as string[];
  doc.text(subtitle, M, 124);

  const totalNet = rows.reduce((s, r) => s + r.netCents, 0);
  const cards: [string, string][] = [
    ["Planned distribution", plannedText(b, TBC)],
    [o.hasCash ? (paid ? "To investors" : "Proposed to investors") : "Shares", o.hasCash ? usd(totalNet) : (b.shareCount ?? 0).toLocaleString()],
    ["Investors", String(rows.length)],
  ];
  const cw = (W - 2 * M - (cards.length - 1) * 10) / cards.length;
  const cardsY = 140 + (subtitle.length - 1) * 13;
  doc.setFont("helvetica", "bold"); doc.setFontSize(11);
  const cardValueLines = cards.map(([, value]) => doc.splitTextToSize(value, cw - 20) as string[]);
  const cardHeight = Math.max(58, ...cardValueLines.map((lines) => 36 + lines.length * 13));
  cards.forEach(([k], i) => {
    const x = M + i * (cw + 10);
    doc.setFillColor(242, 246, 250); doc.roundedRect(x, cardsY, cw, cardHeight, 6, 6, "F");
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED);
    doc.text(doc.splitTextToSize(k.toUpperCase(), cw - 20), x + 10, cardsY + 17);
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...NAVY);
    doc.text(cardValueLines[i]!, x + 10, cardsY + 36, { lineHeightFactor: 1.1 });
  });
  doc.setFont("helvetica", "normal");

  let y = ledger(c, cardsY + cardHeight + 22, "Distribution dates", [
    ["Prepared date", longDate(b.preparedAt)],
    ["Planned distribution", plannedText(b, TBC)],
    ["Actual distribution date(s)", b.actualSentDates?.length ? b.actualSentDates.map(longDate).join(", ") : "Not recorded"],
  ]);
  const sl = saleLine(b);
  if (sl) {
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5);
    const sLines = doc.splitTextToSize(sl, W - 2 * M - 12).slice(0, 3);
    doc.setFillColor(...TEAL); doc.rect(M, y, 3, 18 + sLines.length * 12, "F");
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...MUTED); doc.text("SALE DETAILS", M + 12, y + 10);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...NAVY);
    doc.text(sLines, M + 12, y + 25);
    doc.setFont("helvetica", "normal");
    y += 36 + sLines.length * 12;
  }
  if (o.hasCash) y = ledger(c, y + 6, "Where the money goes", walkLines(b, deductions, totalNet, paid));
  if (o.hasCash && (b.openingBalanceCents != null || b.bankBalanceCents != null)) {
    if (y > H - 220) y = newPage();
    const r = bankReconciliation({ openingCents: b.openingBalanceCents ?? null, proceedsCents: saleProceeds(b), deductions, bankBalanceCents: b.bankBalanceCents ?? null, payoutCents: totalNet });
    const signed = (n: number) => (n < 0 ? `(${usd(-n)})` : usd(n));
    // Itemized fees belong only in Fees; the bank check retains their combined debit.
    const paidFees = deductions.filter((d) => d.kind !== "carry" && d.paidOn && d.amountCents > 0);
    const lines: [string, string, boolean?][] = r.lines.filter((l) => l.total || l.label === "Balance before the sale wire" || l.label === "Sale proceeds received").flatMap((l): [string, string, boolean?][] => {
      const debit: [string, string, boolean?][] = l.total && paidFees.length ? [["Total fees already paid (see Fees)", signed(-paidFees.reduce((sum, d) => sum + d.amountCents, 0))]] : [];
      return [...debit, l.total ? [l.label, signed(l.cents), true] : [l.label, signed(l.cents)]];
    });
    if (b.bankBalanceCents != null) lines.push([`Bank balance${b.bankBalanceOn ? ` on ${longDate(b.bankBalanceOn)}` : ""}`, usd(b.bankBalanceCents), true]);
    y = ledger(c, y, "Bank check", lines);
    const byDay = new Map<string, DeductionItem[]>();
    for (const d of paidFees) byDay.set(`${d.paidOn}|${d.payee ?? ""}`, [...(byDay.get(`${d.paidOn}|${d.payee ?? ""}`) ?? []), d]);
    for (const group of byDay.values()) {
      if (group.length < 2) continue;
      const g0 = group[0]!; const sum = group.reduce((a, d) => a + d.amountCents, 0);
      const txt = `One bank debit of ${usd(sum)}${g0.payee ? ` to ${g0.payee}` : ""} posted ${longDate(g0.paidOn)} covers ${group.length} items listed in Fees. Already paid; not deducted from investors again.`;
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...INK);
      const l = doc.splitTextToSize(txt, W - 2 * M); doc.text(l, M, y - 4); y += l.length * 11;
    }
    const msg = [
      r.bankDiffCents == null ? "Bank balance not recorded." : r.bankDiffCents === 0 ? "Bank balance matches the expected balance." : `Bank balance differs from the expected balance by ${usd(Math.abs(r.bankDiffCents))}.`,
      r.coverDiffCents === 0 ? "The payout uses the full balance." : r.coverDiffCents > 0 ? `${usd(r.coverDiffCents)} stays in the account after the payout.` : `The payout is ${usd(-r.coverDiffCents)} more than the balance.`,
    ].join(" ");
    doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.setTextColor(...(r.bankDiffCents === 0 && r.coverDiffCents >= 0 ? NAVY : [176, 40, 40] as [number, number, number]));
    doc.text(doc.splitTextToSize(msg, W - 2 * M), M, y - 4); doc.setFont("helvetica", "normal"); y += 16;
  }
  const feeItems = deductions.filter((d) => d.kind !== "carry" && d.amountCents > 0);
  if (o.hasCash && feeItems.length) {
    if (y > H - 150) y = newPage();
    doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...NAVY); doc.text("Fees", M, y); y += 10;
    const fc = [{ h: "Fee", w: 0 }, { h: "Paid to", w: 120 }, { h: "Date paid", w: 92 }, { h: "Amount", w: 70, r: true }, { h: "Taken from investors", w: 96, r: true }];
    fc[0]!.w = W - 2 * M - fc.reduce((a, x) => a + x.w, 0);
    const feeHead = () => {
      doc.setFont("helvetica", "bold"); doc.setFontSize(8);
      const headers = fc.map((h) => doc.splitTextToSize(h.h, h.w - 12) as string[]);
      const height = Math.max(24, ...headers.map((lines) => lines.length * 10 + 10));
      doc.setFillColor(...NAVY); doc.rect(M, y, W - 2 * M, height, "F");
      doc.setTextColor(255, 255, 255);
      let x = M;
      fc.forEach((h, i) => {
        doc.text(headers[i]!, h.r ? x + h.w - 6 : x + 7, y + 13, { align: h.r ? "right" : "left", lineHeightFactor: 1.15 });
        x += h.w;
      });
      y += height;
    };
    feeHead();
    feeItems.forEach((d, i) => {
      doc.setFont("helvetica", "normal"); doc.setFontSize(8);
      const values = [d.label, d.payee ?? "-", d.paidOn ? longDate(d.paidOn) : "Not paid yet", usd(d.amountCents), d.paidOn ? "No, paid earlier" : "Yes, before the split"];
      const wrapped = values.map((value, j) => doc.splitTextToSize(value, fc[j]!.w - 12) as string[]);
      const height = Math.max(24, ...wrapped.map((lines) => lines.length * 10 + 8));
      if (y + height > H - 60) { y = newPage(); feeHead(); doc.setFont("helvetica", "normal"); doc.setFontSize(8); }
      if (i % 2) { doc.setFillColor(247, 249, 251); doc.rect(M, y, W - 2 * M, height, "F"); }
      doc.setTextColor(...INK);
      let x = M;
      fc.forEach((h, j) => {
        doc.text(wrapped[j]!, h.r ? x + h.w - 6 : x + 7, y + 13, { align: h.r ? "right" : "left", lineHeightFactor: 1.15 });
        x += h.w;
      });
      y += height;
    });
    const feeNote = doc.splitTextToSize("Each investor's share of these fees, by ownership, is in the Fee share column below.", W - 2 * M) as string[];
    if (y + feeNote.length * 10 + 20 > H - 55) y = newPage();
    doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...MUTED);
    doc.text(feeNote, M, y + 12); y += feeNote.length * 10 + 20;
  }

  // Give investors a dedicated landscape page instead of splitting a short roster
  // across the space left after bank and fee details. Oversized rosters still paginate.
  y = newPage();
  y += 6;
  doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...NAVY); doc.text("Investors", M, y); y += 10;
  const er = enrichDistributionRows(rows, deductions, b.saleShareCount);
  type ER = (typeof er)[number];
  const hasSaleShares = er.some((r) => r.sharesSold != null);
  const gainValue = (paidIn: number, received: number) => {
    const gain = gainCents(paidIn, received);
    return gain < 0 ? `(${usd(-gain)})` : usd(gain);
  };
  const cols: { h: string; w: number; a?: "right"; v: (r: ER) => string }[] = [
    { h: "Investor", w: 0, v: (r) => r.investor },
    { h: "Paid in", w: 62, a: "right", v: (r) => usd(r.paidInCents) },
    { h: "Own %", w: 42, a: "right", v: (r) => `${r.ownershipPct.toFixed(2)}%` },
    ...(hasSaleShares ? [{ h: "Shares sold", w: 54, a: "right" as const, v: (r: ER) => (r.sharesSold ?? 0).toLocaleString() }] : []),
    ...(o.hasShares ? [{ h: "Shares", w: 48, a: "right" as const, v: (r: ER) => (r.shares ?? 0).toLocaleString() }] : []),
    { h: "Fee share", w: 58, a: "right", v: (r) => usd(r.paidFeeShareCents + r.unpaidFeeShareCents) },
    ...(!paid ? [{ h: "Already received", w: 66, a: "right" as const, v: (r: ER) => usd(r.priorDistributionsCents ?? 0) }] : []),
    ...(o.hasCash ? [{ h: paid ? "This payment" : "Proposed", w: 62, a: "right" as const, v: (r: ER) => usd(r.netCents) }] : []),
    { h: paid ? "To date" : "Total if paid", w: 66, a: "right", v: (r) => usd(r.receivedToDateCents) },
    { h: "Returned", w: 46, a: "right", v: (r) => pct(r.returnPct) },
    { h: "Gain / (unreturned)", w: 72, a: "right", v: (r) => gainValue(r.paidInCents ?? 0, r.receivedToDateCents) },
  ];
  cols[0]!.w = W - 2 * M - cols.reduce((sum, x) => sum + x.w, 0);
  const head = () => {
    doc.setFont("helvetica", "bold"); doc.setFontSize(7);
    const headers = cols.map((col) => doc.splitTextToSize(col.h, col.w - 10) as string[]);
    const height = Math.max(26, ...headers.map((lines) => lines.length * 9 + 10));
    doc.setFillColor(...NAVY); doc.rect(M, y, W - 2 * M, height, "F");
    doc.setTextColor(255, 255, 255);
    let x = M;
    cols.forEach((col, i) => {
      doc.text(headers[i]!, col.a ? x + col.w - 5 : x + 6, y + 12, { align: col.a ?? "left", lineHeightFactor: 1.1 });
      x += col.w;
    });
    y += height;
  };
  head();
  er.forEach((r, i) => {
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
    const values = cols.map((col) => doc.splitTextToSize(col.v(r), col.w - 10) as string[]);
    const height = Math.max(22, ...values.map((lines) => lines.length * 9 + 9));
    if (y + height > H - 65) { y = newPage(); head(); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); }
    if (i % 2) { doc.setFillColor(247, 249, 251); doc.rect(M, y, W - 2 * M, height, "F"); }
    doc.setTextColor(...INK);
    let x = M;
    cols.forEach((col, j) => {
      doc.text(values[j]!, col.a ? x + col.w - 5 : x + 6, y + 12, { align: col.a ?? "left", lineHeightFactor: 1.1 });
      x += col.w;
    });
    y += height;
  });
  const tot = {
    paidIn: er.reduce((a, r) => a + (r.paidInCents ?? 0), 0), net: er.reduce((a, r) => a + r.netCents, 0),
    fees: er.reduce((a, r) => a + r.paidFeeShareCents + r.unpaidFeeShareCents, 0), toDate: er.reduce((a, r) => a + r.receivedToDateCents, 0),
    sold: er.reduce((a, r) => a + (r.sharesSold ?? 0), 0), shares: er.reduce((a, r) => a + (r.shares ?? 0), 0),
  };
  if (y + 34 > H - 60) { y = newPage(); head(); }
  doc.setDrawColor(...TEAL); doc.setLineWidth(1.5); doc.line(M, y, W - M, y);
  doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(...NAVY);
  doc.text("Totals", M + 6, y + 15);
  { let x = M; for (const col of cols) {
    const v = ({ "Paid in": usd(tot.paidIn), "Own %": "100.00%", "Shares sold": tot.sold.toLocaleString(), Shares: tot.shares.toLocaleString(), "Fee share": usd(tot.fees), "Already received": usd(tot.toDate - tot.net), "This payment": usd(tot.net), Proposed: usd(tot.net), "To date": usd(tot.toDate), "Total if paid": usd(tot.toDate), Returned: pct(returnPct(tot.paidIn, tot.toDate)), "Gain / (unreturned)": gainValue(tot.paidIn, tot.toDate) } as Record<string, string>)[col.h];
    if (v) doc.text(doc.splitTextToSize(v, col.w - 10), x + col.w - 5, y + 15, { align: "right" }); x += col.w; } }
  y += 32;
  // Check line and fund result
  const feeTotal = deductions.filter((d) => d.kind !== "carry").reduce((a, d) => a + d.amountCents, 0);
  const ok = (a: number, e: number) => (a === e ? "matches" : `differs by ${usd(Math.abs(a - e))}`);
  const checks = [
    `${paid ? "Payments" : "Proposed payments"} ${usd(tot.net)} ${ok(tot.net, totalNet)} the ${paid ? "amount distributed" : "proposed distribution"}`,
    `fee shares ${usd(tot.fees)} ${ok(tot.fees, feeTotal)} total fees`,
    ...(hasSaleShares ? [`shares ${tot.sold.toLocaleString()} ${tot.sold === b.saleShareCount ? "match" : "differ from"} shares sold`] : []),
  ];
  if (y + 58 > H - 55) y = newPage();
  doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...MUTED);
  { const l = doc.splitTextToSize(`Check: ${checks.join("; ")}.`, W - 2 * M) as string[]; doc.text(l, M, y); y += l.length * 10 + 8; }
  const gain = tot.toDate - tot.paidIn;
  const result = paid
    ? `Fund result to date: ${usd(tot.toDate)} returned on ${usd(tot.paidIn)} paid in · ${pct(returnPct(tot.paidIn, tot.toDate))} returned · ${gain >= 0 ? `${usd(gain)} gain` : `${usd(-gain)} not yet returned`}`
    : `If paid as proposed, investors would receive ${usd(tot.net)} on ${usd(tot.paidIn)} paid in (${pct(returnPct(tot.paidIn, tot.toDate))}), ${gain >= 0 ? `a gain of ${usd(gain)}` : `leaving ${usd(-gain)} of capital not yet returned`}.`;
  doc.setFont("helvetica", "bold"); doc.setFontSize(9.5); doc.setTextColor(...NAVY);
  { const l = doc.splitTextToSize(result, W - 2 * M) as string[]; doc.text(l, M, y + 4); y += l.length * 12 + 18; }
  doc.setFont("helvetica", "normal");

  // Carry + notes
  if (y > H - 140) y = newPage();
  doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.setTextColor(...NAVY); doc.text("Carried interest", M, y); y += 14;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...INK);
  { const l = doc.splitTextToSize(carryNote(extra, rows, deductions, paid), W - 2 * M); doc.text(l, M, y); y += l.length * 12 + 16; }

  if (y > H - 140) y = newPage();
  y = approvalBlock(c, y, extra);

  doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(...MUTED);
  const notes = [
    "Fees marked already paid were paid by the fund earlier and are not taken from investors' amounts. Unpaid fees were deducted before the split.",
    "Ownership is each investor's portion of the total paid in. Fee share and shares sold are split by ownership; fees already paid by the fund are shown for information and do not reduce payments. " + (paid ? "\"To date\" includes this distribution" : "\"Already received\" counts only recorded payments; \"Total if paid\" adds this proposed distribution") + "; \"Returned\" is the total as a percentage of paid in. Parentheses in the gain column show capital not yet returned, which is not a tax gain or loss.",
    paid ? "Payment dates and amounts come from recorded investor payments." : "This is a proposal. Nothing has been paid to investors yet; payments are made only after approval and verified bank details.",
  ];
  for (const n of notes) {
    doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
    const lines = doc.splitTextToSize(n, W - 2 * M) as string[];
    if (y + lines.length * 9 + 3 > H - 40) { y = newPage(); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...MUTED); }
    doc.text(lines, M, y, { lineHeightFactor: 1.15 }); y += lines.length * 9 + 3;
  }
  footer(page);
  return { blob: doc.output("blob"), filename: `distribution-sheet-${slug(b.title ?? b.id.slice(0, 8))}.pdf` };
}

/** One branded notice for one investor: their amount, history and where it is paid. */
async function investorStatement(b: Batch, r: Row, deductions: DeductionItem[], extra: SheetExtra | undefined, allRows: Row[], idx: number) {
  const c = await newDoc();
  const { doc, W, M, header, footer, watermark } = c;
  header(); if (isDraft(b)) watermark();
  doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(...NAVY);
  doc.text("Distribution Notice", M, 106);
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(...INK);
  doc.text(`${extra?.fundName ?? "Fund"} · ${b.title ?? "Distribution"}`, M, 124);
  doc.setFontSize(10); doc.setTextColor(...MUTED); doc.text(`Prepared for ${r.investor}`, M, 140);
  let y = 166;
  const sl = saleLine(b);
  if (sl) {
    doc.setFontSize(9.5); doc.setTextColor(...INK);
    const l = doc.splitTextToSize(`This distribution comes from the sale of the fund's holding: ${sl}.`, W - 2 * M);
    doc.text(l, M, y); y += l.length * 12 + 12;
  }
  const prior = r.priorDistributionsCents ?? 0;
  const paid = isPaidOut(b);
  const e = enrichDistributionRows(allRows, deductions, b.saleShareCount)[idx]!;
  y = ledger(c, y, "Your distribution", [
    ...(e.sharesSold != null ? [["Your portion of the shares sold", e.sharesSold.toLocaleString()] as [string, string]] : []),
    ...(e.paidFeeShareCents ? [["Your share of fees already paid by the fund (for information)", usd(e.paidFeeShareCents)] as [string, string]] : []),
    ...(e.unpaidFeeShareCents ? [["Your share of fees deducted before the split", usd(e.unpaidFeeShareCents)] as [string, string]] : []),
    ["Your capital paid in", usd(r.paidInCents)],
    ["Your ownership share", `${r.ownershipPct.toFixed(2)}%`],
    ["Gross amount", usd(r.cashCents)],
    ...(r.withholdingCents ? [["Tax withheld", `(${usd(r.withholdingCents)})`] as [string, string]] : []),
    [paid ? "Amount to you" : "Proposed amount to you", usd(r.netCents), true],
    ["Prepared date", longDate(b.preparedAt)],
    // The investor's own date when they have one the fund still offers.
    ["Planned distribution date", r.payoutDateChoice && b.payoutDates?.includes(r.payoutDateChoice) ? longDate(r.payoutDateChoice) : plannedText(b, TBC)],
    ["Actual distribution date(s)", r.actualSentDates?.length ? r.actualSentDates.map(longDate).join(", ") : "Not recorded"],
    ["Paid to", r.destination ?? "Bank details to be confirmed"],
  ]);
  y = ledger(c, y, "Your history with the fund", [
    ["Distributions before this one", usd(prior)],
    [paid ? "Total distributed to you, including this one" : "Total if paid as proposed", usd(prior + r.cashCents), true],
    ["Your original investment", usd(r.paidInCents)],
    ["Percentage of your investment returned", pct(e.returnPct)],
    (() => { const g = gainCents(r.paidInCents, prior + r.cashCents); return [g >= 0 ? (paid ? "Your gain to date" : "Your gain if paid as proposed") : (paid ? "Your capital not yet returned" : "Your capital not yet returned if paid as proposed"), usd(Math.abs(g))] as [string, string]; })(),
    ["Capital still to be returned before carried interest", usd(Math.max(0, (r.paidInCents ?? 0) - prior - r.cashCents))],
  ]);
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...MUTED);
  const l = doc.splitTextToSize(carryNote(extra, [r], deductions.filter((d) => d.kind === "carry"), paid).replace(/investors have received .*? back/, `you have received ${usd(prior + r.cashCents)} of your ${usd(r.paidInCents)} back`), W - 2 * M);
  doc.text(l, M, y); y += l.length * 10 + 8;
  doc.text(doc.splitTextToSize("Questions about this notice? Reply to your Harmonious contact. Harmonious will never ask you to change bank details by email.", W - 2 * M), M, y);
  footer(1);
  return new Uint8Array(doc.output("arraybuffer"));
}

/** Every investor's notice in one ZIP, built ahead of the click. */
export async function buildInvestorStatementsZip(b: Batch, rows: Row[], deductions: DeductionItem[] = [], extra?: SheetExtra) {
  const { zipSync } = await import("fflate");
  const files: Record<string, Uint8Array> = {};
  for (const [idx, r] of rows.entries()) {
    let name = `${slug(b.title ?? "distribution")}-${slug(r.investor) || "investor"}.pdf`;
    for (let i = 2; files[name]; i++) name = `${slug(b.title ?? "distribution")}-${slug(r.investor)}-${i}.pdf`;
    files[name] = await investorStatement(b, r, deductions, extra, rows, idx);
  }
  const zip = zipSync(files);
  return { blob: new Blob([zip.slice() as unknown as BlobPart], { type: "application/zip" }), filename: `${slug(b.title ?? "distribution")}-investor-statements.zip` };
}

export async function downloadDistributionSheetPdf(...args: Parameters<typeof buildDistributionSheetPdf>) {
  const { deliverFile } = await import("@/lib/deliver-file");
  const { blob, filename } = await buildDistributionSheetPdf(...args);
  await deliverFile(blob, filename);
}
