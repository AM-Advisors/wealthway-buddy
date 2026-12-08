/** Builds the capital call letter an investor downloads, with the fund's released wire instructions. */

import { COMPANY } from "@/lib/company-details";
import { downloadPdfDoc, openPdfDoc, type PdfDocSpec, type PdfRow } from "@/lib/pdf-render";

const money = (cents: number | null | undefined) =>
  typeof cents === "number"
    ? (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })
    : "-";

const day = (value: string | null | undefined) =>
  value
    ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
    : "-";

const label = (key: string) => key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** Returns null when wire instructions are not released to this investor; the letter is never issued without them. */
export function capitalCallLetterSpec(d: any): PdfDocSpec | null {
  const ins = d?.funding?.unlocked ? d.funding.instructions : null;
  if (!ins) return null;
  const fund = String(d?.fund?.name ?? "the Fund");
  const callName = `Capital call${d?.callNumber ? ` #${d.callNumber}` : ""}${d?.title ? `: ${d.title}` : ""}`;

  const amounts: PdfRow[] = [{ label: "Capital called", value: money(d.calledCents) }];
  for (const f of (d.fees ?? []) as { label: string; cents: number }[]) amounts.push({ label: f.label, value: money(f.cents) });
  amounts.push({ label: "Total due", value: money(d.totalDueCents ?? d.amountDueCents) });
  amounts.push({ label: "Remaining to send", value: money(d.totalRemainingCents ?? d.amountDueCents) });
  amounts.push({ label: "Due date", value: day(d.dueDate) });

  const wire: PdfRow[] = Object.entries((ins.details ?? {}) as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "")
    .map(([k, v]) => ({ label: label(k), value: String(v) }));
  if (ins.reference) wire.push({ label: "Reference (include with your wire)", value: String(ins.reference) });

  const commitment: PdfRow[] = [];
  if (typeof d.commitmentCents === "number") commitment.push({ label: "Your commitment", value: money(d.commitmentCents) });
  if (typeof d.contributedToDateCents === "number") commitment.push({ label: "Contributed before this call", value: money(d.previouslyContributedCents ?? d.contributedToDateCents) });

  const fund_ = fund.replace(/[^A-Za-z0-9]+/g, "-");
  return {
    kicker: "Capital call notice",
    title: fund,
    subtitle: `${callName} · Notice date ${day(d.noticeDate)}${d.callVersion > 1 ? ` · version ${d.callVersion}` : ""}`,
    sections: [
      { heading: "Investor", rows: [{ label: "Investing as", value: String(d?.profile?.label ?? "-") }] },
      {
        text: `In accordance with the fund's governing documents, ${fund} is calling capital from its investors. Please send the amount below by wire transfer by the due date.${d.purpose ? ` Purpose of this call: ${d.purpose}.` : ""}`,
      },
      { heading: "Amount due", rows: amounts },
      ...(commitment.length ? [{ heading: "Your commitment", rows: commitment }] : []),
      { heading: "Wire instructions", rows: wire },
      {
        text: "Include your reference with the wire so it can be matched to you. Your bank may charge a fee; please make sure the full amount arrives. Once sent, you can mark the transfer as sent in the portal.",
      },
    ],
    notes: [
      "Always confirm wire instructions inside the portal before sending. Harmonious will never send changed bank details by email. If anything differs from what the portal shows, do not send and contact us.",
      `${COMPANY.legalName} provides administrative services to the fund and never moves investor money. Questions: ${COMPANY.email}.`,
    ],
    fileName: `Capital-call-${d?.callNumber ?? ""}-${fund_}.pdf`.replace(/--+/g, "-"),
  };
}

export async function downloadCapitalCallLetter(d: any) {
  const spec = capitalCallLetterSpec(d);
  if (!spec) throw new Error("The wire instructions aren't released yet.");
  await downloadPdfDoc(spec);
}

/** Opens one released-wire letter in the browser's PDF viewer. */
export async function openCapitalCallLetter(d: any) {
  const spec = capitalCallLetterSpec(d);
  if (!spec) throw new Error("The wire instructions aren't released yet.");
  return await openPdfDoc(spec);
}

/** Staff download: every included investor's letter in one ZIP. Investors without released instructions are skipped. */
export async function downloadCapitalCallLettersZip(letters: any[], callNumber: number | string, fundName: string) {
  const { renderPdf } = await import("@/lib/pdf-render");
  const { zipSync } = await import("fflate");
  const files: Record<string, Uint8Array> = {};
  for (const d of letters) {
    const spec = capitalCallLetterSpec(d);
    if (!spec) continue;
    const who = String(d?.profile?.label ?? "Investor").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
    let name = spec.fileName.replace(/\.pdf$/, `-${who}.pdf`);
    for (let i = 2; files[name]; i++) name = spec.fileName.replace(/\.pdf$/, `-${who}-${i}.pdf`);
    files[name] = await renderPdf(spec);
  }
  const count = Object.keys(files).length;
  if (!count) throw new Error("No letters are ready: the wire instructions aren't released for these investors.");
  const zip = zipSync(files);
  const url = URL.createObjectURL(new Blob([zip.slice() as unknown as BlobPart], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `Capital-call-${callNumber}-${fundName.replace(/[^A-Za-z0-9]+/g, "-")}-letters.zip`.replace(/--+/g, "-");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return count;
}
