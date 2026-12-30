import { appUrl, safeInternalPath } from "@/lib/app-origins";

export type VerificationCheck = "KYC" | "KYB" | "AML";

export function verificationOutcomeLabel(status?: string | null): string {
  const s = String(status ?? "").trim().toLowerCase().replace(/\s+/g, "_");
  if (s === "flagged") return "flagged for review";
  if (s === "failed") return "failed";
  if (s === "declined") return "declined";
  if (s === "rejected") return "rejected";
  return "needs review";
}

/** Only a subject identifier (recorded name, ID check name, or fallback email) and outcome label — never screening evidence. */
export function verificationReviewTitle(check: VerificationCheck, name?: string | null, account = false, status?: string | null): string {
  const label = `${account ? "Account " : ""}${check} ${verificationOutcomeLabel(status)}`;
  return name?.trim() ? `${name.trim()} | ${label}` : label;
}

/** Processing is not a request for human confirmation. */
export function verificationNeedsConfirmation(status: string | null | undefined): boolean {
  return ["review", "in_review", "requires_review", "needs_review", "flagged", "failed", "declined", "rejected"].includes(String(status ?? "").trim().toLowerCase().replace(/\s+/g, "_"));
}

/** Staff alerts land directly on Operations, independent of team ownership. */
export function operationsNoticeUrl(path?: string | null, offeringId?: string | null): string {
  const fallback = offeringId ? `/ops/fund/${encodeURIComponent(offeringId)}` : "/ops/queue";
  const safe = safeInternalPath(path, fallback);
  return appUrl("ops", safe === "/ops" || safe.startsWith("/ops/") ? safe : fallback);
}

export function verificationNotice(input: { check: VerificationCheck; status?: string | null | undefined; ref: string; offeringId?: string | null; clientId?: string | null; path?: string | null; subjectName?: string | null; account?: boolean }) {
  if (!verificationNeedsConfirmation(input.status)) return null;
  const unlinkedPlace = !input.offeringId && !input.clientId ? (input.account ? "Unlinked account" : "No fund linked") : null;
  return {
    kind: "verification_confirmation",
    title: verificationReviewTitle(input.check, input.subjectName, Boolean(input.account), input.status),
    ref: `${input.check}:${input.ref}:${input.status}`,
    offeringId: input.offeringId ?? null,
    ...(input.clientId ? { clientId: input.clientId } : {}),
    ...(unlinkedPlace ? { placeLabel: unlinkedPlace } : {}),
    path: input.path ?? "/ops/queue",
    once: true,
  };
}