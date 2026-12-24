import { describe, expect, it } from "vitest";
import { templateProblem, templateFeeStatus, templateBillingLines, TRANSFER_TEMPLATE_FEE, transferTemplateText } from "./transfer-template";
describe("Harmonious transfer template", () => {
  it("requires a payer each time", () => expect(templateProblem("template", null)).toMatch(/who pays/));
  it("requires explicit fee confirmation", () => expect(templateProblem("template", { payer: "new_holder", confirmed: false })).toMatch(/Confirm/));
  it("uses the chosen payer with exactly $1,500", () => { expect(TRANSFER_TEMPLATE_FEE).toBe(1500); expect(templateProblem("template", { payer: "transferor", confirmed: true })).toBeNull(); });
  it("does not charge for uploaded paperwork", () => expect(templateFeeStatus("upload", "completed")).toBeNull());
  it("cancelled transfers have no fee due", () => expect(templateFeeStatus("template", "cancelled")).toBe("not_due"));
  it("approved transfers require billing review", () => expect(templateFeeStatus("template", "completed")).toBe("billing_review"));
  const t = { id: "a", offering_id: "f", status: "completed", paperwork_source: "template", template_fee_payer: "client", template_fee_cents: 150000 };
  it("includes confirmed client fees in invoice preparation", () => expect(templateBillingLines([t], [], "f")[0]).toMatchObject({ amount_cents: 150000, source_ref: "transfer_template:a", offering_id: "f" }));
  it("never bills an investor's fee to the client", () => expect(templateBillingLines([{ ...t, template_fee_payer: "new_holder" }], [])).toEqual([]));
  it("never rebills a recorded source", () => expect(templateBillingLines([t], ["transfer_template:a"])).toEqual([]));
  it("does not bill unapproved transfers or another fund", () => { expect(templateBillingLines([{ ...t, status: "requested" }], [])).toEqual([]); expect(templateBillingLines([t], [], "other")).toEqual([]); });
  it("renders the exact parties and amounts without claiming signatures", () => { const text = transferTemplateText({ fund: "Example Fund", from: "Jordan Example", to: "Riley Sample", kind: "partial", commitmentCents: 5000000, fundedCents: 2000000, date: "2026-12-23", reason: "Family plan" }); expect(text).toContain("Receiving holder: Riley Sample"); expect(text).toContain("$50,000.00"); expect(text).toContain("This draft is not signed"); });
});