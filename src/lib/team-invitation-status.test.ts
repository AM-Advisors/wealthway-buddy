import { describe, expect, it } from "vitest";
import { teamInvitationSummary, matchingTeamInvite, type TeamInvitationEvidence } from "./team-invitation-status";
const base: TeamInvitationEvidence = { email: "a@example.test", connected: false, acceptedAt: null, sentAt: null, recordedInviteAt: null, failed: false, events: [] };
describe("team invitation evidence", () => {
  it("does not turn an invited date into a delivery receipt", () => expect(teamInvitationSummary({ ...base, recordedInviteAt: "2026-12-22" }).emailStatus.label).toBe("Invited, delivery unknown"));
  it("reports not invited without a send", () => expect(teamInvitationSummary(base).emailStatus.label).toBe("Not invited"));
  it("shows sent without inventing delivery", () => expect(teamInvitationSummary({ ...base, sentAt: "2026-12-22" }).emailStatus.label).toBe("Sent"));
  it.each([["delivered", "Delivered"], ["opened", "Opened"], ["proxy_open", "Opened"], ["click", "Clicked"], ["hard_bounce", "Bounced"], ["blocked", "Blocked"]])("projects %s evidence", (event, label) => expect(teamInvitationSummary({ ...base, sentAt: "2026-12-22", events: [{ event, at: "2026-12-22" }] }).emailStatus.label).toBe(label));
  it("a connected account does not imply acceptance", () => expect(teamInvitationSummary({ ...base, connected: true }).accountLabel).toBe("Account connected"));
  it("explicit acceptance is separate from the email status", () => {
    const s = teamInvitationSummary({ ...base, connected: true, acceptedAt: "2026-12-22", sentAt: "2026-12-21", events: [{ event: "hard_bounce", at: "2026-12-21" }] });
    expect(s.accountLabel).toBe("Invite accepted"); expect(s.emailStatus.label).toBe("Bounced");
  });
  it("failed resend never inherits earlier delivery", () => expect(teamInvitationSummary({ ...base, failed: true, events: [{ event: "delivered", at: "2026-12-21" }] }).emailStatus.label).toBe("Not sent"));
  it("matches the exact recipient and invitation subject", () => {
    const e = { email: "A@example.test", subject: "You're invited to North Fund on Harmonious" };
    expect(matchingTeamInvite(e, "a@example.test", "North Fund, a series of AM SPV")).toBe(true);
    expect(matchingTeamInvite(e, "other@example.test", "North Fund")).toBe(false);
    expect(matchingTeamInvite(e, "a@example.test", "North")).toBe(false);
    expect(matchingTeamInvite({ ...e, subject: "Documents for North Fund" }, "a@example.test", "North Fund")).toBe(false);
  });
});

it("shows a delivery report without making up the send time", () => {
  const s = teamInvitationSummary({ ...base, events: [{ event: "delivered", at: "2026-12-22" }] });
  expect(s.emailStatus.label).toBe("Delivered"); expect(s.sentAt).toBeNull();
});
