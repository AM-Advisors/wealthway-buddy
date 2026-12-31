import { describe, expect, it } from "vitest";
import { entityRequirements, missingPersonFields, needsFullDetails } from "./entity-investor-requirements";

const person = (o: Partial<Parameters<typeof missingPersonFields>[0]> = {}) => ({ id: "p1", name: "Kim Girardi", role: "beneficial_owner", ownershipPercent: 50, signer: true, email: "k@x.com", dobOnFile: true, ssnOnFile: true, taxFormSigner: true, ...o });

describe("entity investor requirements", () => {
  it("a trust with an SSN on file does not require a separate EIN", () => {
    const r = entityRequirements({ legalName: "Family Trust", trust: true, taxIdType: "ssn", einOnFile: true, responsiblePartyId: "p1", people: [person({ role: "trustee" })] });
    expect(r.find((i) => i.key === "ein")?.done).toBe(true);
    expect(r.every((i) => i.done)).toBe(true);
  });
  it("owners under 25% do not need full details", () => {
    expect(needsFullDetails({ role: "beneficial_owner", ownershipPercent: 10, signer: false })).toBe(false);
    expect(needsFullDetails({ role: "beneficial_owner", ownershipPercent: 25, signer: false })).toBe(true);
  });
  it("signers need email, date of birth and SSN", () => {
    expect(missingPersonFields(person({ email: null, dobOnFile: false, ssnOnFile: false }))).toEqual(["email", "date of birth", "SSN"]);
  });
  it("W-9 signer must be one of the signers", () => {
    const r = entityRequirements({ legalName: "Trust", einOnFile: true, responsiblePartyId: "p1", people: [person({ signer: false, taxFormSigner: true, role: "trustee" })] });
    expect(r.find((i) => i.key === "w9_signer")?.done).toBe(false);
  });
  it("complete record has nothing missing", () => {
    const r = entityRequirements({ legalName: "Trust", einOnFile: true, responsiblePartyId: "p1", people: [person({ role: "trustee" })] });
    expect(r.every((i) => i.done)).toBe(true);
  });
  it("EIN and responsible party are required", () => {
    const r = entityRequirements({ legalName: "Trust", einOnFile: false, responsiblePartyId: null, people: [person({ role: "trustee" })] });
    expect(r.filter((i) => !i.done).map((i) => i.key)).toEqual(["ein", "responsible_party"]);
  });
});

describe("trustee open items are listed", () => {
  it("counts a trustee's missing SSN as an open, person-specific item", async () => {
    const { entityRequirements } = await import("./entity-investor-requirements");
    const items = entityRequirements({ legalName: "Girardi Trust", trust: true, taxIdType: "ein", einOnFile: true, responsiblePartyId: "j", people: [
      { id: "j", name: "Joe", role: "trustee", ownershipPercent: 50, signer: true, email: "j@x.com", dobOnFile: true, ssnOnFile: true, taxFormSigner: true },
      { id: "k", name: "Kim", role: "beneficial_owner", ownershipPercent: 50, signer: true, email: "k@x.com", dobOnFile: true, ssnOnFile: false },
    ] });
    const open = items.filter((i) => !i.done);
    expect(open.map((i) => i.label)).toEqual(["Kim: add SSN"]);
    expect(open[0]?.personId).toBe("k");
  });
});

describe("trust contact details", () => {
  it("asks each trustee for phone, citizenship and address, and the trust for its address and phone", async () => {
    const { entityRequirements } = await import("./entity-investor-requirements");
    const items = entityRequirements({ legalName: "T", trust: true, taxIdType: "ein", einOnFile: true, responsiblePartyId: "j", entityPhoneOnFile: false, entityAddressOnFile: false, jurisdictionOnFile: true, people: [
      { id: "j", name: "Joe", role: "trustee", ownershipPercent: 50, signer: true, email: "j@x.com", dobOnFile: true, ssnOnFile: true, taxFormSigner: true, phoneOnFile: false, citizenshipOnFile: false, addressOnFile: false },
    ] });
    expect(items.filter((i) => !i.done).map((i) => i.label)).toEqual(["Trust address", "Trust phone number", "Joe: add phone, citizenship, address"]);
  });
});

describe("trust using trustees' SSNs", () => {
  const base = { legalName: "Trust", trust: true, taxIdType: "ssn", einOnFile: false, responsiblePartyId: "a" } as const;
  const t = (id: string, ssnOnFile: boolean) => ({ id, name: id, role: "trustee", ownershipPercent: 50, signer: true, email: "x@y.co", dobOnFile: true, ssnOnFile });
  it("is covered when both trustees have their own SSN saved", () => {
    expect(entityRequirements({ ...base, people: [t("a", true), t("b", true)] }).find((i) => i.key === "ein")?.done).toBe(true);
  });
  it("stays open while one trustee's SSN is missing", () => {
    expect(entityRequirements({ ...base, people: [t("a", true), t("b", false)] }).find((i) => i.key === "ein")?.done).toBe(false);
  });
});

describe("trust running on a trustee's SSN", () => {
  const people = [{ id: "j", name: "Jon", role: "trustee", ownershipPercent: null, signer: true, email: "j@x.com", dobOnFile: true, ssnOnFile: true, taxFormSigner: true }];
  it("is never asked for a state of formation", () => {
    const items = entityRequirements({ legalName: "Stern Trust", trust: true, taxIdType: "ssn", einOnFile: true, responsiblePartyId: "j", jurisdictionOnFile: false, entityAddressOnFile: true, entityPhoneOnFile: true, people });
    expect(items.some((i) => i.key === "jurisdiction")).toBe(false);
  });
  it("still asks an EIN trust for its state of formation", () => {
    const items = entityRequirements({ legalName: "Stern Trust", trust: true, taxIdType: "ein", einOnFile: true, responsiblePartyId: "j", jurisdictionOnFile: false, entityAddressOnFile: true, entityPhoneOnFile: true, people });
    expect(items.find((i) => i.key === "jurisdiction")?.done).toBe(false);
  });
});
