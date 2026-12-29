import { describe, expect, it } from "vitest";
import { invitationNeedsCurrentEmail, personalAccountLabel, personalInvestorAccount, personalLinkBadge, personalLinkPermissions, personalLinkRenewal, personalLinkStatus } from "./personal-investment-link-model";

describe("connected investor entry", () => {
  it("recognizes a self-started investment without an individual invitation", () => {
    expect(personalInvestorAccount({ investorUserId: "investor", invitationId: null, entrySource: "investor" })).toEqual({ hasAccount: true, joinedViaFundLink: true });
  });
  it("does not call an unclaimed record joined", () => {
    expect(personalInvestorAccount({ investorUserId: null, invitationId: null, entrySource: "investor" })).toEqual({ hasAccount: false, joinedViaFundLink: false });
  });
  it("does not mislabel prepared or invited investments", () => {
    for (const entrySource of ["harmonious", "fund_manager", null]) {
      expect(personalInvestorAccount({ investorUserId: "investor", invitationId: null, entrySource }).joinedViaFundLink).toBe(false);
    }
    expect(personalInvestorAccount({ investorUserId: "investor", invitationId: "invite", entrySource: "investor" }).joinedViaFundLink).toBe(false);
  });
  it("labels connected accounts separately from invitation status", () => {
    expect(personalAccountLabel({ hasAccount: true, joinedViaFundLink: false })).toBe("Account connected");
    expect(personalAccountLabel({ hasAccount: true, joinedViaFundLink: true })).toBe("Joined via fund link");
    expect(personalAccountLabel({ hasAccount: false, joinedViaFundLink: false })).toBeNull();
  });
});

describe("recorded invitation status", () => {
  it("reports Not invited when no link exists yet", () => {
    expect(personalLinkStatus(null)).toEqual({ label: "Not invited", usable: false });
  });
  it("accepted invitations remain usable", () => {
    expect(personalLinkStatus({ state: "claimed", lastSentAt: null }).usable).toBe(true);
  });
  it("expired invitations cannot be copied as working links", () => {
    expect(personalLinkStatus({ state: "expired", lastSentAt: null }).usable).toBe(false);
  });
  it("disabled invitations cannot be copied as working links", () => {
    expect(personalLinkStatus({ state: "disabled", lastSentAt: null }).usable).toBe(false);
  });
});

describe("personal investment link permissions", () => {
  it("lets a manager create a link only when none exists and an email is on file", () => {
    expect(personalLinkPermissions({ isInvestor: false, hasLink: false, linkActive: false, hasEmail: true }).canCreate).toBe(true);
    expect(personalLinkPermissions({ isInvestor: false, hasLink: true, linkActive: true, hasEmail: true }).canCreate).toBe(false);
    expect(personalLinkPermissions({ isInvestor: false, hasLink: false, linkActive: false, hasEmail: false }).canCreate).toBe(false);
  });
  it("lets a manager resend a claimed link when the investor has an email", () => {
    expect(personalLinkPermissions({ isInvestor: false, hasLink: true, linkActive: false, linkClaimed: true, hasEmail: true }).canSend).toBe(true);
    expect(personalLinkPermissions({ isInvestor: false, hasLink: true, linkActive: false, linkClaimed: true, hasEmail: false }).canSend).toBe(false);
  });
  it("never lets an investor create or send links", () => {
    const p = personalLinkPermissions({ isInvestor: true, hasLink: true, linkActive: true, hasEmail: true });
    expect(p.canCreate).toBe(false); expect(p.canSend).toBe(false);
  });
  it("does not let managers replace a link", () => {
    expect(personalLinkPermissions({ isInvestor: false, hasLink: true, linkActive: false, hasEmail: true }).canReplace).toBe(false);
  });
});

describe("invitation delivery badge", () => {
  const sent = { state: "active", lastSentAt: "2026-12-28T21:13:17Z" };
  const report = (label: string, tone: "good" | "bad" | "neutral") => ({ label, tone, detail: null, recipient: "investor@example.com", sentAt: sent.lastSentAt });
  it("never says delivered without a provider report", () => {
    expect(personalLinkBadge(sent, report("No delivery report yet", "neutral"))).toEqual({ label: "Sent, delivery not confirmed", tone: "neutral" });
  });
  it("shows a bounce instead of Invite sent", () => {
    expect(personalLinkBadge(sent, report("Bounced", "bad"))).toEqual({ label: "Bounced", tone: "bad" });
  });
  it("shows delivered once the provider reports it", () => {
    expect(personalLinkBadge(sent, report("Delivered", "good"))).toEqual({ label: "Delivered", tone: "good" });
  });
  it("keeps accepted, expired and unsent labels", () => {
    expect(personalLinkBadge({ state: "claimed", lastSentAt: sent.lastSentAt }, report("Bounced", "bad")).label).toBe("Invite accepted");
    expect(personalLinkBadge({ state: "expired", lastSentAt: sent.lastSentAt }, report("Delivered", "good")).label).toBe("Link expired");
    expect(personalLinkBadge({ state: "active", lastSentAt: null }, null).label).toBe("Link ready, not emailed");
  });
});

describe("invitation follows the investor's current email", () => {
  it("moves an open invitation to the corrected address", () => {
    expect(invitationNeedsCurrentEmail({ invitationEmail: "old@example.com", personEmail: "New@Example.com ", accepted: false, connected: false })).toBe(true);
  });
  it("leaves a matching address alone", () => {
    expect(invitationNeedsCurrentEmail({ invitationEmail: "Same@example.com", personEmail: "same@example.com", accepted: false, connected: false })).toBe(false);
  });
  it("never rewrites an accepted or connected invitation, or one with no email on file", () => {
    expect(invitationNeedsCurrentEmail({ invitationEmail: "old@example.com", personEmail: "new@example.com", accepted: true, connected: false })).toBe(false);
    expect(invitationNeedsCurrentEmail({ invitationEmail: "old@example.com", personEmail: "new@example.com", accepted: false, connected: true })).toBe(false);
    expect(invitationNeedsCurrentEmail({ invitationEmail: "old@example.com", personEmail: null, accepted: false, connected: false })).toBe(false);
  });
});

describe("renewing an expired link on resend", () => {
  const now = "2026-12-29T00:00:00.000Z";
  it("renews an expired, never-accepted invitation as pending", () => {
    expect(personalLinkRenewal({ status: "pending", expiresAt: "2026-12-01T00:00:00+00:00", acceptedAt: null }, now)).toEqual({ accepted: false, status: "pending" });
  });
  it("renews an expired invitation the investor already accepted, keeping it accepted", () => {
    expect(personalLinkRenewal({ status: "accepted", expiresAt: "2026-12-01T00:00:00+00:00", acceptedAt: "2026-11-05T00:00:00+00:00" }, now)).toEqual({ accepted: true, status: "accepted" });
    expect(personalLinkRenewal({ status: "funded", expiresAt: "2026-12-01T00:00:00+00:00", acceptedAt: "2026-11-05T00:00:00+00:00" }, now)).toEqual({ accepted: true, status: "funded" });
    expect(personalLinkRenewal({ status: "expired", expiresAt: "2026-12-01T00:00:00+00:00", acceptedAt: "2026-11-05T00:00:00+00:00" }, now)?.status).toBe("accepted");
  });
  it("leaves a link that has not expired alone", () => {
    expect(personalLinkRenewal({ status: "accepted", expiresAt: "2027-01-15T00:00:00+00:00", acceptedAt: "2026-11-05T00:00:00+00:00" }, now)).toBeNull();
    expect(personalLinkRenewal({ status: "pending", expiresAt: null, acceptedAt: null }, now)).toBeNull();
  });
  it("never renews a turned-off invitation", () => {
    for (const status of ["revoked", "disabled", "declined", "cancelled"]) expect(personalLinkRenewal({ status, expiresAt: "2026-12-01T00:00:00+00:00", acceptedAt: null }, now)).toBeNull();
  });
});
