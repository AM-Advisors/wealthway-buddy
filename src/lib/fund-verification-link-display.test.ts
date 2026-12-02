import { describe, expect, it } from "vitest";
import { relatedSessionEvidence, sessionDecisionKind, type VerificationDisplayRow } from "./fund-verification-link-display";

const row = (sessionId: string, options: Partial<VerificationDisplayRow> = {}): VerificationDisplayRow => ({
  sessionId, status: "In Review", state: "needs_adding", onboardingId: null,
  possibleMatch: { onboardingId: "investor-1", name: "Alex Example" }, ...options,
});

describe("verification session display evidence", () => {
  it("recognizes an extra session against a linked approved check on the same investment", () => {
    const extra = row("extra");
    expect(relatedSessionEvidence(extra, [extra, row("linked", { state: "on_fund", onboardingId: "investor-1", possibleMatch: null, status: "Approved" })]))
      .toEqual({ otherCount: 1, extra: true, linkedApproved: true });
  });
  it("does not treat a linked review as approved", () => {
    const extra = row("extra");
    expect(relatedSessionEvidence(extra, [extra, row("linked", { state: "on_fund", onboardingId: "investor-1", possibleMatch: null })]).linkedApproved).toBe(false);
  });
  it("keeps two unlinked matches distinct without claiming an existing linked check", () => {
    const first = row("first");
    expect(relatedSessionEvidence(first, [first, row("second")])).toEqual({ otherCount: 1, extra: false, linkedApproved: false });
  });
  it("does not associate unmatched or different-investment sessions", () => {
    const first = row("first", { possibleMatch: null });
    expect(relatedSessionEvidence(first, [first, row("other")]).otherCount).toBe(0);
    expect(relatedSessionEvidence(row("match"), [row("other", { onboardingId: "investor-2", possibleMatch: null, state: "on_fund", status: "Approved" })]).extra).toBe(false);
  });
  it("projects provider decisions separately from fund membership", () => {
    expect(sessionDecisionKind("Approved")).toBe("approved");
    expect(sessionDecisionKind("In Review")).toBe("review");
    expect(sessionDecisionKind("Declined")).toBe("declined");
    expect(sessionDecisionKind("Not Started")).toBe("neutral");
    expect(sessionDecisionKind(null)).toBe("neutral");
  });
});