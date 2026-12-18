/**
 * Read-only funding mismatch report: places where one record says money was received
 * and a connected record does not. Pure projection; it never corrects anything.
 */
import { investmentIsFunded } from "@/lib/receipt-gate";

export type MismatchKind =
  | "posted_receipt_not_counted"
  | "bank_match_not_counted"
  | "application_funded_investment_not"
  | "funded_without_evidence";

export const MISMATCH_KINDS: readonly MismatchKind[] = [
  "posted_receipt_not_counted",
  "bank_match_not_counted",
  "application_funded_investment_not",
  "funded_without_evidence",
];

export const MISMATCH_COPY: Record<MismatchKind, { title: string; meaning: string; next: string }> = {
  posted_receipt_not_counted: {
    title: "Posted to the books, not counted for the investor",
    meaning: "Accounting posted this deposit as an investor receipt, but the investor's funding does not include it.",
    next: "Open the investor and use Match wire on this deposit.",
  },
  bank_match_not_counted: {
    title: "Matched on the bank screen, not counted for the investor",
    meaning: "This deposit is matched to an investor, but it has not been counted toward their funding.",
    next: "Open the investor and use Match wire, or count it from Bank activity.",
  },
  application_funded_investment_not: {
    title: "Marked funded in one place only",
    meaning: "An older approval marked this investor funded, but their investment does not show the money as received.",
    next: "Find the deposit and match it on the investor, or correct the older record.",
  },
  funded_without_evidence: {
    title: "Marked funded with nothing to support it",
    meaning: "This older record shows funded, with no matched deposit, approved wire confirmation or closing.",
    next: "Check whether a match was removed, then match the deposit or reset the funding status.",
  },
};

export interface MismatchRow {
  key: string;
  kind: MismatchKind;
  fundId: string;
  fundName: string;
  investorName: string;
  amountCents: number | null;
  date: string | null;
  detail: string;
  testInvestor: boolean;
}

export interface MismatchInput {
  applications: { id: string; offeringId: string; investorName: string; status: string | null; fundingStatus: string | null; commitmentCents: number | null }[];
  investments: { id: string; applicationId: string | null; fundingStatus: string | null; isTest: boolean }[];
  matchedBankLines: { id: string; applicationId: string; amountCents: number; postedOn: string | null; name: string | null }[];
  postedReceipts: { bankTransactionId: string; applicationId: string }[];
  countedBankLineIds: readonly string[];
  approvedWireApplicationIds: readonly string[];
  closedApplicationIds: readonly string[];
  fundNames: Record<string, string>;
}

const applicationShowsFunded = (a: { status: string | null; fundingStatus: string | null }) =>
  a.fundingStatus === "settled" || a.status === "funded" || a.status === "closed";

export function buildFundingMismatches(input: MismatchInput): MismatchRow[] {
  const apps = new Map(input.applications.map((a) => [a.id, a]));
  const investmentByApp = new Map<string, MismatchInput["investments"][number]>();
  for (const i of input.investments) if (i.applicationId && !investmentByApp.has(i.applicationId)) investmentByApp.set(i.applicationId, i);
  const counted = new Set(input.countedBankLineIds);
  const lines = new Map(input.matchedBankLines.map((l) => [l.id, l]));
  const out: MismatchRow[] = [];
  const reportedLines = new Set<string>();
  const reportedApps = new Set<string>();

  const row = (kind: MismatchKind, appId: string, key: string, amountCents: number | null, date: string | null, detail: string) => {
    const app = apps.get(appId);
    if (!app) return;
    out.push({
      key: `${kind}:${key}`, kind, fundId: app.offeringId,
      fundName: input.fundNames[app.offeringId] ?? "Fund",
      investorName: app.investorName || "Investor",
      amountCents, date, detail,
      testInvestor: Boolean(investmentByApp.get(appId)?.isTest),
    });
    reportedApps.add(appId);
  };

  for (const r of input.postedReceipts) {
    if (counted.has(r.bankTransactionId) || reportedLines.has(r.bankTransactionId) || !investmentByApp.has(r.applicationId)) continue;
    const line = lines.get(r.bankTransactionId);
    reportedLines.add(r.bankTransactionId);
    row("posted_receipt_not_counted", r.applicationId, r.bankTransactionId, line?.amountCents ?? null, line?.postedOn ?? null, line?.name ?? "Bank deposit");
  }
  for (const l of input.matchedBankLines) {
    if (counted.has(l.id) || reportedLines.has(l.id) || !investmentByApp.has(l.applicationId)) continue;
    reportedLines.add(l.id);
    row("bank_match_not_counted", l.applicationId, l.id, l.amountCents, l.postedOn, l.name ?? "Bank deposit");
  }
  const linesByApp = new Set(input.matchedBankLines.map((l) => l.applicationId));
  const wires = new Set(input.approvedWireApplicationIds);
  const closed = new Set(input.closedApplicationIds);
  for (const a of input.applications) {
    if (!applicationShowsFunded(a) || reportedApps.has(a.id)) continue;
    const investment = investmentByApp.get(a.id);
    if (investment) {
      if (!investmentIsFunded(investment.fundingStatus)) {
        row("application_funded_investment_not", a.id, a.id, a.commitmentCents, null, "Older record: funded. Investment: money not fully received.");
      }
    } else if (!linesByApp.has(a.id) && !wires.has(a.id) && !closed.has(a.id)) {
      row("funded_without_evidence", a.id, a.id, a.commitmentCents, null, "No matched deposit, approved wire confirmation or closing on file.");
    }
  }
  const order = new Map(MISMATCH_KINDS.map((k, i) => [k, i]));
  return out.sort((x, y) => (order.get(x.kind) ?? 0) - (order.get(y.kind) ?? 0) || x.fundName.localeCompare(y.fundName) || x.investorName.localeCompare(y.investorName));
}
