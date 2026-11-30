import { describe, expect, it } from "vitest";
import { applicationLocked, missingItems, type EntityApplicationFacts } from "./entity-application-model";

const full: EntityApplicationFacts = {
  profileType: "trust", legalName: "Pioneer Family Trust", jurisdiction: "California", formationDate: null, trustDate: "2020-01-01",
  address: { line1: "964 Highland Ave", city: "Lincoln Park", region: "MI", postal: "48146", country: "US" },
  taxIdType: "ein", taxIdLast4: "7123", documentCount: 1, peopleCount: 1,
};

describe("entity application checklist", () => {
  it("is complete when every required detail is on file", () => expect(missingItems(full)).toEqual([]));
  it("requires a document before submitting", () => expect(missingItems({ ...full, documentCount: 0 })).toEqual(["Trust agreement or certificate of trust"]));
  it("requires an EIN when the trust has its own", () => expect(missingItems({ ...full, taxIdLast4: null })).toEqual(["EIN"]));
  it("does not require an EIN when the trust uses trustees' SSNs", () => expect(missingItems({ ...full, taxIdType: "ssn", taxIdLast4: null })).toEqual([]));
  it("requires the full address", () => expect(missingItems({ ...full, address: { ...full.address, postal: "" } })).toEqual(["Full address"]));
  it("locks once submitted or verified", () => {
    expect(applicationLocked("review")).toBe(true);
    expect(applicationLocked("approved")).toBe(true);
    expect(applicationLocked("declined")).toBe(false);
  });
});
