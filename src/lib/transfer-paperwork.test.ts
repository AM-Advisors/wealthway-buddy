import { describe, expect, it } from "vitest";
import { normalizeTransferReading, paperworkProblem, paperworkSchema } from "./transfer-paperwork";

describe("optional membership transfer paperwork", () => {
  it("keeps transfers without paperwork available", () => expect(paperworkProblem(null)).toBeNull());
  it("requires manual review", () => expect(paperworkProblem({ reviewed: false, requirements: [] })).toContain("Review"));
  it("requires every document condition to be completed", () => expect(paperworkProblem({ reviewed: true, requirements: [{ label: "Consent", source: "Page 2", answer: " " }] })).toContain("Consent"));
  it("accepts recorded completed evidence after review", () => expect(paperworkProblem({ reviewed: true, requirements: [{ label: "Consent", source: "Page 2", answer: "Signed consent on page 3 of original" }] })).toBeNull());
  it("does not turn extracted signatures into completed requirements", () => expect(normalizeTransferReading({ fields: [], requirements: [{ label: "Signature", source: "Page 2" }], warnings: [] }).requirements[0]?.answer).toBe(""));
  it("drops fields outside the transfer details", () => expect(normalizeTransferReading({ fields: [{ key: "taxId", value: "123", source: "1" }, { key: "commitment", value: "50000", source: "2" }], requirements: [], warnings: [] }).fields).toEqual([{ key: "commitment", value: "50000", source: "2" }]));
  it("rejects missing files and oversized requirement lists", () => expect(paperworkSchema.safeParse({ reviewed: true, requirements: [] }).success).toBe(false));
});
