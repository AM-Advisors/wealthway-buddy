import { describe, it, expect } from "vitest";
import { rosterFilterMatches, rosterProgress, fundInvestorsSummary, rosterNextLabel } from "@/lib/investor-record-model";

const row = (owner: string, items: { key: string; status: string }[], closeReady = false) => ({ onboardingId: owner + items.length, closeReady, nextAction: { owner }, readiness: { items, terminal: false, completeCount: items.filter(i => i.status === "complete").length, requiredCount: items.length } }) as any;

describe("investor roster filter boxes", () => {
  const waitingInvestor = row("investor", [{ key: "about", status: "complete" }, { key: "sign", status: "pending" }]);
  const waitingStaff = row("harmonious", [{ key: "about", status: "complete" }, { key: "aml", status: "pending" }]);
  it("each box shows the same rows it counts", () => {
    const s = fundInvestorsSummary([waitingInvestor.onboardingId, waitingStaff.onboardingId], [waitingInvestor, waitingStaff], 2);
    expect(s.needsInvestor).toBe(1);
    expect(s.needsHarmonious).toBe(1);
    expect(rosterFilterMatches("investor", waitingInvestor)).toBe(true);
    expect(rosterFilterMatches("investor", waitingStaff)).toBe(false);
    expect(rosterFilterMatches("harmonious", waitingStaff)).toBe(true);
    expect(rosterFilterMatches("all", waitingStaff)).toBe(true);
  });
  it("Waiting on investor box includes invitations", () => {
    const s = fundInvestorsSummary([], [], 3);
    expect(s.needsInvestor + s.invited).toBe(3);
  });
  it("funded investors fall under Ready or funded", () => {
    expect(rosterFilterMatches("done", row("investor", [{ key: "funding", status: "complete" }]))).toBe(true);
  });
  it("Ready or funded counts an investor who is both ready and funded only once", () => {
    const both = { ...row("investor", [{ key: "funding", status: "complete" }], true), onboardingId: "both" };
    const readyOnly = { ...row("investor", [{ key: "about", status: "complete" }], true), onboardingId: "ready-only" };
    const fundedOnly = { ...row("investor", [{ key: "funding", status: "complete" }], false), onboardingId: "funded-only" };
    const rows = [both, readyOnly, fundedOnly, waitingInvestor];
    const s = fundInvestorsSummary(rows.map((r) => r.onboardingId), rows, 0);
    expect(s.ready).toBe(2);
    expect(s.funded).toBe(2);
    expect(s.readyOrFunded).toBe(3);
    expect(rows.filter((r) => rosterFilterMatches("done", r)).length).toBe(s.readyOrFunded);
  });
  it("progress counts completed steps", () => {
    expect(rosterProgress(waitingInvestor)).toEqual({ done: 1, total: 2 });
  });
  it("uses the detail-page 18 of 18 instead of 19 completed raw items out of 22", () => {
    const items = [...Array.from({ length: 19 }, (_, n) => ({ key: `item-${n}`, status: "complete" })), ...Array.from({ length: 3 }, (_, n) => ({ key: `unused-${n}`, status: "not_applicable" }))];
    const closed = { ...row("investor", items), readiness: { items, terminal: "closed", completeCount: 18, requiredCount: 18 } };
    expect(rosterProgress(closed)).toEqual({ done: 18, total: 18 });
  });
  it("uses canonical partial progress without counting optional completed milestones", () => {
    const partial = { ...waitingInvestor, readiness: { ...waitingInvestor.readiness, completeCount: 12, requiredCount: 18 } };
    expect(rosterProgress(partial)).toEqual({ done: 12, total: 18 });
  });
  it("does not invent totals while required counts are unavailable", () => {
    expect(rosterProgress(undefined)).toBeNull();
    expect(rosterProgress({ onboardingId: "missing", closeReady: false, readiness: { items: [{ key: "about", status: "complete" }] } })).toBeNull();
    expect(rosterProgress({ onboardingId: "empty", closeReady: false, readiness: { completeCount: 0, requiredCount: 0 } })).toEqual({ done: 0, total: 0 });
  });
  it("an unfinished step with nobody assigned is never shown as No action needed", () => {
    const stalled = { onboardingId: "c", closeReady: false, nextAction: null, readiness: { terminal: null, items: [{ key: "subscription_documents", status: "in_progress" }], stages: [{ title: "Tax", status: "complete" }, { title: "Subscription Documents", status: "in_progress" }] } } as any;
    expect(rosterNextLabel(stalled)).toBe("Needs follow-up: Subscription Documents not finished");
  });
  it("No action needed only when nothing is left", () => {
    expect(rosterNextLabel({ onboardingId: "r", closeReady: true, nextAction: null, readiness: { items: [] } } as any)).toBe("No action needed");
    expect(rosterNextLabel({ onboardingId: "n", closeReady: false, nextAction: { label: "Sign subscription documents" }, readiness: { items: [] } } as any)).toBe("Sign subscription documents");
  });
});
