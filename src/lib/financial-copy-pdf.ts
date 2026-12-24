// Print-ready PDF of statements and/or the general ledger. Browser only: call from a click handler.
import type { LedgerAccount } from "@/lib/fund-ledger-model";
import {
  groupLedger,
  isAllTime,
  statementMoney,
  type FinancialSnapshot,
  type StatementRow,
} from "@/lib/fund-statements-model";

const longDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** "All time", or the two dates written out. */
const periodText = (start: string, end: string) =>
  isAllTime(start) ? "All time" : `${longDate(start)} to ${longDate(end)}`;

export async function downloadFinancialPdf(s: FinancialSnapshot, status: string) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;
  let y = M;
  const room = (h: number) => {
    if (y + h > H - M) {
      doc.addPage();
      y = M;
    }
  };
  const header = (title: string, period: string) => {
    doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(20, 38, 71);
    doc.text(s.fundName, W / 2, y, { align: "center" });
    doc.setFontSize(15).text(title, W / 2, y + 18, { align: "center" });
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(90, 100, 115);
    doc.text(period, W / 2, y + 33, { align: "center" });
    doc.text(status, W / 2, y + 46, { align: "center" });
    doc.setDrawColor(200, 208, 218).line(M, y + 54, W - M, y + 54);
    y += 74;
  };
  const statement = (
    title: string,
    period: string,
    rows: StatementRow[],
    cur: string,
    prior: string,
  ) => {
    header(title, period);
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(90, 100, 115);
    doc.text(cur, W - M - 110, y, { align: "right" });
    doc.text(prior, W - M, y, { align: "right" });
    y += 14;
    for (const r of rows) {
      room(18);
      if (r.style === "heading") {
        y += 6;
        doc
          .setFont("helvetica", "bold")
          .setFontSize(9)
          .setTextColor(90, 100, 115)
          .text(r.label.toUpperCase(), M, y);
        y += 14;
        continue;
      }
      const strong = r.style !== "line";
      if (strong) {
        doc.setDrawColor(120, 130, 145).line(M, y - 10, W - M, y - 10);
      }
      doc
        .setFont("helvetica", strong ? "bold" : "normal")
        .setFontSize(10.5)
        .setTextColor(34, 31, 32);
      doc.text(r.label, r.style === "line" ? M + 12 : M, y);
      doc.text(statementMoney(r.cents), W - M - 110, y, { align: "right" });
      doc
        .setTextColor(90, 100, 115)
        .text(r.priorCents == null ? "n/a" : statementMoney(r.priorCents), W - M, y, {
          align: "right",
        });
      if (r.style === "total") {
        doc
          .setDrawColor(34, 31, 32)
          .line(M, y + 4, W - M, y + 4)
          .line(M, y + 6.5, W - M, y + 6.5);
        y += 6;
      }
      y += 16;
    }
  };

  let first = true;
  const page = () => {
    if (!first) {
      doc.addPage();
      y = M;
    }
    first = false;
  };
  if (s.statements) {
    const v = s.statements;
    const range = periodText(v.start, v.end);
    const priorRange = v.prior ? `${longDate(v.prior.start)} to ${longDate(v.prior.end)}` : null;
    page();
    statement(
      "Balance sheet",
      `As of ${longDate(v.end)}`,
      v.balanceSheet,
      longDate(v.end),
      v.prior ? longDate(v.prior.end) : "Earlier period",
    );
    page();
    statement("Income statement", range, v.incomeStatement, "This period", "Earlier period");
    page();
    statement(
      "Changes in partners' capital",
      range,
      v.changesInCapital,
      "This period",
      "Earlier period",
    );
    doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(90, 100, 115);
    room(30);
    const note = priorRange
      ? `Earlier period: ${priorRange}. Investment values are kept as of today only, so earlier investment figures are not available.`
      : "This period covers every entry in the fund's books, so there is no earlier period to compare with. Investment values are kept as of today only.";
    doc.text(doc.splitTextToSize(note, W - 2 * M), M, y + 8);
  }
  if (s.ledger) {
    page();
    header("General ledger", periodText(s.start, s.end));
    const cols = { date: M, text: M + 62, inn: W - M - 180, out: W - M - 90, bal: W - M };
    const account = (a: LedgerAccount) => {
      room(46);
      doc
        .setFont("helvetica", "bold")
        .setFontSize(10.5)
        .setTextColor(20, 38, 71)
        .text(a.name, M, y);
      y += 13;
      doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(90, 100, 115);
      doc.text("Date", cols.date, y).text("Description", cols.text, y);
      doc
        .text("Money in", cols.inn, y, { align: "right" })
        .text("Money out", cols.out, y, { align: "right" })
        .text("Balance", cols.bal, y, { align: "right" });
      y += 11;
      const line = (
        date: string,
        text: string,
        inn: string,
        out: string,
        bal: string,
        bold = false,
      ) => {
        const wrapped = doc.splitTextToSize(text, cols.inn - cols.text - 70) as string[];
        room(11 * wrapped.length + 2);
        doc
          .setFont("helvetica", bold ? "bold" : "normal")
          .setFontSize(9)
          .setTextColor(34, 31, 32);
        doc.text(date, cols.date, y).text(wrapped, cols.text, y);
        doc
          .text(inn, cols.inn, y, { align: "right" })
          .text(out, cols.out, y, { align: "right" })
          .text(bal, cols.bal, y, { align: "right" });
        y += 11 * wrapped.length + 1;
      };
      line("", "Opening balance", "", "", statementMoney(a.openingCents));
      for (const l of a.lines.filter((x) => !x.voided))
        line(
          l.date,
          `${l.description || l.category}${l.attributedTo ? ` · ${l.attributedTo}` : ""}${l.vendor ? ` · ${l.vendor}` : ""}`,
          l.inCents ? statementMoney(l.inCents) : "",
          l.outCents ? statementMoney(l.outCents) : "",
          statementMoney(l.balanceCents ?? 0),
        );
      line(
        "",
        "Closing balance",
        statementMoney(a.inCents),
        statementMoney(a.outCents),
        statementMoney(a.closingCents),
        true,
      );
      y += 10;
    };
    for (const g of groupLedger(s.ledger.accounts)) {
      room(30);
      doc
        .setFont("helvetica", "bold")
        .setFontSize(9)
        .setTextColor(90, 100, 115)
        .text(g.label.toUpperCase(), M, y);
      doc.setDrawColor(200, 208, 218).line(M, y + 4, W - M, y + 4);
      y += 18;
      for (const a of g.accounts) account(a);
    }
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(120, 130, 145);
    doc.text(
      `Prepared ${longDate(s.preparedAt.slice(0, 10))} · Page ${i} of ${pages}`,
      W / 2,
      H - 24,
      { align: "center" },
    );
  }
  const slug = s.fundName
    .replace(/[^\w]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  const span = isAllTime(s.start) ? "all-time" : `${s.start}-to-${s.end}`;
  doc.save(`${slug}-financials-${span}.pdf`);
}
