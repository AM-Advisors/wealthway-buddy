import { describe, expect, it } from "vitest";
import { portalAllowed, portalConnectionMode, type PortalAccessFacts } from "./portal-access-model";

const none: PortalAccessFacts = { roles: [], fundAccessRows: 0, applications: 0, clientMemberships: 0, fundTeamEntries: 0, sharedFundGrants: 0 };

describe("portal account connection", () => {
  it("manager-only accounts accept invitations without rescanning investor records", () => {
    expect(portalConnectionMode(["fund_manager"])).toBe("invitations");
  });
  it("investor, staff and new accounts keep the full connection pass", () => {
    expect(portalConnectionMode(["fund_manager", "investor"])).toBe("full");
    expect(portalConnectionMode(["fund_manager", "admin"])).toBe("full");
    expect(portalConnectionMode([])).toBe("full");
  });
});

describe("portal hold screen", () => {
  it("someone with no relationship at all stays on the hold screen", () => {
    expect(portalAllowed(none)).toBe(false);
  });
  it("a person listed on a fund's Team page gets in", () => {
    expect(portalAllowed({ ...none, fundTeamEntries: 1 })).toBe(true);
  });
  it("a view-only company member gets in", () => {
    expect(portalAllowed({ ...none, clientMemberships: 1 })).toBe(true);
  });
  it("a person given fund team access gets in", () => {
    expect(portalAllowed({ ...none, sharedFundGrants: 1 })).toBe(true);
  });
  it("a live paperwork assignment passes the hold screen without fund or staff grants", () => {
    expect(portalAllowed({ ...none, participantAssignments: 1 })).toBe(true);
    expect(portalAllowed({ ...none, participantAssignments: 0 })).toBe(false);
  });
});

import { emptyFacts, resolveDestination } from "./session-resolution";

describe("sign-in landing for fund team members", () => {
  it("someone only on a fund's team lands on My Funds, not investor onboarding", () => {
    expect(resolveDestination({ ...emptyFacts(), sharedFundCount: 1 }).path).toBe("/my-funds");
  });
  it("someone with no relationship still starts onboarding", () => {
    expect(resolveDestination(emptyFacts()).path).toBe("/onboarding/kyc");
  });
});
