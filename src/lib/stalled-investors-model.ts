/** Pure grouping of live investments by where they are waiting. Display only. */
export type StallRow = {
  id: string; offering_id: string; stage: string; last_activity_at: string;
  removed_at: string | null; merged_into_onboarding_id: string | null; is_test_investor: boolean;
  executed_snapshot?: unknown;
};
export const STALL_DAYS = 7;
const DONE = new Set(["funded", "closed", "complete", "cancelled"]);
export const STAGE_LABEL: Record<string, string> = {
  profile_selected: "Chose investor type, nothing since",
  eligibility: "Answering eligibility questions",
  verification: "Waiting on ID or background check",
  tax: "Waiting on tax details",
  signature: "Waiting on investor signature",
  signature_signed: "Investor signed: awaiting fund countersignature",
  harmonious_review: "Investor signed: awaiting fund countersignature",
  approved_to_fund: "Approved, waiting on money",
  awaiting_funds: "Waiting on money",
};
export function isStalled(r: StallRow, now: Date): boolean {
  if (r.removed_at || r.merged_into_onboarding_id || r.is_test_investor || DONE.has(r.stage)) return false;
  return now.getTime() - new Date(r.last_activity_at).getTime() >= STALL_DAYS * 86_400_000;
}
/** Group by the canonical checklist's next open item when known; the stored stage is only a fallback label. */
export function groupStalled(rows: StallRow[], now: Date, nextOf?: Map<string, { step: string; waitingOn: string | null }>) {
  const STEP: Record<string, string> = { answer: "Answer", provide: "Provide", sign: "Sign", fund: "Fund" };
  const WHO: Record<string, string> = { investor: "waiting on investor", manager: "with fund manager", harmonious: "with Harmonious" };
  const by = new Map<string, { stage: string; label: string; total: number; stalled: number }>();
  for (const r of rows) {
    if (r.removed_at || r.merged_into_onboarding_id || r.is_test_investor || DONE.has(r.stage)) continue;
    const n = nextOf?.get(r.id);
    const key = n ? `${n.step}:${n.waitingOn ?? ""}` : r.stage === "signature" && r.executed_snapshot != null ? "signature_signed" : r.stage;
    const label = n ? `${STEP[n.step] ?? n.step}${n.waitingOn ? `, ${WHO[n.waitingOn] ?? n.waitingOn}` : ""}` : STAGE_LABEL[key] ?? r.stage;
    const g = by.get(key) ?? { stage: key, label, total: 0, stalled: 0 };
    g.total++; if (isStalled(r, now)) g.stalled++;
    by.set(key, g);
  }
  return [...by.values()].sort((a, b) => b.stalled - a.stalled);
}

import type { RequirementResult } from "@/lib/investor-onboarding-model";
const AFTER_SIGNING = new Set(["subscription_documents", "signature", "funding"]);
const STATE_WORDS: Record<string, string> = {
  missing: "not started", refresh_required: "needs updating", review_required: "in review",
  rejected: "not accepted", expired: "expired",
};
/** What one investor still needs before they can sign, in plain words. Display only. */
export function whatsLeftBeforeSigning(reqs: RequirementResult[]): string[] {
  return reqs
    .filter((r) => !AFTER_SIGNING.has(r.key) && r.state !== "valid" && r.state !== "not_applicable")
    .map((r) => `${r.label}: ${r.reason ?? STATE_WORDS[r.state] ?? r.state}`);
}
