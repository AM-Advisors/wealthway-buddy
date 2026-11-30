import { describe, expect, it } from "vitest";
import { wixInvestorDraft, type WixImportSource } from "./wix-investor-import-model";
const w: WixImportSource = { wixId: "fictional-1", fullName: "Taylor Example", entityName: null, email: "taylor@example.com", committedCents: 5000000, receivedCents: 4500000,
  details: { firstName: "Taylor", lastName: "Example", investorsPhone: "(202) 555-0123", physicalAddress: "100 Example St, Austin, TX 78701, USA", taxId: "123456789", ssn: "123456789", ein: "123456789", tax_id_last4: "6789" } };
describe("linked fund Wix investor import", () => {
  it("pulls phone numbers into the new investor's own person details", () => {
    expect(wixInvestorDraft(w, "fund-1").person.phone).toBe("2025550123");
  });
  it("excludes full and masked tax IDs from every saved field", () => {
    const draft = wixInvestorDraft(w, "fund-1");
    expect(draft).not.toHaveProperty("taxId");
    expect(draft.person).not.toHaveProperty("ssn");
    expect(draft.profile).not.toHaveProperty("details");
    expect(JSON.stringify(draft)).not.toContain("123456789");
    expect(JSON.stringify(draft)).not.toContain("6789");
  });
  it("targets the already linked fund and carries its commitment", () => {
    const draft = wixInvestorDraft(w, "existing-clearmatrix");
    expect(draft.offeringId).toBe("existing-clearmatrix");
    expect(draft.investment).toEqual({ amountCents: 5000000, commitmentCents: 5000000 });
  });
  it("keeps received funds separate from accepted money and signed history", () => {
    expect(wixInvestorDraft(w, "fund").investment).not.toHaveProperty("acceptedCents");
    expect(wixInvestorDraft(w, "fund").investment).not.toHaveProperty("investmentDate");
  });
  it("preserves possible-person review and does not force a new identity", () => {
    expect(wixInvestorDraft(w, "fund").confirmedNew).toBe(false);
  });
  it("imports address and named entity separately from its contact", () => {
    const draft = wixInvestorDraft({ ...w, entityName: "Example Living Trust" }, "fund");
    expect(draft.profile).toEqual({ type: "trust", legalName: "Example Living Trust" });
    expect(draft.person.firstName).toBe("Taylor");
    expect(draft.person.city).toBe("Austin");
  });
  it("rejects missing names rather than inventing an authorized signer", () => {
    expect(() => wixInvestorDraft({ ...w, fullName: null, details: {} }, "fund")).toThrow(/first and last name/);
  });
  it("rejects invalid commitments", () => {
    expect(() => wixInvestorDraft({ ...w, committedCents: 0 }, "fund")).toThrow(/committed amount/);
  });
});