import { deliveryStatus, type EmailEvent, type DeliveryStatus } from "./investor-emails-model";

export type TeamInvitationEvidence = {
  email: string | null; connected: boolean; acceptedAt: string | null;
  sentAt: string | null; failed: boolean; recordedInviteAt: string | null; events: EmailEvent[];
};
export type TeamInvitationSummary = { accountLabel: string | null; emailStatus: DeliveryStatus; sentAt: string | null; events: EmailEvent[] };
export function teamInvitationSummary(e: TeamInvitationEvidence): TeamInvitationSummary {
  const accountLabel = e.acceptedAt ? "Invite accepted" : e.connected ? "Account connected" : null;
  const report = deliveryStatus(e.events);
  const emailStatus: DeliveryStatus = e.failed ? { label: "Not sent", tone: "bad" }
    : e.sentAt || e.events.length ? report.label === "No delivery report yet" ? { label: "Sent", tone: "neutral" } : report
    : { label: e.recordedInviteAt ? "Invited, delivery unknown" : e.email ? "Not invited" : "No email", tone: "neutral" };
  return { accountLabel, emailStatus, sentAt: e.sentAt, events: e.events };
}
export function teamInvitationSubjects(fundName: string) {
  const short = fundName.split(/, a series of/i)[0]!.trim();
  return [`You're invited to ${short} on Harmonious`, `You were added to ${short} on Harmonious`, `You have been added as a fund manager for ${fundName}`];
}
/** Legacy discovery must match the recipient and exact invitation subject, never any email mentioning a fund. */
export function matchingTeamInvite(e: { email?: string; subject?: string }, email: string, fundName: string) {
  return e.email?.trim().toLowerCase() === email.trim().toLowerCase() && teamInvitationSubjects(fundName).includes(e.subject ?? "");
}
