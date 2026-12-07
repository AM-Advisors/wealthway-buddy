import { describe, expect, it } from "vitest";
import { wixInvestorDraft, type WixImportSource } from "./wix-investor-import-model";
const w: WixImportSource = { wixId: "fictional-1", fullName: "Taylor Example", entityName: null, email: "taylor@example.com", committedCents: 5000000, receivedCents: 4500000,
  details: { firstName: "Taylor", lastName: "Example", investorsPhone: "(202) 555-0123", physicalAddress: "100 Example St, Austin, TX 78701, USA", taxId: "123456789", ssn: "123456789", ein: "123456789", tax_id_last4: "6789" } };
describe("linked fund Wix investor import", () => {
  it("pulls phone numbers into the new investor's own person details", () => {
    expect(wixInvestorDraft(w, "fund-1").person.phone).toBe("2025550123");
  });
  it("loads the first email as primary and the second as a copy-only secondary email", () => {
    const draft = wixInvestorDraft({ ...w, email: "Taylor@Example.com, second@example.com" }, "fund-1");
    expect(draft.person.email).toBe("taylor@example.com");
    expect(draft.person.secondaryEmail).toBe("second@example.com");
  });
  it("deduplicates emails and supports semicolon, slash, and whitespace separators", () => {
    const draft = wixInvestorDraft({ ...w, email: "taylor@example.com; SECOND@example.com / taylor@example.com" }, "fund-1");
    expect(draft.person.secondaryEmail).toBe("second@example.com");
    const whitespace = wixInvestorDraft({ ...w, email: "taylor@example.com second@example.com" }, "fund-1");
    expect(whitespace.person.secondaryEmail).toBe("second@example.com");
  });
  it("requires review rather than dropping a third email", () => {
    expect(() => wixInvestorDraft({ ...w, email: "one@example.com two@example.com three@example.com" }, "fund-1")).toThrow(/additional email/);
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
  it("accepts a $0 commitment and still rejects negative amounts", () => {
    expect(wixInvestorDraft({ ...w, committedCents: 0 }, "fund").investment.commitmentCents).toBe(0);
    expect(() => wixInvestorDraft({ ...w, committedCents: -1 }, "fund")).toThrow(/committed amount/);
  });
  it("imports a Wix joint row as a joint account with the first person as contact", () => {
    const d = wixInvestorDraft({ ...w, details: { ...w.details, firstName: "Kyle, Jill", lastName: "Tananbaum" } }, "fund");
    expect(d.person).toMatchObject({ firstName: "Kyle", lastName: "Tananbaum" });
    expect(d.profile).toEqual({ type: "joint", legalName: "Kyle & Jill Tananbaum" });
  });
  it("preserves possible-person review and does not force a new identity", () => {
    expect(wixInvestorDraft(w, "fund").confirmedNew).toBe(false);
  });
  it("ignores malformed text while retaining valid addresses", () => {
    const draft = wixInvestorDraft({ ...w, email: "not-an-email; taylor@example.com / second@example.com" }, "fund");
    expect(draft.person.email).toBe("taylor@example.com");
    expect(draft.person.secondaryEmail).toBe("second@example.com");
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
    expect(() => wixInvestorDraft({ ...w, committedCents: -100 }, "fund")).toThrow(/committed amount/);
  });
});
import { wixSignedDocs, wixSignedOn } from "./wix-investor-import-model";
describe("wix signed documents", () => {
  it("reads Wix's Signed Fund Documents column into Wix PDF links only", () => {
    const docs = wixSignedDocs({ signedFundDocuments: '["wix:document://v1/ugd/b49717_ce8a.pdf/completed-SubscriptionAgreement.pdf","https://evil.example/x.pdf"]' });
    expect(docs).toEqual([{ ugdId: "b49717_ce8a.pdf", url: "https://static.wixstatic.com/ugd/b49717_ce8a.pdf", fileName: "completed-SubscriptionAgreement.pdf" }]);
  });
  it("treats an empty column as missing", () => { expect(wixSignedDocs({ fundDocumentStatus: "Signed" })).toEqual([]); });
  it("uses the Wix record date as signed date, never a future date", () => {
    expect(wixSignedOn({ _createdDate: "2025-09-02T22:44:56Z" })).toBe("2025-09-02");
    expect(wixSignedOn({ _createdDate: "2999-01-01" }, new Date("2026-01-01"))).toBe("2026-01-01");
  });
});

import { normalizeSignedDate } from "./wix-investor-import-model";
describe("normalizeSignedDate", () => {
  const today = new Date("2026-11-30T12:00:00Z");
  it("keeps a real past date", () => expect(normalizeSignedDate("2025-07-09", today)).toBe("2025-07-09"));
  it("rejects impossible, future, old or malformed dates", () => {
    for (const v of ["2025-02-30", "2027-01-01", "1999-12-31", "07/09/2025", null, 5]) expect(normalizeSignedDate(v, today)).toBeNull();
  });
});

import { wixSignedDocKind } from "./wix-investor-import-model";
describe("wix signed file labels", () => {
  it("files operating agreements separately", () => {
    expect(wixSignedDocKind("completed-with-esign-OperatingAgreement-AzoraSPV1.pdf").kind).toBe("operating_agreement");
    expect(wixSignedDocKind("Fund LPA signed.pdf").kind).toBe("operating_agreement");
  });
  it("keeps subscription agreements and unknown files as subscription", () => {
    expect(wixSignedDocKind("completed-with-esign-SubscriptionAgreement-AzoraSPV1.pdf").kind).toBe("subscription_agreement");
    expect(wixSignedDocKind("scan123.pdf").kind).toBe("subscription_agreement");
  });
});

import { wixSignedDateDoc } from "./wix-investor-import-model";
describe("wixSignedDateDoc", () => {
  it("reads the subscription agreement even when the operating agreement is listed first", () => {
    const docs = [{ fileName: "completed-OperatingAgreement-AzoraSPV1.pdf" }, { fileName: "completed-SubscriptionAgreement-AzoraSPV1.pdf" }];
    expect(wixSignedDateDoc(docs)?.fileName).toBe("completed-SubscriptionAgreement-AzoraSPV1.pdf");
  });
  it("gives no date source when only an operating agreement exists", () => {
    expect(wixSignedDateDoc([{ fileName: "Fund LPA signed.pdf" }])).toBeUndefined();
  });
});

import { wixTaxDocs, selectableWixTaxRows } from "./wix-investor-import-model";
describe("optional W-9 and W-8 copies", () => {
  it("keeps W-9 and W-8 variants while excluding Schedule K-1 and unrelated PDFs", () => {
    const names = ["signed_W9_Taylor.pdf", "W-8BEN_Signer.pdf", "W8-BEN-E_Entity.pdf", "W-8ECI_Entity.pdf", "2021_Schedule_K-1.pdf", "passport.pdf"];
    expect(wixTaxDocs({ taxDocuments: names.map((name, n) => `wix:document://v1/ugd/file${n}.pdf/${name}`) }).map((d) => d.fileName)).toEqual(names.slice(0, 4));
  });
  it("deduplicates references and rejects foreign URLs and malformed encodings", () => {
    const reference = "wix:document://v1/ugd/tax.pdf/W9_Taylor.pdf";
    expect(wixTaxDocs({ taxDocuments: JSON.stringify([reference, reference, "https://evil.example/W9.pdf", "wix:document://v1/ugd/bad.pdf/W9_%zz.pdf"]) })).toEqual([{ ugdId: "tax.pdf", fileName: "W9_Taylor.pdf", url: "https://static.wixstatic.com/ugd/tax.pdf" }]);
  });
  it("does not include tax documents in ordinary signed-agreement copying", () => {
    expect(wixSignedDocs({ taxDocuments: ["wix:document://v1/ugd/tax.pdf/W9_Taylor.pdf"] })).toEqual([]);
  });
  it("select-all only offers imported investors with uncopied tax documents", () => {
    const rows = [
      { wixId: "eligible", imported: true, taxDocs: 2, taxCopied: false },
      { wixId: "not-imported", imported: false, taxDocs: 1, taxCopied: false },
      { wixId: "missing", imported: true, taxDocs: 0, taxCopied: false },
      { wixId: "copied", imported: true, taxDocs: 1, taxCopied: true },
      { wixId: "cleanup", imported: true, taxDocs: 1, taxCopied: true, taxCleanup: true },
    ];
    expect(selectableWixTaxRows(rows).map((r) => r.wixId)).toEqual(["eligible", "cleanup"]);
  });
});
