import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  acknowledgmentsComplete,
  retainedDocumentCompletion,
  documentApplies,
  documentObligations,
  executionState,
  investorDocumentAction,
  investorSignerRoles,
  offeringDocumentsSetupStatus,
  requiresCountersignature,
  signingConfigErrors,
  signingStatusForNewVersion,
  versionChangeImpact,
  versionState,
} from "./offering-document-model";

const server = readFileSync("src/lib/offering-document-setup.server.ts", "utf8");
const ui = readFileSync("src/components/offering-documents-setup.tsx", "utf8");

describe("offering documents - versions and approval", () => {
  it("uploads create new versions and never overwrite", () => {
    expect(server).toMatch(/version = Number\(latest\?\.version \?\? 0\) \+ 1/);
    expect(server).not.toMatch(/offering_document_versions"\)\.delete/);
  });
  it("uploaded is not approved; approved without usage is only approved", () => {
    expect(versionState({ approval: "uploaded_review_required", usage: "signature", signingStatus: "confirmed" })).toBe("uploaded_review_required");
    expect(versionState({ approval: "approved", usage: null, signingStatus: "not_configured" })).toBe("approved_for_use");
  });
  it("reference and acknowledgment are ready once approved; signature needs confirmed setup", () => {
    expect(versionState({ approval: "approved", usage: "reference", signingStatus: "not_configured" })).toBe("ready_for_use");
    expect(versionState({ approval: "approved", usage: "acknowledgment", signingStatus: "not_configured" })).toBe("ready_for_use");
    expect(versionState({ approval: "approved", usage: "signature", signingStatus: "not_configured" })).toBe("signing_setup_required");
    expect(versionState({ approval: "approved", usage: "signature", signingStatus: "confirmed" })).toBe("ready_for_use");
  });
  it("a new version requires signing-setup review rather than copying readiness", () => {
    expect(signingStatusForNewVersion({ signers: [{ role: "investor", fields: ["signature"], order: 1 }] })).toBe("needs_review");
    expect(signingStatusForNewVersion(null)).toBe("not_configured");
    expect(server).toMatch(/signing_config: null/);
  });
  it("superseded versions stay superseded", () => {
    expect(versionState({ approval: "superseded", usage: "signature", signingStatus: "confirmed" })).toBe("superseded");
  });
  it("Generate from Template is not exposed", () => {
    expect(ui).not.toMatch(/Generate from Template/i);
  });
});

describe("applicability", () => {
  it("by profile type and class; empty means all", () => {
    expect(documentApplies({}, { profileType: "llc", classKey: null })).toBe(true);
    expect(documentApplies({ profileTypes: ["individual"] }, { profileType: "llc", classKey: null })).toBe(false);
    expect(documentApplies({ classKeys: ["a"] }, { profileType: "llc", classKey: "b" })).toBe(false);
    expect(documentApplies({ classKeys: ["a"] }, { profileType: "llc", classKey: "a" })).toBe(true);
  });
});

describe("signers", () => {
  it("fund signatory countersign requires a chosen Fund Signatory", () => {
    const cfg = { signers: [{ role: "fund_signatory" as const, fields: ["signature" as const], order: 1 }] };
    expect(signingConfigErrors(cfg, { hasFundSignatory: false })).toHaveLength(1);
    expect(signingConfigErrors(cfg, { hasFundSignatory: true })).toHaveLength(0);
    expect(requiresCountersignature(cfg)).toBe(true);
  });
  it("each signer needs a signature or initials", () => {
    expect(signingConfigErrors({ signers: [{ role: "investor", fields: ["title"], order: 1 }] }, { hasFundSignatory: false }).length).toBe(1);
  });
  it("entity signers are explicit authorized signers; beneficial owners never sign by ownership", () => {
    const r = investorSignerRoles("llc", [
      { role: "beneficial_owner", personId: "bo" },
      { role: "authorized_signer", personId: "as" },
    ]);
    expect(r[0]!.role).toBe("entity_authorized_signer");
    expect(r[0]!.personIds).toEqual(["as"]);
  });
  it("joint and trust signers", () => {
    expect(investorSignerRoles("joint", [{ role: "joint_owner", personId: "j" }]).map((x) => x.role)).toEqual(["investor", "joint_investor"]);
    expect(investorSignerRoles("revocable_trust", [{ role: "trustee", personId: "t" }])[0]!.personIds).toEqual(["t"]);
  });
});

describe("execution", () => {
  it("sent is not signed; partial is not executed; investor-signed awaits countersignature", () => {
    expect(executionState([{ role: "investor", status: "sent" }])).toBe("sent");
    expect(executionState([{ role: "investor", status: "signed" }, { role: "joint_investor", status: "sent" }])).toBe("partially_signed");
    expect(executionState([{ role: "investor", status: "signed" }, { role: "fund_signatory", status: "sent" }])).toBe("awaiting_countersignature");
    expect(executionState([{ role: "investor", status: "signed" }, { role: "fund_signatory", status: "signed" }])).toBe("fully_executed");
  });
  it("acknowledgment never becomes a signature; reference never needs either", () => {
    const docs = [
      { id: "ppm", usage: "reference" as const, legacyRequiresSignature: true, activeVersion: 1 },
      { id: "oa", usage: "acknowledgment" as const, legacyRequiresSignature: false, activeVersion: 2 },
      { id: "sub", usage: "signature" as const, legacyRequiresSignature: false, activeVersion: 1 },
    ];
    const o = documentObligations(docs);
    expect(o.needsSignature.map((d) => d.id)).toEqual(["sub"]);
    expect(o.needsAck.map((d) => d.id)).toEqual(["oa"]);
    expect(acknowledgmentsComplete(o.needsAck, [{ documentId: "oa", version: 1 }])).toBe(false);
    expect(acknowledgmentsComplete(o.needsAck, [{ documentId: "oa", version: 2 }])).toBe(true);
  });
  it("investor actions use plain language", () => {
    expect(investorDocumentAction({ usage: "reference", legacyRequiresSignature: false, acknowledged: false, execution: "not_sent" })).toBe("Review");
    expect(investorDocumentAction({ usage: "signature", legacyRequiresSignature: false, acknowledged: false, execution: "sent" })).toBe("Continue Signing");
    expect(investorDocumentAction({ usage: "signature", legacyRequiresSignature: false, acknowledged: false, execution: "fully_executed" })).toBe("Completed");
  });
  it("executed investments keep their version; impact counts but changes nothing", () => {
    const r = versionChangeImpact(
      [
        { executedVersion: 1, execution: "fully_executed", profileType: "individual", classKey: "a" },
        { executedVersion: 1, execution: "sent", profileType: "llc", classKey: null },
        { executedVersion: null, execution: "not_sent", profileType: null, classKey: null },
      ],
      1,
    );
    expect(r).toMatchObject({ executedOldVersion: 1, awaitingSignature: 1, notYetSent: 1 });
    expect(server).not.toMatch(/document_signatures"\)\.update/);
  });
});

describe("setup status and access", () => {
  it("setup status never depends on investor execution", () => {
    expect(offeringDocumentsSetupStatus([]).status).toBe("not_started");
    expect(offeringDocumentsSetupStatus([{ category: "subscription_agreement", usage: "signature", activeState: "ready_for_use", latestState: "ready_for_use" }]).status).toBe("complete");
    expect(offeringDocumentsSetupStatus([{ category: "ppm", usage: null, activeState: null, latestState: "uploaded_review_required" }]).status).toBe("in_progress");
  });
  it("custom upload and approval remain Harmonious-only; template configuration uses a fund-scoped guard", () => {
    for (const fn of ["createSetupDocument", "uploadDocumentVersion", "approveDocumentVersion", "previewVersionImpact"]) {
      const body = server.slice(server.indexOf(`export async function ${fn}`));
      expect(body.slice(0, 400)).toMatch(/assertStaff\(/);
    }
    for (const fn of ["saveSigningConfig", "activateDocumentVersion"]) {
      const body = server.slice(server.indexOf(`export async function ${fn}`));
      expect(body.slice(0, 650)).toMatch(/assertTemplateEditor\(userId, d, input.version\)/);
    }
    expect(server).toMatch(/!a\.isStaff && !a\.offeringIds\.includes\(offeringId\)/);
    expect(server).toMatch(/row\.investor_user_id !== userId/);
    expect(server).toMatch(/d\.offering_id !== row\.offering_id/);
  });
});

import { appliedVersionFor, resignTargets, rolloutCounts } from "./offering-document-model";
describe("template rollout", () => {
  const inv = [
    { onboardingId: "a", execution: "fully_executed" as const },
    { onboardingId: "b", execution: "sent" as const },
    { onboardingId: "c", execution: "not_sent" as const },
  ];
  it("re-sign only targets investors already sent or signed", () => {
    expect(resignTargets(inv, 2)).toEqual(["a", "b"]);
    expect(resignTargets(inv, null)).toEqual([]);
  });
  it("counts each choice", () => {
    expect(rolloutCounts(inv, 2)).toMatchObject({ new_only: 1, all: 3, resign: 2 });
  });
  it("individual version wins over the template", () => {
    expect(appliedVersionFor("a", 3, [{ targetOnboardingId: "a", version: 4 }])).toEqual({ version: 4, reason: "individual" });
    expect(appliedVersionFor("b", 3, [{ targetOnboardingId: "a", version: 4 }])).toEqual({ version: 3, reason: "template" });
    expect(appliedVersionFor("b", null, [])).toEqual({ version: null, reason: "none" });
  });

  describe("new-investors-only replacements keep what an investor already completed", () => {
    // Calvin-shaped: signed SA v3, acknowledged PPM v1 and OA v2; fund now uses PPM v7 (ack) and OA v7 (signature).
    const ppm = { id: "ppm", usage: "acknowledgment" as const, legacyRequiresSignature: false, activeVersion: 7 };
    const oa = { id: "oa", usage: "signature" as const, legacyRequiresSignature: true, activeVersion: 7 };
    const sa = { id: "sa", usage: "signature" as const, legacyRequiresSignature: true, activeVersion: 4 };
    const acks = [{ documentId: "ppm", version: 1 }, { documentId: "oa", version: 2 }];
    const base = { needsAck: [ppm], needsSignature: [oa, sa], acks, signedDocumentIds: new Set(["sa"]), openResignDocumentIds: new Set<string>() };
    it("an investor who already signed stays complete", () => {
      expect(retainedDocumentCompletion({ ...base, hasSigned: true })).toMatchObject({ acksDone: true, signaturesDone: true });
    });
    it("an investor who has not signed yet must use the current versions", () => {
      expect(retainedDocumentCompletion({ ...base, hasSigned: false })).toMatchObject({ acksDone: false, signaturesDone: false });
    });
    it("an open re-sign item reopens that document", () => {
      expect(retainedDocumentCompletion({ ...base, hasSigned: true, openResignDocumentIds: new Set(["oa"]) })).toMatchObject({ acksDone: true, signaturesDone: false });
    });
    it("a document they never completed is still needed", () => {
      expect(retainedDocumentCompletion({ ...base, hasSigned: true, acks: [{ documentId: "oa", version: 2 }] }).acksDone).toBe(false);
    });
  });
});

describe("closed investments are not asked to sign again", () => {
  it("an unsent signature request on a closed investment reads No signature on file", async () => {
    const { closedInvestmentDocumentAction } = await import("./offering-document-model");
    expect(closedInvestmentDocumentAction("Review & Sign", { closed: true, resignOpen: false, execution: "not_sent" })).toBe("No signature on file");
  });
  it("an open re-sign request or a document actually sent keeps its action", async () => {
    const { closedInvestmentDocumentAction } = await import("./offering-document-model");
    expect(closedInvestmentDocumentAction("Review & Sign", { closed: true, resignOpen: true, execution: "not_sent" })).toBe("Review & Sign");
    expect(closedInvestmentDocumentAction("Continue Signing", { closed: true, resignOpen: false, execution: "sent" })).toBe("Continue Signing");
  });
  it("an investment that is not closed keeps Review & Sign", async () => {
    const { closedInvestmentDocumentAction } = await import("./offering-document-model");
    expect(closedInvestmentDocumentAction("Review & Sign", { closed: false, resignOpen: false, execution: "not_sent" })).toBe("Review & Sign");
  });
});

import { documentTitleFor } from "./offering-document-model";
describe("documentTitleFor", () => {
  it("uses the standard name when no custom name is given", () => {
    expect(documentTitleFor("operating_agreement", "  ")).toBe("Operating Agreement");
  });
  it("keeps a custom name for a core document", () => {
    expect(documentTitleFor("ppm", "Corps Erebor PPM (Amended)")).toBe("Corps Erebor PPM (Amended)");
  });
  it("refuses an unnamed Other document", () => {
    expect(documentTitleFor("other", "")).toBeNull();
  });
});

describe("offering documents - signature placement readiness", () => {
  it("a confirmed signature document still missing its fund signatory is not Ready for Use", async () => {
    const { documentVersionBadge } = await import("./offering-document-model");
    expect(documentVersionBadge({ state: "ready_for_use", usage: "signature", placementReady: false })).toEqual({ label: "Needs Fund Signatory", ready: false });
    expect(documentVersionBadge({ state: "ready_for_use", usage: "signature", placementReady: true })).toEqual({ label: "Ready for Use", ready: true });
  });
  it("review-only documents need no signature spots", async () => {
    const { documentVersionBadge } = await import("./offering-document-model");
    expect(documentVersionBadge({ state: "ready_for_use", usage: "acknowledgment", placementReady: false }).ready).toBe(true);
  });
  it("setup list reads placed spots with the same rule the signing send gate uses", () => {
    expect(server).toMatch(/offering_document_signature_blocks/);
    expect(server).toMatch(/signingConfigComplete\(/);
  });
});

describe("what investors see", () => {
  it("hides a document with uploads but none in use, and a removed one", async () => {
    const { investorVisibleDocument } = await import("./offering-document-model");
    expect(investorVisibleDocument({ active_version: null, current_version: 1, removed_at: null })).toBe(false);
    expect(investorVisibleDocument({ active_version: 2, current_version: 2, removed_at: "2026-12-01" })).toBe(false);
  });
  it("shows a document in use, one saved before versions existed, and what the investor already completed", async () => {
    const { investorVisibleDocument } = await import("./offering-document-model");
    expect(investorVisibleDocument({ active_version: 1, current_version: 2, removed_at: null })).toBe(true);
    expect(investorVisibleDocument({ active_version: null, current_version: 0, removed_at: null })).toBe(true);
    expect(investorVisibleDocument({ active_version: null, current_version: 1, removed_at: "2026-12-01" }, true)).toBe(true);
  });
});
