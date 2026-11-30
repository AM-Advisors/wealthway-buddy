import { describe, it, expect } from "vitest";
import { businessDocKind, businessDocumentEvidence, withBusinessDocuments } from "./business-documents";
import { profileDocumentRequirements } from "./profile-document-requirements";

const reqs = [{ key: "entity_verification", state: "missing" }] as any;

describe("business documents share one reader", () => {
  it("a trust certification on the profile counts as the trust agreement", () => {
    expect(businessDocKind("trust_certification", "trust")).toBe("operating_agreement");
  });
  it("subscription and accreditation files are not business documents", () => {
    expect(businessDocKind("subscription_agreement")).toBeNull();
    expect(businessDocKind("accreditation_proof")).toBeNull();
  });
  it("an upload from the verification page satisfies the checklist item", () => {
    const ev = businessDocumentEvidence([], [{ name: "trust.pdf", path: "profiles/p/formation/x/trust.pdf" }], "trust");
    const out = profileDocumentRequirements("trust", reqs, ev);
    expect(out.find((r) => r.kind === "operating_agreement")?.received).toBe(true);
  });
  it("a rejected profile document does not count", () => {
    const ev = businessDocumentEvidence([{ doc_kind: "operating_agreement", review_status: "rejected" }], [], "llc");
    expect(ev).toHaveLength(0);
  });
  it("accreditation evidence is kept alongside business documents", () => {
    const merged = withBusinessDocuments([{ kind: "accreditation_proof", status: "pending" }, { kind: "entity_formation", status: "x" }], []);
    expect(merged).toEqual([{ kind: "accreditation_proof", status: "pending" }]);
  });
});
