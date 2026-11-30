/**
 * Harmonious's decision on a business or trust check waiting for review.
 * Approval clears the business check (and its screening, when the reviewer confirms a
 * possible match was ruled out). Identity stays protected: the person who ran or
 * submitted the check cannot decide it.
 */
export type EntityDecisionInput = {
  action: "approve" | "decline";
  kybStatus: string | null | undefined;
  amlStatus: string | null | undefined;
  screeningCleared: boolean;
  deciderId: string;
  preparerIds: string[];
  note: string | null;
};

export function entityDecisionError(i: EntityDecisionInput): string | null {
  if (i.kybStatus !== "review") return i.kybStatus === "approved" ? "This business check is already approved." : "This business check isn't waiting for a decision.";
  if (i.preparerIds.includes(i.deciderId)) return "You ran or submitted this check, so another Harmonious reviewer needs to decide it.";
  if (i.action === "decline") return i.note?.trim() ? null : "Add a short reason so the investor knows what to fix.";
  if (i.amlStatus === "declined") return "The business screening failed. Decline the check or rerun screening instead.";
  if (i.amlStatus === "review" && !i.screeningCleared) return "Confirm the screening match was reviewed and ruled out before approving.";
  if (i.amlStatus !== "approved" && i.amlStatus !== "review") return "The business screening hasn't finished. Rerun the automatic business check first.";
  return null;
}

export function entityDecisionPatch(i: EntityDecisionInput, at: string) {
  if (i.action === "decline") return { kyb_status: "declined", review_notes: i.note?.trim() ?? null, reviewer_id: i.deciderId, updated_at: at };
  return {
    kyb_status: "approved", verified_at: at, reviewer_id: i.deciderId, review_notes: i.note?.trim() || null, updated_at: at,
    ...(i.amlStatus === "review" ? { entity_aml_status: "approved" } : {}),
  };
}
