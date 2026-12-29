import { describe, expect, it } from "vitest";
import { inviteBatches, inviteDecision, invitePreview, type InviteCandidate } from "./bulk-invite-model";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const base: InviteCandidate = {
  onboardingId: "a", name: "Jordan Example", hasEmail: true, connected: false, removed: false, merged: false,
  testInvestor: false, stage: "profile_selected", invitationStatus: null, lastSentAt: null, owesInvestorStep: true,
};
const c = (over: Partial<InviteCandidate>): InviteCandidate => ({ ...base, ...over });

describe("invite everyone who still owes something", () => {
  it("emails an investor who was never emailed", () => {
    expect(inviteDecision(base, NOW)).toEqual({ send: true, group: "never_emailed" });
  });
  it("never emails twice within 7 days", () => {
    expect(inviteDecision(c({ lastSentAt: "2026-12-23T12:00:01Z" }), NOW)).toEqual({ send: false, group: "skip", reason: "Emailed in the last 7 days" });
  });
  it("reminds once 7 days have passed with no account", () => {
    expect(inviteDecision(c({ lastSentAt: "2026-12-22T12:00:00Z" }), NOW)).toEqual({ send: true, group: "remind" });
  });
  it("never emails removed, merged, test or finished investors", () => {
    for (const over of [{ removed: true }, { merged: true }, { testInvestor: true }, { stage: "closed" }, { stage: "declined" }, { stage: "cancelled" }] as Partial<InviteCandidate>[]) {
      expect(inviteDecision(c(over), NOW).send).toBe(false);
      expect(inviteDecision(c(over), NOW).group).toBe("skip");
    }
  });
  it("respects invitations that were turned off", () => {
    for (const invitationStatus of ["revoked", "disabled", "declined", "cancelled"]) {
      expect(inviteDecision(c({ invitationStatus }), NOW)).toEqual({ send: false, group: "skip", reason: "Invitation turned off" });
    }
  });
  it("leaves investors with an account or nothing owed alone", () => {
    expect(inviteDecision(c({ connected: true }), NOW).send).toBe(false);
    expect(inviteDecision(c({ owesInvestorStep: false }), NOW).send).toBe(false);
  });
  it("lists investors without an email separately and never sends to them", () => {
    expect(inviteDecision(c({ hasEmail: false }), NOW)).toEqual({ send: false, group: "no_email" });
    const p = invitePreview([c({ onboardingId: "1", name: "Zed" }), c({ onboardingId: "2", name: "Amy", hasEmail: false }), c({ onboardingId: "3", name: "Bo", lastSentAt: "2026-11-01T00:00:00Z" }), c({ onboardingId: "4", connected: true })], NOW);
    expect(p.neverEmailed.map((x) => x.onboardingId)).toEqual(["1"]);
    expect(p.noEmail.map((x) => x.onboardingId)).toEqual(["2"]);
    expect(p.remind.map((x) => x.onboardingId)).toEqual(["3"]);
  });
  it("sends in small batches without repeating an investor", () => {
    const ids = Array.from({ length: 23 }, (_, i) => `id-${i}`);
    const batches = inviteBatches([...ids, "id-0"]);
    expect(batches.map((b) => b.length)).toEqual([10, 10, 3]);
    expect(batches.flat()).toEqual(ids);
  });
});
