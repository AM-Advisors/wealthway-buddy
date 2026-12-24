import { missingInfoItems, outcomeLabel, resendProblem, type InfoFacts } from "@/lib/distribution-info-request";

/** Invented investors on an invented distribution. No email leaves the sandbox. */
export const QA_DISTRIBUTION_INFO_FNS = ["distributionInfoStatusFn", "resendDistributionInfoRequestFn", "myDistributionInfoRequestsFn"] as const;
export const QA_DISTRIBUTION_BATCH = "cccccccc-cccc-4ccc-8ccc-000000000001";

const base: InfoFacts = {
  kind: "cash", netCents: 0, hasAccount: true, destinationVerified: true, approvedAccountOnFile: true, accountInReview: false,
  confirmationRequired: false, confirmedAt: null, confirmationOpen: true, taxDocument: "clear", identity: "clear",
};
type Row = { lineId: string; displayName: string; email: string | null; optedOut?: boolean; grossCents: number; facts: InfoFacts; requestedAt: string | null; outcome: string | null };
const line = (n: number) => `cccccccc-cccc-4ccc-8ccc-0000000001${String(n).padStart(2, "0")}`;

export function createQaDistributionInfo() {
  const rows: Row[] = [
    { lineId: line(1), displayName: "John Smith", email: "john.smith@example.test", grossCents: 2_500_000, facts: { ...base, netCents: 2_500_000, destinationVerified: false, approvedAccountOnFile: false, taxDocument: "missing" }, requestedAt: null, outcome: null },
    { lineId: line(2), displayName: "Robin McAllister", email: "robin@example.test", grossCents: 1_000_000, facts: { ...base, netCents: 1_000_000, taxDocument: "expired", identity: "unknown" }, requestedAt: null, outcome: null },
    { lineId: line(3), displayName: "Sam Okafor", email: "sam@example.test", grossCents: 4_000_000, facts: { ...base, netCents: 4_000_000 }, requestedAt: null, outcome: null },
    { lineId: line(4), displayName: "Okafor Family Trust", email: "trust@example.test", optedOut: true, grossCents: 750_000, facts: { ...base, netCents: 750_000, hasAccount: false, destinationVerified: false, approvedAccountOnFile: false }, requestedAt: null, outcome: null },
    { lineId: line(5), displayName: "Lena Marsh", email: null, grossCents: 500_000, facts: { ...base, netCents: 500_000, identity: "blocked", taxDocument: "missing" }, requestedAt: null, outcome: null },
  ];
  return { managerApproved: false, rows, emails: [] as Array<{ to: string; items: string[] }> };
}
export type QaDistributionInfo = ReturnType<typeof createQaDistributionInfo>;

function send(state: QaDistributionInfo, row: Row) {
  const items = missingInfoItems(row.facts);
  row.requestedAt = new Date().toISOString();
  row.outcome = !row.email ? "no_email" : row.optedOut ? "opted_out" : "sent";
  if (row.outcome === "sent") state.emails.push({ to: row.email!, items: items.map((i) => i.label) });
  return row.outcome;
}

/** Fictional manager approval: emails only the investors who are missing something. */
export function qaApproveDistribution(state: QaDistributionInfo) {
  state.managerApproved = true;
  const due = state.rows.filter((r) => missingInfoItems(r.facts).length > 0 && !r.requestedAt);
  return { informationNeeded: due.length, informationRequested: due.map((r) => send(state, r)).filter((o) => o === "sent").length };
}

/** Fictional: the investor provided everything and it passed the usual checks. */
export function qaCompleteInvestor(state: QaDistributionInfo, lineId: string) {
  const row = state.rows.find((r) => r.lineId === lineId);
  if (row) row.facts = { ...base, netCents: row.facts.netCents };
}

export function handleQaDistributionInfoCall(fn: string, data: any, state: QaDistributionInfo): unknown {
  const needing = state.rows.filter((r) => missingInfoItems(r.facts).length > 0);
  switch (fn) {
    case "distributionInfoStatusFn":
      if (!state.managerApproved) return { open: false, rows: [] };
      return { open: true, rows: needing.map((r) => ({ lineId: r.lineId, displayName: r.displayName, items: missingInfoItems(r.facts).map((i) => i.short), requestedAt: r.requestedAt, outcome: r.outcome, outcomeLabel: outcomeLabel(r.outcome) })) };
    case "resendDistributionInfoRequestFn": {
      if (!state.managerApproved) throw new Error("Information can be requested once the fund manager has approved, and until the distribution is finished.");
      const row = needing.find((r) => r.lineId === data.lineId);
      if (!row) throw new Error("This investor has nothing left to provide.");
      const problem = row.outcome === "sent" ? resendProblem(row.requestedAt) : null;
      if (problem) throw new Error(problem);
      return { outcome: send(state, row) };
    }
    case "myDistributionInfoRequestsFn": {
      // The sandbox investor is John Smith.
      const mine = state.managerApproved ? needing.filter((r) => r.lineId === line(1)) : [];
      return { requests: mine.map((r) => ({ lineId: r.lineId, fundName: "Fablewood Ventures I LP", title: "Fictional distribution", distributionType: "Return of capital", grossCents: r.grossCents, withholdingCents: 0, netCents: r.facts.netCents, kind: "cash", shares: null, shareIssuer: null, items: missingInfoItems(r.facts).map((i) => ({ key: i.key, label: i.label })) })) };
    }
    default:
      throw new Error("This distribution action is not modeled.");
  }
}
