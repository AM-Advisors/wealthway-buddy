import type { LinkSessionState } from "./fund-verification-link-model";

/** Presentation only: use the reader's fund-scoped matches, never infer new identities. */
export type VerificationDisplayRow = {
  sessionId: string;
  status: string | null;
  state: LinkSessionState;
  onboardingId: string | null;
  possibleMatch: { onboardingId: string; name: string } | null;
};

export function sessionDecisionKind(status: string | null): "approved" | "review" | "declined" | "neutral" {
  const value = status?.trim().toLowerCase();
  if (value === "approved") return "approved";
  if (value === "in review" || value === "resubmitted") return "review";
  if (value === "declined") return "declined";
  return "neutral";
}

export function relatedSessionEvidence(row: VerificationDisplayRow, rows: VerificationDisplayRow[]) {
  const id = row.onboardingId ?? row.possibleMatch?.onboardingId;
  const others = id ? rows.filter((other) => other.sessionId !== row.sessionId &&
    (other.onboardingId ?? other.possibleMatch?.onboardingId) === id) : [];
  const linked = others.filter((other) => other.state === "on_fund" && other.onboardingId === id);
  return {
    otherCount: new Set(others.map((other) => other.sessionId)).size,
    extra: Boolean(row.possibleMatch && linked.length),
    linkedApproved: linked.some((other) => sessionDecisionKind(other.status) === "approved"),
  };
}