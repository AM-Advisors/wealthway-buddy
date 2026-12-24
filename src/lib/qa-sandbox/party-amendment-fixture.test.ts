import { describe, expect, it } from "vitest";
import { createQaInvestorChanges } from "./investor-changes-fixture";
import { handleQaPartyAmendment, createQaPartyState } from "./party-amendment-fixture";
import { QA_DATE_SOURCES } from "./date-amendment-fixture";
describe("fictional party amendment transitions", () => {
  function prepare() {
    const state = createQaInvestorChanges(); state.partyState = createQaPartyState();
    const removedId = state.partyState.parties[0]!.id;
    const { id } = handleQaPartyAmendment("requestPartyAmendmentFn", { onboardingId: state.investors[0]!.onboardingId, agreements: [{ key: QA_DATE_SOURCES[0]!.key, fingerprint: QA_DATE_SOURCES[0]!.fingerprint }], addedIds: [], removedIds: [removedId], reason: "Remove joint party", effectiveDate: "2026-12-23", reviewed: true }, "staff", state) as { id: string };
    return { state, id };
  }
  it("preserves current parties and amounts while a request is open", () => { const { state } = prepare(); expect(state.partyState?.parties[0]?.status).toBe("active"); expect(state.investors[0]).toMatchObject({ commitmentCents: 25000000, fundedCents: 10000000 }); });
  it("cancellation changes no holdings or parties", () => { const { state, id } = prepare(); const before = structuredClone(state.investors); handleQaPartyAmendment("finishPartyAmendmentFn", { id, cancel: true, reason: "Cancelled by preparer" }, "staff", state); expect(state.investors).toEqual(before); expect(state.partyState?.parties[0]?.status).toBe("active"); });
  it("refuses effectiveness without signatures", () => { const { state, id } = prepare(); expect(() => handleQaPartyAmendment("finishPartyAmendmentFn", { id, cancel: false }, "staff", state)).toThrow(/signatures/); });
  it("refuses signing as a different fictional person", () => { const { state, id } = prepare(); state.partyState!.signer = "fund"; const r = state.partyState!.amendments[0]!; expect(() => handleQaPartyAmendment("signPartyAmendmentFn", { id, signerKey: "main", name: "Jordan Example", agreed: true, text: r.text }, "staff", state)).toThrow(/designated/); });
  it("refuses stale agreement source fingerprints", () => { const state = createQaInvestorChanges(); state.partyState = createQaPartyState(); expect(() => handleQaPartyAmendment("requestPartyAmendmentFn", { onboardingId: "x", agreements: [{ key: QA_DATE_SOURCES[0]!.key, fingerprint: "stale" }], addedIds: [], removedIds: [state.partyState!.parties[0]!.id], reason: "Remove party", effectiveDate: "2026-12-23", reviewed: true }, "staff", state)).toThrow(/agreement changed/); });
  it("does not let a manager record an inability exception", () => { const { state, id } = prepare(); expect(() => handleQaPartyAmendment("excuseAmendmentSignerFn", { id, signerKey: state.partyState!.parties[0]!.id, file: { fileName: "evidence.txt" }, reviewed: true, reason: "Unable, evidence reviewed" }, "manager", state)).toThrow(/review/); });
});