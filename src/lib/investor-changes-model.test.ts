import { canInvestorFund, canConfirmAdmission, type RequirementResult } from "./investor-onboarding-model";
import { describe, expect, it } from "vitest";
import {
  signatureHoldRequirements, transferVerificationProblem,
  changedDetails, cleanDetails, detailEditable, detailFields, detailsProblem, EMPTY_DETAILS, holdingCents, signatureRequestProblem,
  signatureUpdateProblem, SIGNATURE_UPDATE_DISCLOSURE_VERSION, startingDetails, transferAmounts, transferOutcome, transferProblem, type PartyDetails,
} from "./investor-changes-model";

const saved: PartyDetails = { ...EMPTY_DETAILS, type: "individual", legalName: "Jordan Example", firstName: "Jordan", lastName: "Example", email: "jordan@example.com", phone: "555-0100", addressLine1: "1 Sample Way", city: "Austin", region: "TX", postalCode: "78701", country: "US" };
const from = { commitmentCents: 25_000_000, requestedCents: 20_000_000, fundedCents: 10_000_000 };
const base = { kind: "partial" as const, from, commitmentCents: 10_000_000, fundedCents: 4_000_000, effectiveDate: "2026-12-31", reason: "Moved to family trust", fromOnboardingId: "a", toOnboardingId: "b" };

describe("four ways to supply details", () => {
  it("opens with saved details for use and edit, and blank for enter and start over", () => {
    expect(startingDetails("saved", saved)).toEqual(saved);
    expect(startingDetails("edited", saved)).toEqual(saved);
    expect(startingDetails("entered", saved)).toEqual(EMPTY_DETAILS);
    expect(startingDetails("restart", saved)).toEqual(EMPTY_DETAILS);
  });
  it("locks saved details, opens edit and enter, and asks only name and email to start a new holder over", () => {
    expect(detailEditable("saved", "signature", "addressLine1")).toBe(false);
    expect(detailEditable("saved", "transfer", "legalName")).toBe(false);
    expect(detailEditable("saved", "transfer", "email")).toBe(false);
    expect(detailEditable("edited", "signature", "addressLine1")).toBe(true);
    expect(detailEditable("entered", "transfer", "city")).toBe(true);
    expect(detailFields("restart", "transfer")).toEqual(["firstName", "lastName", "email"]);
    expect(detailFields("restart", "signature")).toEqual([]);
  });
  it("uses the new holder's own saved details and refuses use or edit without a selected record", () => {
    const holder = { ...saved, legalName: "Sam Sample", firstName: "Sam", lastName: "Sample", email: "sam@example.com" };
    expect(startingDetails("saved", holder)).toEqual(holder);
    expect(detailsProblem("saved", "transfer", holder, holder)).toBeNull();
    expect(detailsProblem("saved", "transfer", saved, null)).toMatch(/new holder's saved record/);
    expect(detailsProblem("edited", "transfer", saved, null)).toMatch(/new holder's saved record/);
  });
  it("needs a name and email to invite a new holder, and nothing from staff when the investor starts over", () => {
    expect(detailsProblem("restart", "transfer", { ...EMPTY_DETAILS, firstName: "Sam", lastName: "Sample" })).toMatch(/email/);
    expect(detailsProblem("restart", "transfer", { ...EMPTY_DETAILS, firstName: "Sam", lastName: "Sample", email: "sam@example.com" })).toBeNull();
    expect(detailsProblem("restart", "signature", EMPTY_DETAILS)).toBeNull();
    expect(detailsProblem("entered", "signature", EMPTY_DETAILS)).toMatch(/first and last name/);
  });
  it("lists only what changed and drops unknown fields", () => {
    expect(changedDetails(saved, { ...saved, city: "Dallas", email: "JORDAN@example.com" }).map((c) => c.field)).toEqual(["city"]);
    expect(cleanDetails({ ...saved, taxId: "123456789", type: "nonsense" })).not.toHaveProperty("taxId");
    expect(cleanDetails({ type: "nonsense" }).type).toBe("individual");
  });
});

describe("membership transfers", () => {
  it("uses the commitment, falling back to the first amount entered", () => {
    expect(holdingCents(from)).toBe(25_000_000);
    expect(holdingCents({ commitmentCents: null, requestedCents: 20_000_000, fundedCents: 0 })).toBe(20_000_000);
  });
  it("moves everything on a full transfer and a matching share of money received on a partial one", () => {
    expect(transferAmounts({ kind: "full", from })).toEqual({ commitmentCents: 25_000_000, fundedCents: 10_000_000 });
    expect(transferAmounts({ kind: "partial", from, commitmentCents: 10_000_000 })).toEqual({ commitmentCents: 10_000_000, fundedCents: 4_000_000 });
    expect(transferAmounts({ kind: "partial", from, commitmentCents: 10_000_000, fundedCents: 0 })).toEqual({ commitmentCents: 10_000_000, fundedCents: 0 });
  });
  it("refuses transfers that do not add up", () => {
    expect(transferProblem(base)).toBeNull();
    expect(transferProblem({ ...base, commitmentCents: 30_000_000 })).toMatch(/more than this investor holds/);
    expect(transferProblem({ ...base, commitmentCents: 25_000_000 })).toMatch(/Full transfer/);
    expect(transferProblem({ ...base, fundedCents: 11_000_000 })).toMatch(/paid in/);
    expect(transferProblem({ ...base, commitmentCents: 3_000_000, fundedCents: 4_000_000 })).toMatch(/more than the commitment/);
    expect(transferProblem({ ...base, toOnboardingId: "a" })).toMatch(/different investor/);
    expect(transferProblem({ ...base, reason: " " })).toMatch(/reason/);
    expect(transferProblem({ ...base, effectiveDate: "" })).toMatch(/date/);
    expect(transferProblem({ ...base, openTransfer: true })).toMatch(/waiting for approval/);
    expect(transferProblem({ ...base, from: { commitmentCents: null, requestedCents: null, fundedCents: 0 } })).toMatch(/no commitment/);
  });
  it("keeps the fund's totals the same after a transfer", () => {
    const to = { commitmentCents: 5_000_000, requestedCents: null, fundedCents: 5_000_000 };
    const out = transferOutcome(from, to, { commitmentCents: 10_000_000, fundedCents: 4_000_000 });
    expect(out).toEqual({ from: { commitmentCents: 15_000_000, fundedCents: 6_000_000 }, to: { commitmentCents: 15_000_000, fundedCents: 9_000_000 } });
    expect(out.from.commitmentCents + out.to.commitmentCents).toBe(30_000_000);
    expect(out.from.fundedCents + out.to.fundedCents).toBe(15_000_000);
  });
});

describe("updated signature requests", () => {
  it("needs a document, a reason and usable details", () => {
    const ok = { documentId: "doc", reason: "Amount changed after signing", mode: "saved" as const, details: saved };
    expect(signatureRequestProblem(ok)).toBeNull();
    expect(signatureRequestProblem({ ...ok, documentId: null })).toMatch(/Choose the fund document/);
    expect(signatureRequestProblem({ ...ok, reason: "" })).toMatch(/isn't aligned/);
    expect(signatureRequestProblem({ ...ok, openForDocument: true })).toMatch(/already requested/);
    expect(signatureRequestProblem({ ...ok, mode: "entered", details: EMPTY_DETAILS })).toMatch(/first and last name/);
  });
  it("accepts only an agreed, named signature on the current statements", () => {
    const ok = { signerName: "Jordan Example", agreed: true, disclosureVersion: SIGNATURE_UPDATE_DISCLOSURE_VERSION };
    expect(signatureUpdateProblem(ok)).toBeNull();
    expect(signatureUpdateProblem({ ...ok, agreed: false })).toMatch(/Tick the box/);
    expect(signatureUpdateProblem({ ...ok, signerName: " " })).toMatch(/full legal name/);
    expect(signatureUpdateProblem({ ...ok, disclosureVersion: 0 })).toMatch(/updated/);
    expect(signatureUpdateProblem(null)).toMatch(/Agree/);
  });
});


describe("transfer verification and updated signature holds", () => {
  const verified = [
    { key: "identity_verification", label: "Identity", state: "valid" },
    { key: "aml", label: "Screening", state: "valid" },
    { key: "entity_verification", label: "Entity", state: "not_applicable" },
    { key: "beneficial_owners", label: "Owners", state: "not_applicable" },
    { key: "signature", label: "Signature", state: "valid" },
  ] as RequirementResult[];
  it("requires the receiving holder's approved identity and screening, including entity checks when applicable", () => {
    expect(transferVerificationProblem(verified)).toBeNull();
    expect(transferVerificationProblem([])).toMatch(/must be approved/);
    for (const key of ["identity_verification", "aml", "entity_verification", "beneficial_owners"]) {
      for (const state of ["missing", "review_required", "refresh_required"]) {
        expect(transferVerificationProblem(verified.map((r) => r.key === key ? { ...r, state: state as RequirementResult["state"], signingAllowed: true } : r))).not.toBeNull();
      }
    }
  });
  it("holds funding and acceptance for every open request and releases after signing or cancellation", () => {
    const base = { stage: "funded" as const, requirements: verified, approvedToFundAt: "2026-12-23", openBlockingExceptions: 0, fundingStatus: "funded" as const, fundingReconciled: true, acceptedAt: "2026-12-23", acceptedAmountCents: 100_000 };
    for (const timing of ["pause", "parallel", "after_completion"] as const) {
      const held = { ...base, countersignTiming: timing, requirements: signatureHoldRequirements(verified, true) };
      expect(canInvestorFund(held).allowed).toBe(false);
      expect(canConfirmAdmission(held).allowed).toBe(false);
    }
    for (const status of ["signed", "cancelled"]) {
      const released = { ...base, requirements: signatureHoldRequirements(verified, status === "open") };
      expect(canInvestorFund(released).allowed).toBe(true);
      expect(canConfirmAdmission(released).allowed).toBe(true);
    }
    expect(verified.find((r) => r.key === "signature")?.state).toBe("valid");
    const pendingFund = verified.map((r) => r.key === "signature" ? { ...r, state: "missing" as const, awaitingCountersign: true } : r);
    expect(signatureHoldRequirements(pendingFund, true).find((r) => r.key === "signature")?.awaitingCountersign).toBeUndefined();
    expect(signatureHoldRequirements(verified, true).filter((r) => r.key === "signature")).toHaveLength(1);
  });
});
