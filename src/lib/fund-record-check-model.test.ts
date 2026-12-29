import { describe, expect, it } from "vitest";
import { RECEIVED_FINISHING_LABEL, findingsFor, fundRecordCheck, receivedStageLabel, recordCheckCsv, type CheckInvestment } from "./fund-record-check-model";

const NOW = Date.parse("2026-12-29T12:00:00Z");
const clean: CheckInvestment = {
  onboardingId: "a", name: "Jordan Example", profileType: "individual", stage: "funded", fundedCents: 5_000_000, requestedCents: 5_000_000, commitmentCents: 5_000_000,
  hasLogin: true, hasEmail: true, hasSignedPaper: true, identityApproved: true, screeningApproved: true, loginCheckApproved: true, typeConfirmed: true,
  taxIdType: "ssn", trustRegistered: null, coupleMode: null, jointOwners: 0, companyChecks: 0, bankMatchedCents: 5_000_000, todoRefreshedAt: "2026-12-29T10:00:00Z",
  blocks: [], openItems: [], distribution: { basisCents: 5_000_000, grossCents: 1_000_000 },
};
const keys = (i: Partial<CheckInvestment>) => findingsFor({ ...clean, ...i }, NOW).map(([k]) => k);

describe("fund record check", () => {
  it("reports nothing for an investment whose records agree", () => {
    expect(keys({})).toEqual([]);
  });
  it("flags a distribution line calculated on money that is not shown as received", () => {
    expect(keys({ fundedCents: 0, bankMatchedCents: null, stage: "profile_selected", requestedCents: 3_750_000, distribution: { basisCents: 3_750_000, grossCents: 1_024_500 } })).toContain("distribution_basis");
  });
  it("flags a first amount that differs from money received", () => {
    expect(keys({ requestedCents: 2_600_000, commitmentCents: 5_100_000, fundedCents: 5_100_000, bankMatchedCents: 5_100_000, distribution: null })).toEqual(["amount_differs"]);
  });
  it("separates a missing bank line from bank lines that add up differently", () => {
    expect(keys({ bankMatchedCents: null })).toEqual(["bank_missing"]);
    expect(keys({ bankMatchedCents: 4_000_000 })).toEqual(["bank_differs"]);
  });
  it("flags an approved login check that the investor record does not count", () => {
    expect(keys({ identityApproved: false })).toEqual(["identity_not_counted"]);
    expect(keys({ identityApproved: false, loginCheckApproved: false })).toEqual([]);
  });
  it("flags unclear types, incomplete couples, unanswered trusts and unchecked companies", () => {
    expect(keys({ profileType: "other_entity", typeConfirmed: false, companyChecks: 1 })).toEqual(["type_unclear"]);
    expect(keys({ profileType: "joint", name: "Kyle Example" })).toEqual(["couple_incomplete"]);
    expect(keys({ profileType: "joint", name: "Sam and Alex Example", jointOwners: 0 })).toEqual(["couple_incomplete"]);
    expect(keys({ profileType: "joint", name: "Sam and Alex Example", jointOwners: 1 })).toEqual([]);
    expect(keys({ profileType: "trust", taxIdType: null })).toEqual(["trust_unanswered"]);
    expect(keys({ profileType: "trust", taxIdType: "ssn" })).toEqual([]);
    expect(keys({ profileType: "llc", companyChecks: 0 })).toEqual(["company_not_checked"]);
  });
  it("flags money received on an early step and an old to-do list", () => {
    expect(keys({ stage: "profile_selected" })).toEqual(["step_behind"]);
    expect(keys({ todoRefreshedAt: "2026-12-17T20:00:00Z" })).toEqual(["todo_stale"]);
  });
  it("totals money received, the distribution basis and open items", () => {
    const r = fundRecordCheck([clean, { ...clean, onboardingId: "b", name: "Pat Example", fundedCents: 0, bankMatchedCents: null, stage: "profile_selected", requestedCents: 3_750_000, hasSignedPaper: false, openItems: ["Tax form"], distribution: { basisCents: 3_750_000, grossCents: 1 } }], NOW);
    expect(r.summary).toMatchObject({ investments: 2, funded: 1, fundedCents: 5_000_000, distributionBasisCents: 8_750_000, withFindings: 1, nothingLeft: 1 });
    expect(r.openItems).toEqual([{ label: "Tax form", count: 1 }]);
    expect(recordCheckCsv(r.groups).split("\n")[0]).toBe("Finding,Investor,Detail");
  });
});

describe("receivedStageLabel", () => {
  it("shows one status when money is received on an early step, and leaves every other step alone", () => {
    expect(receivedStageLabel("profile_selected", "funded", 2_500_000)).toBe(RECEIVED_FINISHING_LABEL);
    expect(receivedStageLabel("awaiting_funds", "funded", 100_000_000)).toBe(RECEIVED_FINISHING_LABEL);
    expect(receivedStageLabel("profile_selected", "not_funded", 0)).toBeNull();
    expect(receivedStageLabel("harmonious_review", "funded", 2_500_000)).toBeNull();
    expect(receivedStageLabel("closed", "funded", 2_500_000)).toBeNull();
  });
});
