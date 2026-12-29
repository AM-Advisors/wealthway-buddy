/** Fictional investors for the "Invite everyone who still owes something" check. Same rule as the real action; no email is sent. */
import { inviteDecision, invitePreview, type InviteCandidate } from "../bulk-invite-model";
import { QA_FUND_ID } from "./fictional-data";

export const QA_BULK_INVITE_FNS = ["inviteUnfinishedPreviewFn", "inviteUnfinishedBatchFn"] as const;

const person = (i: number, name: string, over: Partial<InviteCandidate> = {}): InviteCandidate => ({
  onboardingId: `0b000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`, name, hasEmail: true, connected: false, removed: false, merged: false,
  testInvestor: false, stage: "profile_selected", invitationStatus: null, lastSentAt: null, owesInvestorStep: true, ...over,
});

export function createQaBulkInvite() {
  const names = ["Avery Example", "Blake Example", "Casey Example", "Devon Example", "Emery Example", "Finley Example", "Gray Example", "Harper Example", "Indigo Example", "Jules Example", "Kai Example", "Lane Example"];
  return {
    failOnce: "Casey Example" as string | null,
    candidates: [
      ...names.map((n, i) => person(i, n)),
      person(20, "Morgan Example", { lastSentAt: "2026-11-01T00:00:00Z" }),
      person(21, "Noel Example", { hasEmail: false }),
      person(22, "Oakley Example", { hasEmail: false }),
      person(23, "Parker Example", { connected: true }),
      person(24, "Quinn Example", { invitationStatus: "disabled" }),
      person(25, "Reese Example", { lastSentAt: new Date().toISOString() }),
    ],
  };
}

export function qaBulkInviteCall(name: string, data: any, state: { bulkInvite?: ReturnType<typeof createQaBulkInvite> }) {
  if (data?.fundId !== QA_FUND_ID) throw new Error("Only the fictional fund is available.");
  const st = (state.bulkInvite ??= createQaBulkInvite());
  if (name === "inviteUnfinishedPreviewFn") return invitePreview(st.candidates, Date.now());
  return ((data.onboardingIds ?? []) as string[]).slice(0, 10).map((id) => {
    const c = st.candidates.find((x) => x.onboardingId === id);
    if (!c) return { onboardingId: id, name: "Investor", outcome: "skipped", reason: "Not in this fund" };
    const d = inviteDecision(c, Date.now());
    if (!d.send) return { onboardingId: id, name: c.name, outcome: "skipped", reason: d.group === "no_email" ? "No email on file" : d.reason };
    if (st.failOnce === c.name) { st.failOnce = null; return { onboardingId: id, name: c.name, outcome: "failed", reason: "The email could not be sent. Try again later." }; }
    c.lastSentAt = new Date().toISOString();
    return { onboardingId: id, name: c.name, outcome: "sent" };
  });
}
