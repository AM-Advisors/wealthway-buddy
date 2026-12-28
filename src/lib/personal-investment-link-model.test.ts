import { describe, expect, it } from "vitest";
import { personalAccountLabel, personalInvestorAccount, personalLinkPermissions, personalLinkStatus } from "./personal-investment-link-model";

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
