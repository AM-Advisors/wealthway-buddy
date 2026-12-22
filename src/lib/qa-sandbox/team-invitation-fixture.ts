import { teamInvitationSummary } from "../team-invitation-status";
import { QA_FUND_ID } from "./fictional-data";
export function createQaTeamInvitations() {
  const at = "2026-12-22T16:00:00Z";
  return [
    ["No invite", null], ["Sent person", "request"], ["Delivered person", "delivered"], ["Opened person", "opened"], ["Clicked person", "click"], ["Bounced person", "hard_bounce"], ["Accepted manager", "delivered"], ["Connected person", null], ["Legacy person", null],
  ].map(([name, event], i) => ({ id: `qa-team-${i}`, full_name: name, email: `person${i}@example.test`, phone: null, company: "Fictional team", team_role: i === 6 ? "manager" : "member", user_id: i === 6 || i === 7 ? `qa-user-${i}` : null, invited_at: event || i === 8 ? at : null, permissions: ["view"], roles_confirmed_at: at,
    invitationSummary: teamInvitationSummary({ email: `person${i}@example.test`, connected: i === 6 || i === 7, acceptedAt: i === 6 ? at : null, recordedInviteAt: i === 8 ? at : null, sentAt: event ? at : null, failed: false, events: event ? [{ event, at }] : [] }) }));
}
export function qaTeamCall(name: string, data: any, state: { teamInvitations?: ReturnType<typeof createQaTeamInvitations> }) {
  if (data.fundId !== QA_FUND_ID) throw new Error("Only the fictional fund is available.");
  const members = state.teamInvitations ??= createQaTeamInvitations();
  if (name === "fundTeamFn") return { members, me: "qa-staff", staff: true, signedInManagers: [], activeFee: null, pendingFee: null, feeHistory: [], investorsSigned: false };
  const m = members.find(m => m.id === data.id);
  if (!m) throw new Error("That fictional team member wasn't found.");
  if (name === "checkTeamInviteDeliveryFn") {
    m.invitationSummary = teamInvitationSummary({ email: m.email, connected: Boolean(m.user_id), acceptedAt: null, sentAt: "2026-12-22T16:00:00Z", recordedInviteAt: m.invited_at, failed: false, events: [{ event: "delivered", at: "2026-12-22T16:01:00Z" }] });
    return { messages: 1 };
  }
  m.invitationSummary = teamInvitationSummary({ email: m.email, connected: false, acceptedAt: null, sentAt: "2026-12-22T17:00:00Z", recordedInviteAt: m.invited_at, failed: false, events: [] });
  return { status: "invited", kind: "signup" };
}
