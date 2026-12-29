import { missingInfoItems, outcomeLabel, resendProblem, type InfoFacts } from "@/lib/distribution-info-request";
import { askProblem, confirmationHoldsPayment, overrideReasonProblem, confirmationState, confirmationStateLabel, confirmationSummary, detailLine, includedInAskAll, type ConfirmationRecord } from "@/lib/investor-info-confirmation";

/** Invented investors on an invented distribution. No email leaves the sandbox. */
export const QA_DISTRIBUTION_INFO_FNS = ["distributionInfoStatusFn", "resendDistributionInfoRequestFn", "myDistributionInfoRequestsFn", "infoConfirmationStatusFn", "requestInfoConfirmationsFn", "myInfoConfirmationsFn", "confirmMyInformationFn", "releaseConfirmationHoldFn"] as const;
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
  return { managerApproved: false, rows, emails: [] as Array<{ to: string; items: string[] }>, confirmations: new Map<string, ConfirmationRecord & { releaseReason?: string }>(), confirmationEmails: [] as Array<{ to: string; items: string[] }> };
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

export function handleQaDistributionInfoCall(fn: string, data: any, state: QaDistributionInfo, role: "staff" | "manager" = "staff"): unknown {
  if (data?.batchId === "qa-distribution-draft" && fn === "distributionInfoStatusFn") {
    return {
      open: true,
      rows: [
        { lineId: "qa-line-1", displayName: "Jordan Example", items: ["Bank details", "Confirm details"], requestedAt: "2026-12-28T15:00:00Z", outcome: "sent", outcomeLabel: "Information requested" },
        { lineId: "qa-line-2", displayName: "Example Family Trust", items: ["Bank details", "Identity check"], requestedAt: null, outcome: null, outcomeLabel: "Not emailed yet" },
      ],
    };
  }
  if (fn === "resendDistributionInfoRequestFn" && (data?.lineId === "qa-line-1" || data?.lineId === "qa-line-2")) {
    return { outcome: "sent" };
  }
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
    case "infoConfirmationStatusFn": {
      const now = new Date();
      const rows = state.rows.map((r) => {
        const rec = state.confirmations.get(r.lineId) ?? null;
        const st = confirmationState(rec);
        return {
          onboardingId: r.lineId, name: r.displayName, state: st, stateLabel: confirmationStateLabel(st), items: missingInfoItems(r.facts).map((i) => i.short),
          askedAt: rec?.lastEmailedAt ?? rec?.requestedAt ?? null, confirmedAt: rec?.confirmedAt ?? null,
          emailOutcome: st === "asked" ? rec?.emailOutcome ?? null : null, emailLabel: st === "asked" ? outcomeLabel(rec?.emailOutcome) : null,
          problem: askProblem(rec, now), inAskAll: includedInAskAll(rec, now),
          held: confirmationHoldsPayment(rec), holdReleased: st === "asked" && Boolean(rec?.holdOverriddenAt), holdReleaseReason: st === "asked" ? rec?.releaseReason ?? null : null,
        };
      });
      const counts = { total: rows.length, confirmed: rows.filter((r) => r.state === "confirmed").length, asked: rows.filter((r) => r.state === "asked").length };
      return { rows, counts, summary: confirmationSummary(counts), askAllCount: rows.filter((r) => r.inAskAll).length, canReleaseHold: true, copyChoices: [{ email: "morgan@fablewood.example.test", name: "Morgan Fable" }, { email: "riley@fablewood.example.test", name: "Riley Wood" }] };
    }
    case "releaseConfirmationHoldFn": {
      const problem = overrideReasonProblem(String(data.reason ?? ""));
      if (problem) throw new Error(problem);
      const rec = state.confirmations.get(String(data.onboardingId));
      if (!rec || !confirmationHoldsPayment(rec)) throw new Error("There is no open payment hold to release for this investor.");
      rec.holdOverriddenAt = new Date().toISOString();
      rec.releaseReason = String(data.reason).trim();
      return { released: true };
    }
    case "requestInfoConfirmationsFn": {
      const now = new Date();
      const ids = data.onboardingIds as string[] | null;
      const due = state.rows.filter((r) => {
        const rec = state.confirmations.get(r.lineId) ?? null;
        return ids ? ids.includes(r.lineId) && !askProblem(rec, now) : includedInAskAll(rec, now);
      });
      if (ids?.length === 1 && due.length === 0) throw new Error(askProblem(state.confirmations.get(ids[0]!) ?? null, now) ?? "This investor cannot be emailed right now.");
      let sent = 0;
      for (const r of due) {
        const outcome = !r.email ? "no_email" : r.optedOut ? "opted_out" : "sent";
        const at = now.toISOString();
        const previous = state.confirmations.get(r.lineId);
        state.confirmations.set(r.lineId, { requestedAt: previous && !previous.confirmedAt ? previous.requestedAt : at, lastEmailedAt: outcome === "sent" ? at : null, emailOutcome: outcome, confirmedAt: null, ...(previous && !previous.confirmedAt && previous.holdOverriddenAt ? { holdOverriddenAt: previous.holdOverriddenAt, releaseReason: previous.releaseReason } : {}) });
        if (outcome === "sent") { sent += 1; state.confirmationEmails.push({ to: r.email!, items: missingInfoItems(r.facts).map((i) => i.label) }); }
      }
      const copyTo = (data.copyTo as string[] | undefined) ?? [];
      return { asked: due.length, sent, notSent: due.length - sent, remaining: 0, ...(copyTo.length ? { copied: copyTo.length, copyRequested: copyTo.length } : {}) };
    }
    case "myInfoConfirmationsFn": {
      // The sandbox investor is John Smith.
      const r = state.rows[0]!;
      const rec = state.confirmations.get(r.lineId);
      if (!rec || rec.confirmedAt) return { requests: [] };
      const items = missingInfoItems(r.facts).map((i) => ({ key: i.key, label: i.label }));
      const has = (key: string) => items.some((i) => i.key === key);
      return { requests: [{ id: r.lineId, fundName: "Fablewood Ventures I LP", askedAt: rec.requestedAt, items, details: [
        detailLine("Name", r.displayName), detailLine("Investing as", r.displayName), detailLine("Email", r.email), detailLine("Phone", ""),
        detailLine("Mailing address", "1 Example Street, Austin, TX 78701"), detailLine("Tax form (W-9 or W-8)", has("tax_form") ? "" : "On file"), detailLine("Bank account for payment", has("bank_details") ? "" : "On file"),
      ] }] };
    }
    case "confirmMyInformationFn": {
      const rec = state.confirmations.get(String(data.confirmationId));
      if (!rec || rec.confirmedAt || data.confirmationId !== state.rows[0]!.lineId) throw new Error("That request is not open for your account. It may already be confirmed.");
      rec.confirmedAt = new Date().toISOString();
      return { confirmed: true, stillNeeded: missingInfoItems(state.rows[0]!.facts).length };
    }
    default:
      throw new Error("This distribution action is not modeled.");
  }
}
