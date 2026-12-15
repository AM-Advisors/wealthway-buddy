import { describe, expect, it } from "vitest";
import { ownerStatus, ownersApply, validateOwners, type OwnerInput } from "./entity-owners";
import { kycFieldsFor } from "./kyc-fields";

const owner = (over: Partial<OwnerInput> = {}): OwnerInput => ({ firstName: "Dana", lastName: "Reed", email: "dana@example.com", phone: "555-201-3344", ownershipPercent: 50, ...over });

describe("owners of 25% or more", () => {
  it("applies to companies, not to people, joint accounts, IRAs or trusts", () => {
    expect(ownersApply("llc")).toBe(true);
    expect(ownersApply("corporation")).toBe(true);
    for (const t of ["individual", "joint", "ira", "trust"]) expect(ownersApply(t)).toBe(false);
  });
  it("no longer asks for owners as free text", () => {
    expect(kycFieldsFor("llc", false).some((f) => f.key === "beneficial_owners")).toBe(false);
  });
  it("needs at least one owner unless nobody owns 25% or more", () => {
    expect(validateOwners([], false)).toMatch(/Add each person/);
    expect(validateOwners([], true)).toBeNull();
    expect(validateOwners([owner()], false)).toBeNull();
  });
  it("requires name, email, phone and percentage for each owner", () => {
    expect(validateOwners([owner({ email: "" })], false)).toMatch(/valid email/);
    expect(validateOwners([owner({ phone: "" })], false)).toMatch(/phone number/);
    expect(validateOwners([owner({ lastName: " " })], false)).toMatch(/last name/);
    expect(validateOwners([owner({ ownershipPercent: "" })], false)).toMatch(/ownership percentage/);
  });
  it("accepts only 25% to 100% and a total of at most 100%", () => {
    expect(validateOwners([owner({ ownershipPercent: 24 })], false)).toMatch(/25 to 100/);
    expect(validateOwners([owner({ ownershipPercent: 25 })], false)).toBeNull();
    expect(validateOwners([owner({ ownershipPercent: 60 }), owner({ email: "b@example.com", ownershipPercent: 50 })], false)).toMatch(/more than 100%/);
    expect(validateOwners([owner({ ownershipPercent: 50 })], false, 75)).toMatch(/more than 100%/);
  });
  it("lets the investor list themselves with only a percentage, once", () => {
    const me = owner({ isSelf: true, firstName: "", lastName: "", email: "", phone: "", ownershipPercent: 40 });
    expect(validateOwners([me], false)).toBeNull();
    expect(validateOwners([me, { ...me, ownershipPercent: 30 }], false)).toMatch(/only list yourself once/);
  });
  it("rejects two owners sharing an email", () => {
    expect(validateOwners([owner({ ownershipPercent: 30 }), owner({ firstName: "Sam", ownershipPercent: 30 })], false)).toMatch(/same email/);
  });
  it("shows verified only from a recorded approval", () => {
    expect(ownerStatus({ kycStatus: "pending", relationshipStatus: "not_started", requestSent: true })).toBe("sent");
    expect(ownerStatus({ kycStatus: null, relationshipStatus: "not_started", requestSent: false })).toBe("not_sent");
    expect(ownerStatus({ kycStatus: "approved", relationshipStatus: "not_started", requestSent: true })).toBe("verified");
  });
});

import { determineOnboardingRequirements } from "./investor-onboarding-model";

const ownersItem = (relatedPeople: { role: string; kycStatus?: string }[], noOwnersOver25 = false) => determineOnboardingRequirements({
  offering: { accreditationRequired: false, kycRequired: true, kybRequired: true, amlRequired: true, taxDocumentRequired: false, subscriptionQuestionnaireRequired: false },
  person: { personId: "p", kycStatus: "approved", amlStatus: "approved" },
  profile: { profileId: "pr", profileType: "llc", kybStatus: "approved", relatedPeople, noOwnersOver25 },
  subscription: { requestedAmountCents: 10000 }, nowIso: "2026-12-15T18:00:00Z",
} as any).find((r) => r.key === "beneficial_owners")!;

describe("company owners and verification", () => {
  const control = [{ role: "control_person", kycStatus: "approved" }, { role: "authorized_signer", kycStatus: "approved" }];
  it("stays incomplete with no owners and no confirmation", () => {
    expect(ownersItem(control).state).toBe("missing");
  });
  it("accepts a company where nobody owns 25% or more", () => {
    expect(ownersItem(control, true).state).toBe("valid");
  });
  it("still needs the control person and signer when nobody owns 25% or more", () => {
    expect(ownersItem([], true).state).toBe("missing");
  });
  it("waits until every listed owner has verified", () => {
    expect(ownersItem([...control, { role: "beneficial_owner", kycStatus: "not_started" }]).state).toBe("missing");
    expect(ownersItem([...control, { role: "beneficial_owner", kycStatus: "approved" }]).state).toBe("valid");
  });
});
