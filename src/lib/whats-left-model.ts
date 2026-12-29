/** One list of everything still open on a fund's investors, grouped by step. Pure; reads the existing readiness rows. */
import { ownerLabel } from "@/lib/investment-readiness";

type Item = { key: string; label?: string | null; status: string; owner?: string | null; required?: boolean };
type Row = { onboardingId: string; closeReady?: boolean; isTestInvestor?: boolean; readiness?: { terminal?: string | null; items?: Item[] } | null };

export type WhatsLeftGroup = { key: string; label: string; count: number; waitingOn: string; investorStep: boolean; onboardingIds: string[] };

const OPEN = new Set(["needs_investor", "needs_fund_manager", "needs_harmonious", "under_review", "blocked"]);
const NAMES: Record<string, string> = {
  tax_documentation: "Tax form", tax_classification: "Tax questions", identity_verification: "Identity check", entity_verification: "Company or trust check",
  beneficial_owners: "Owners and signers", aml: "Screening result", exceptions: "Blocking issue to resolve", accreditation: "Accreditation proof",
  signature: "Signature", funding: "Money received", approved_to_fund: "Approval to send funds",
};

/** Open steps across the fund, most common first. Finished, test and closed investments are left out. */
export function whatsLeft(rows: Row[]): WhatsLeftGroup[] {
  const groups = new Map<string, WhatsLeftGroup>();
  for (const r of rows) {
    if (r.isTestInvestor || r.closeReady || r.readiness?.terminal) continue;
    for (const i of r.readiness?.items ?? []) {
      if (i.required === false || !OPEN.has(i.status)) continue;
      const owner = i.owner ?? (i.status === "needs_investor" ? "investor" : i.status === "needs_fund_manager" ? "fund_manager" : "harmonious");
      const g = groups.get(i.key) ?? { key: i.key, label: NAMES[i.key] ?? String(i.label ?? i.key), count: 0, waitingOn: ownerLabel(owner, i.key), investorStep: owner === "investor", onboardingIds: [] };
      if (!g.onboardingIds.includes(r.onboardingId)) { g.onboardingIds.push(r.onboardingId); g.count += 1; }
      groups.set(i.key, g);
    }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
