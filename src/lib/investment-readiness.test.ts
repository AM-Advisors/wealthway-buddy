import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { determineOnboardingRequirements, type OfferingRequirements } from "./investor-onboarding-model";
import { computeReadiness, readinessView, readinessTransitions, readinessTaskPlan, type ReadinessInput } from "./investment-readiness";

const NOW = "2026-09-28T00:00:00Z";
const offering = (o: Partial<OfferingRequirements> = {}): OfferingRequirements => ({ accreditationRequired: false, kycRequired: true, kybRequired: true, amlRequired: true, taxDocumentRequired: true, subscriptionQuestionnaireRequired: false, ...o });
const reqs = (p: { kyc?: string; aml?: string; tax?: string; sig?: boolean; profileType?: string; kyb?: string; acc?: string; off?: Partial<OfferingRequirements> } = {}) =>
  determineOnboardingRequirements({
    offering: offering(p.off),
    person: { personId: "p1", kycStatus: p.kyc ?? "verified", amlStatus: p.aml ?? "clear" },
    profile: { profileId: "pr1", profileType: p.profileType ?? "individual", kybStatus: p.kyb ?? null, entityAmlStatus: "clear", relatedPeople: p.profileType === "llc" ? [{ role: "control_person", kycStatus: "verified" }, { role: "beneficial_owner", kycStatus: "verified" }, { role: "authorized_signer", kycStatus: "verified" }] : [], taxFormStatus: p.tax ?? "complete", accreditationStatus: p.acc ?? null },
    subscription: { requestedAmountCents: 10_000_000, documentsPrepared: true, signatureStatus: p.sig === false ? null : "completed" },
    nowIso: NOW,
  });
const input = (o: Partial<ReadinessInput> = {}, r = reqs()): ReadinessInput => ({ requirements: r, stage: "harmonious_review", fundingStatus: "not_funded", approvedToFundAt: null, acceptedAt: null, acceptedAmountCents: null, closedAt: null, exceptions: [], ...o });
const item = (res: any, k: string) => res.items.find((i: any) => i.key === k);

describe("investment readiness engine", () => {
  it("has the eight canonical stages", () => {
    expect(computeReadiness(input()).stages.map((s) => s.title)).toEqual(["Investment Profile", "Identity / Entity Verification", "Eligibility & Accreditation", "Tax", "Subscription Documents", "Funding", "Close Readiness", "Closed"]);
  });
  it("KYC completion advances identity automatically", () => {
    expect(item(computeReadiness(input({}, reqs({ kyc: "not_started" }))), "identity_verification").status).toBe("needs_investor");
    expect(item(computeReadiness(input({}, reqs({ kyc: "verified" }))), "identity_verification").status).toBe("complete");
  });
  it("KYB applies to entity profiles only", () => {
    expect(item(computeReadiness(input({}, reqs())), "entity_verification").status).toBe("not_applicable");
    expect(item(computeReadiness(input({}, reqs({ profileType: "llc", kyb: "pending" }))), "entity_verification").status).toBe("under_review");
  });
  it("accreditation only applies where the offering requires it", () => {
    expect(item(computeReadiness(input()), "accreditation").status).toBe("not_applicable");
    expect(item(computeReadiness(input({}, reqs({ off: { accreditationRequired: true } }))), "accreditation").status).toBe("needs_investor");
  });
  it("Box signature completion advances signature", () => {
    expect(item(computeReadiness(input({}, reqs({ sig: false }))), "signature").status).toBe("needs_investor");
    expect(item(computeReadiness(input()), "signature").status).toBe("complete");
  });
  it("investor 'sent wire' never completes funding; reconciliation does", () => {
    const sent = computeReadiness(input({ approvedToFundAt: NOW, fundingStatus: "investor_reports_sent" }));
    expect(item(sent, "funding").status).toBe("needs_harmonious");
    expect(sent.nextAction).toEqual({ label: "Reconcile incoming wire", owner: "harmonious" });
    expect(item(computeReadiness(input({ approvedToFundAt: NOW, fundingStatus: "funded" })), "funding").status).toBe("complete");
  });
  it("Not Applicable items do not reduce completion", () => {
    const r = computeReadiness(input());
    expect(r.requiredCount).toBe(r.items.filter((i) => i.required).length);
    expect(r.items.filter((i) => i.status === "not_applicable").every((i) => !i.required)).toBe(true);
  });
  it("required verification still blocks readiness after signing and reconciled funding", () => {
    const r = computeReadiness(input({ approvedToFundAt: NOW, fundingStatus: "funded" }, reqs({ kyc: "not_started" })));
    expect(r.closeReady).toBe(false);
    expect(r.closeBlockers).toContain("Identity verification");
    expect(r.terminal).toBeNull();
    const ok = computeReadiness(input({ approvedToFundAt: NOW, fundingStatus: "funded" }));
    expect(ok.closeReady).toBe(true);
    expect(ok.percentComplete).toBe(100);
    expect(ok.nextAction).toEqual({ label: "Ready to close", owner: null });
    expect(ok.terminal).toBeNull();
  });
  it("funding approval depends on earlier stages (server-side dependency)", () => {
    const r = computeReadiness(input({}, reqs({ kyc: "not_started" })));
    expect(item(r, "approved_to_fund").status).toBe("not_started");
    expect(r.nextAction?.owner).toBe("investor");
  });
  it("only the fund manager owns subscription approval; approval never reconciles funds", () => {
    const pending = computeReadiness(input());
    expect(item(pending, "approved_to_fund").owner).toBe("fund_manager");
    expect(item(pending, "approved_to_fund").status).toBe("needs_fund_manager");
    const approved = computeReadiness(input({ approvedToFundAt: NOW }));
    expect(item(approved, "approved_to_fund").status).toBe("complete");
    expect(item(approved, "funding").status).toBe("needs_investor");
  });
  it("a Harmonious/compliance blocker is not the fund manager's to clear", () => {
    const r = computeReadiness(input({ approvedToFundAt: NOW, fundingStatus: "funded", acceptedAt: NOW, acceptedAmountCents: 1, exceptions: [{ severity: "blocking", owner: "harmonious" }] }));
    expect(r.closeReady).toBe(false);
    expect(item(r, "exceptions").owner).toBe("harmonious");
  });
  it("close amount mismatch belongs to the fund manager", () => {
    const r = computeReadiness(input({ approvedToFundAt: NOW, fundingStatus: "funded", acceptedAt: NOW, acceptedAmountCents: 100, closeAmountCents: 200 }));
    expect(item(r, "close_amount").owner).toBe("fund_manager");
    expect(r.closeReady).toBe(false);
  });
  it("fund-manager view shows safe labels only, no reasons or sources", () => {
    const v: any = readinessView(computeReadiness(input({}, reqs({ tax: "missing" }))), "manager");
    expect(JSON.stringify(v)).not.toMatch(/"reason"|"source"|Didit|TIN/);
    expect(v.stages.find((s: any) => s.stage === "tax").safeLabel).toBe("Tax information required");
  });
  it("same investment yields the same checklist from fund and investor views", () => {
    const r = computeReadiness(input());
    const a: any = readinessView(r, "manager"), b: any = readinessView(r, "investor");
    expect(a.items.map((i: any) => [i.key, i.status])).toEqual(b.items.map((i: any) => [i.key, i.status]));
    expect(a.percentComplete).toBe(b.percentComplete);
  });
  it("different profiles produce independent results", () => {
    const a = computeReadiness(input({}, reqs({ profileType: "individual" })));
    const b = computeReadiness(input({}, reqs({ profileType: "llc", kyb: "not_started" })));
    expect(item(a, "entity_verification").status).not.toBe(item(b, "entity_verification").status);
  });
});

describe("subscription accepted is automatic", () => {
  const stage = (res: any, k: string) => res.stages.find((s: any) => s.stage === k).status;
  it("stays not started until funding is reconciled, keeping Close Readiness from completing", () => {
    for (const fundingStatus of ["not_funded", "investor_reports_sent"]) {
      const res = computeReadiness(input({ approvedToFundAt: NOW, fundingStatus }));
      expect(item(res, "acceptance")).toMatchObject({ status: "not_started", owner: null, action: null });
      expect(stage(res, "close_readiness")).not.toBe("complete");
      expect(res.closeReady).toBe(false);
      expect(res.closeBlockers).toContain("Subscription accepted");
      expect((readinessView(res, "manager").stages as any[]).find((s) => s.stage === "close_readiness")?.safeLabel).not.toBe("Ready to close");
    }
  });
  it("completes by itself once funding is reconciled and signatures and checks are done", () => {
    const res = computeReadiness(input({ approvedToFundAt: NOW, fundingStatus: "funded" }));
    expect(item(res, "acceptance")).toMatchObject({ status: "complete", owner: null, action: null });
    expect(stage(res, "close_readiness")).toBe("complete");
    expect(res.closeReady).toBe(true);
  });
  it("waits for signatures and checks when funds arrive early", () => {
    const res = computeReadiness(input({ fundingStatus: "funded" }, reqs({ sig: false })));
    expect(item(res, "acceptance")).toMatchObject({ status: "not_started", reason: "Required signatures and checks must be complete first." });
    expect(stage(res, "close_readiness")).not.toBe("complete");
  });
  it("waits while a blocking issue is open", () => {
    const res = computeReadiness(input({ fundingStatus: "funded", exceptions: [{ severity: "blocking", owner: "harmonious" }] }));
    expect(item(res, "acceptance").status).toBe("not_started");
    expect(stage(res, "close_readiness")).toBe("blocked");
  });
  it("never asks anyone to accept or admit, and never opens a task for it", () => {
    for (const o of [{}, { fundingStatus: "funded" }, { approvedToFundAt: NOW, fundingStatus: "funded" }]) {
      for (const requirements of [reqs(), reqs({ sig: false, kyc: "not_started", tax: "missing" })]) {
        const res = computeReadiness(input(o, requirements));
        expect(res.items.map((i) => i.key)).not.toContain("manager_approval");
        expect(res.items.some((i) => /admit|accept subscription/i.test(i.action ?? ""))).toBe(false);
        expect(res.nextAction?.label ?? "").not.toMatch(/admit|accept/i);
        const plan = readinessTaskPlan(new Set(["manager_approval", "acceptance"]), res);
        expect(plan.resolve).toEqual(["manager_approval", "acceptance"]);
        expect(plan.create.map((t) => t.key)).not.toContain("acceptance");
      }
    }
  });
});

describe("audit and tasks", () => {
  it("still blocks readiness for an unsigned agreement or missing tax form", () => {
    for (const requirements of [reqs({ sig: false }), reqs({ tax: "missing" })]) {
      expect(computeReadiness(input({ fundingStatus: "funded" }, requirements)).closeReady).toBe(false);
    }
  });
  it("still blocks readiness for an unreconciled wire or an open blocking issue", () => {
    expect(computeReadiness(input({ approvedToFundAt: NOW, fundingStatus: "investor_reports_sent" })).closeReady).toBe(false);
    expect(computeReadiness(input({ fundingStatus: "funded", exceptions: [{ severity: "blocking", owner: "harmonious" }] })).closeReady).toBe(false);
  });
  it("retains the real fund countersignature task when funds have already arrived", () => {
    const requirements = reqs({ sig: false }).map(r => r.key === "signature" ? { ...r, awaitingCountersign: true } : r);
    const result = computeReadiness(input({ fundingStatus: "funded" }, requirements));
    expect(readinessTaskPlan(new Set(), result).create.map(t => t.key)).toContain("signature");
    expect(item(result, "signature").owner).toBe("fund_manager");
    expect(result.closeReady).toBe(false);
  });
  it("automatic subscription preparation is not assigned to a person or queued as routine work", () => {
    const requirements = reqs({ sig: false }).map(r => r.key === "subscription_documents" ? { ...r, state: "missing" as const } : r);
    const result = computeReadiness(input({}, requirements));
    expect(item(result, "subscription_documents")).toMatchObject({ status: "in_progress", owner: null, action: null, blocking: true });
    const plan = readinessTaskPlan(new Set(["subscription_documents"]), result);
    expect(plan.create.map(t => t.key)).not.toContain("subscription_documents");
    expect(plan.resolve).toContain("subscription_documents");
    expect(item(result, "signature")).toMatchObject({ status: "not_started", owner: null, action: null });
    expect(result.closeReady).toBe(false);
  });
  it("automated transitions produce audit entries only when status changes", () => {
    const r = computeReadiness(input());
    const first = readinessTransitions({}, r);
    expect(first.length).toBe(r.items.length);
    const prev = Object.fromEntries(r.items.map((i) => [i.key, i.status]));
    expect(readinessTransitions(prev, r)).toEqual([]);
  });
  it("creates a task when action is required, never duplicates, resolves when source resolves", () => {
    const r = computeReadiness(input({}, reqs({ sig: false })));
    const p1 = readinessTaskPlan(new Set(), r);
    expect(p1.create.map((c) => c.key)).toContain("signature");
    const p2 = readinessTaskPlan(new Set(["signature"]), r);
    expect(p2.create.map((c) => c.key)).not.toContain("signature");
    const done = computeReadiness(input());
    expect(readinessTaskPlan(new Set(["signature"]), done).resolve).toContain("signature");
  });
});

describe("server wiring", () => {
  const src = readFileSync("src/lib/investor-onboarding.server.ts", "utf8");
  // Readiness section only; personal-link helpers that follow it are separate.
  const seg = src.slice(src.indexOf("investment readiness"), src.indexOf("export async function getPersonalLink"));
  it("uses the canonical access check and fund scoping", () => {
    expect(seg).toContain("assertOnboardingAccess(userId, onboardingId)");
    // Fund-wide readiness uses the shared roster check (managers manage, team/company viewers read).
    expect(seg).toContain("fundRosterViewer(userId, offeringId)");
    expect(seg).toContain("readinessView(result, access.role)");
  });
  it("never writes to investment, compliance, funding or email records", () => {
    expect(seg).not.toMatch(/from\("investor_onboardings"\)\.(update|insert|upsert)/);
    expect(seg).not.toMatch(/sendOnboardInvitationEmail|send.*Email\(/);
    const writes = [...seg.matchAll(/from\("([a-z_]+)"\)\.(insert|update|upsert)/g)].map((m) => m[1]);
    expect(new Set(writes)).toEqual(new Set(["investment_readiness_events", "investment_readiness_tasks", "onboarding_readiness_summaries"]));
  });
  it("close readiness is not available to investors", () => {
    expect(seg).toContain('forbid("close readiness is a fund view.")');
  });
});

describe("subscription signed outside the platform", () => {
  it("completes the signature step once Harmonious has loaded the copy", () => {
    expect(item(computeReadiness(input({ outsideSubscription: { signedOn: "2026-09-01" } }, reqs({ sig: false }))), "signature").status).toBe("complete");
  });
  it("leaves signature open without it", () => {
    expect(item(computeReadiness(input({ outsideSubscription: null }, reqs({ sig: false }))), "signature").status).toBe("needs_investor");
  });
  it("never completes funding", () => {
    expect(item(computeReadiness(input({ outsideSubscription: { signedOn: "2026-09-01" } }, reqs({ sig: false }))), "funding").status).not.toBe("complete");
  });
  it("counts the financial background and compliance answers in the signed agreement", () => {
    const r = reqs({ sig: false }).map((x) => (x.key === "bsa_aml" || x.key === "bad_actor" ? { ...x, state: "missing" as const } : x));
    const res = computeReadiness(input({ outsideSubscription: { signedOn: "2026-09-01" } }, r));
    expect(item(res, "bsa_aml").status).toBe("complete");
    expect(item(res, "bad_actor").status).toBe("complete");
  });
  it("still asks for a missing tax form", () => {
    expect(item(computeReadiness(input({ outsideSubscription: { signedOn: "2026-09-01" } }, reqs({ sig: false, tax: "missing" }))), "tax_documentation").status).toBe("needs_investor");
  });
});

describe("blocked issue reason", () => {
  it("shows why the record is blocked to staff, never to the investor or fund manager", async () => {
    const { readinessView } = await import("@/lib/investment-readiness");
    const r = computeReadiness(input({ approvedToFundAt: NOW, fundingStatus: "funded", exceptions: [{ severity: "blocking", owner: "harmonious", type: "underfunding", detail: "Expected 225000000 cents, received 150000000 cents." }] }));
    const ex = r.items.find((i) => i.key === "exceptions")!;
    expect(ex.status).toBe("blocked");
    expect(ex.reason).toBe("Underfunding: expected $2,250,000, received $1,500,000 (short $750,000)");
    expect((readinessView(r, "investor").items.find((i: any) => i.key === "exceptions") as any).reason).toBeUndefined();
    expect((readinessView(r, "manager").items.find((i: any) => i.key === "exceptions") as any).reason).toBeUndefined();
  });
  it("signed tax form on file: tax classification moves off the investor", () => {
    const base = reqs();
    const set = (taxDoc: string) => base.map((r: any) => r.key === "tax_classification" ? { ...r, state: "missing" } : r.key === "tax_documentation" ? { ...r, state: taxDoc } : r);
    const withForm = item(computeReadiness(input({}, set("valid") as any)), "tax_classification");
    expect(withForm).toBeTruthy(); { expect(withForm.owner).toBe("harmonious"); expect(withForm.status).toBe("needs_harmonious"); }
    const noForm = item(computeReadiness(input({}, set("missing") as any)), "tax_classification");
    expect(noForm.owner).toBe("investor");
  });
  it("uploaded tax form under review: one open tax item, not two", () => {
    const set = reqs().map((r: any) => r.key === "tax_classification" ? { ...r, state: "missing" } : r.key === "tax_documentation" ? { ...r, state: "review_required" } : r);
    const r = computeReadiness(input({}, set as any));
    const cls = item(r, "tax_classification");
    expect(cls.status).toBe("not_started");
    expect(cls.owner).toBeNull();
    expect(item(r, "tax_documentation").status).toBe("under_review");
    expect(item(r, "tax_documentation").action).toBe("Confirm uploaded tax form");
  });
});

describe("funds already received", () => {
  it("never asks to release wire instructions once capital is reconciled", () => {
    const r = computeReadiness(input({ fundingStatus: "funded" }));
    const a = r.items.find((i) => i.key === "approved_to_fund")!;
    expect(a.label).toBe("Capital already received");
    expect(a.status).toBe("complete");
    expect(r.items.find((i) => i.key === "manager_approval")).toBeUndefined();
  });
});

describe("investor signed, only the fund countersignature is left", () => {
  it("hands the signature step to the fund manager without completing it", () => {
    const r = reqs({ sig: false }).map((x) => (x.key === "signature" ? { ...x, awaitingCountersign: true } : x));
    const sig = item(computeReadiness(input({}, r)), "signature");
    expect(sig.status).toBe("needs_fund_manager");
    expect(sig.owner).toBe("fund_manager");
    expect(sig.action).toBe("Investor signed: awaiting fund countersignature");
  });
  it("still asks the investor when they have not signed", () => {
    expect(item(computeReadiness(input({}, reqs({ sig: false }))), "signature").owner).toBe("investor");
  });
});

describe("compliance screening waits for identity", () => {
  it("is not a Harmonious task before the investor submits identity", () => {
    const res = computeReadiness(input({}, reqs({ kyc: "not_started", aml: "not_started" })));
    const aml = res.items.find((i) => i.key === "aml");
    expect(aml?.owner).not.toBe("harmonious");
    expect(aml?.status).toBe("not_started");
  });
});
