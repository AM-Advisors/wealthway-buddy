import { describe, expect, it } from "vitest";
import { buildFormDLayout, formDMissing, splitAddress, type FormDInput } from "./form-d-layout";

const base: FormDInput = {
  cik: "0002163564", issuerName: "Darmen Debt Fund I LP", entityType: "Limited Partnership", jurisdiction: "DE", dateFormed: "2026-01-10",
  address: "413 Henderson Cottage Way, Destin, FL 32541", phone: "2313833455",
  related: [{ first: "James", last: "Bruchey", street: "413 Henderson Cottage Way", city: "Destin", state: "FL", zip: "32541", relationship: "Executive Officer" }],
  fundType: "other", regType: "506c", isAmendment: false, firstSaleDate: "2026-06-01", moreThanOneYear: false, minInvestmentCents: 1_000_000,
  brokerDetail: null, states: [], maxOfferingCents: null, amountSoldCents: 174_081_100, investorCount: 4, salesCommissionCents: 0, proceedsToRelatedCents: 0,
  signerName: "Jenner Smith", signerTitle: "Operator", signDate: "2026-12-01", today: "2026-12-01",
};
const values = (items: ReturnType<typeof buildFormDLayout>) => items.flatMap((i) => i.blocks.flatMap((b) => (b.kind === "fields" ? b.fields.map((f) => `${f.label}=${f.value}`) : b.options.filter((o) => o.checked).map((o) => `[x]${o.label}`))));

describe("filled Form D from fund details", () => {
  it("fills the Darmen example values from fund records", () => {
    const v = values(buildFormDLayout(base));
    for (const want of ["CIK (Filer ID Number)=0002163564", "Jurisdiction of Incorporation/Organization=DELAWARE", "[x]Limited Partnership", "[x]Within Last Five Years (Specify Year)",
      "City=Destin", "State/Province/Country=FLORIDA", "ZIP/Postal Code=32541", "Last Name=Bruchey", "[x]Executive Officer", "[x]Other Investment Fund", "[x]Rule 506(c)",
      "Date of First Sale=2026-06-01", "Minimum investment accepted from any outside investor ($ USD)=10000", "Total Offering Amount ($ USD)=Indefinite",
      "Total Amount Sold ($ USD)=1740811", "Total number of investors who already have invested in the offering=4", "Name of Signer=Jenner Smith", "Title=Operator"]) expect(v).toContain(want);
    expect(formDMissing(buildFormDLayout(base))).toEqual([]);
  });
  it("flags missing fund details instead of guessing", () => {
    const missing = formDMissing(buildFormDLayout({ ...base, cik: null, phone: null, entityType: null, regType: "506b" }));
    expect(missing).toEqual(expect.arrayContaining(["1. Issuer's Identity: CIK (Filer ID Number)", "2. Principal Place of Business and Contact Information: Phone No. of Issuer", "1. Issuer's Identity: Entity Type", "14. Investors: Number of non-accredited investors who already invested"]));
  });
  it("splits a one-line address", () => {
    expect(splitAddress("413 Henderson Cottage Way, Destin, FL 32541")).toEqual({ street1: "413 Henderson Cottage Way", street2: "", city: "Destin", state: "FLORIDA", zip: "32541" });
  });
});
