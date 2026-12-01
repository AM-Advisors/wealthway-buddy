import { describe, expect, it } from "vitest";
import { buildFormDLayout, type FormDInput } from "./form-d-layout";
import { buildOfficialFormDOps } from "./form-d-official-fill";

const base: FormDInput = {
  cik: "0002163564", issuerName: "Darmen Debt Fund I LP", entityType: "Limited Partnership", jurisdiction: "DE", dateFormed: "2026-01-10",
  address: "413 Henderson Cottage Way, Destin, FL 32541", phone: "2313833455",
  related: [{ first: "James", last: "Bruchey", street: "413 Henderson Cottage Way", city: "Destin", state: "FL", zip: "32541", relationship: "Executive Officer" }],
  fundType: "other", regType: "506c", isAmendment: false, firstSaleDate: "2026-06-01", moreThanOneYear: false, minInvestmentCents: 1_000_000,
  brokerDetail: null, states: [], maxOfferingCents: null, amountSoldCents: 174_081_100, investorCount: 4, salesCommissionCents: 0, proceedsToRelatedCents: 0,
  signerName: "Jenner Smith", signerTitle: "Operator", signDate: "2026-12-01", today: "2026-12-01",
};
const texts = (i: FormDInput) => buildOfficialFormDOps(buildFormDLayout(i)).flatMap((o) => (o.kind === "text" ? [`${o.page}:${o.text}`] : []));
const marks = (i: FormDInput) => buildOfficialFormDOps(buildFormDLayout(i)).filter((o) => o.kind !== "text").map((o) => `${o.page}:${o.x},${o.y}`);

describe("official Form D filled from fund details", () => {
  it("writes answers on the matching official pages", () => {
    const t = texts(base);
    for (const want of ["0:Darmen Debt Fund I LP", "0:DELAWARE", "0:Destin", "0:Bruchey", "2:2026-06-01", "2:10000", "3:1740811", "4:4", "5:Jenner Smith", "5:Operator"]) expect(t).toContain(want);
    expect(t.some((s) => s.endsWith("Needs entry"))).toBe(false);
  });
  it("checks the boxes for the exemption, entity and fund type", () => {
    const m = marks(base);
    expect(m).toContain("2:77,595"); // Rule 506(c)
    expect(m).not.toContain("2:77,610"); // not 506(b)
    expect(m).toContain("0:419,556"); // Limited Partnership
    expect(m).toContain("1:108,407"); // Other Investment Fund
    expect(m).toContain("3:482,347"); // Indefinite offering
    expect(marks({ ...base, regType: "506b" })).toContain("2:77,610");
  });
  it("prints Needs entry where fund details are missing", () => {
    const t = texts({ ...base, issuerName: null, phone: null, entityType: null, regType: null });
    expect(t).toContain("0:Needs entry");
    expect(t).toContain("2:Needs entry");
    expect(t.filter((s) => s === "0:Needs entry").length).toBeGreaterThanOrEqual(3);
  });
  it("puts extra related persons on the continuation page", () => {
    const p = base.related[0]!;
    const t = texts({ ...base, related: [p, { ...p, last: "Second", relationship: "Director" }] });
    expect(t).toContain("14:Second");
    expect(marks({ ...base, related: [p, { ...p, last: "Second" }] })).toContain("1:345,646");
  });
});
