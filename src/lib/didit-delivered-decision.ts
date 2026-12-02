/** Only server-authenticated bodies may call this; a simple signature does not sign decision fields. */
export function deliveredDiditDecision(payload: Record<string, any> | null, sessionId: string): Record<string, any> | null {
  if (!payload || payload['session_id'] !== sessionId) return null;
  const decision = payload['decision'] ?? payload;
  if (!decision || typeof decision !== 'object' || Array.isArray(decision)) return null;
  if (decision['session_id'] && decision['session_id'] !== sessionId) return null;
  const status = decision['status'] ?? payload['status'];
  if (!status || (payload['status'] && String(status).toLowerCase() !== String(payload['status']).toLowerCase())) return null;
  const id = Array.isArray(decision['id_verifications']) ? decision['id_verifications'][0] : decision['id_verification'];
  // A status-only notice is not a complete identity decision. Business evidence has its own protected path.
  if (!id?.status && decision['session_kind'] !== 'business') return null;
  return { ...decision, session_id: sessionId, status };
}
/**
 * Pending-review projection for a linked person: an In Review provider session
 * moves only untouched statuses (null/not_started/pending) to "review". It never
 * approves, never downgrades an approved/declined decision, and writes no
 * identity facts — why: records show "In review" without crossing the
 * approval boundary.
 */
export function pendingReviewStatusUpdate(
  sessionStatus: unknown,
  person: { kyc_status?: string | null; aml_status?: string | null },
): { kyc_status?: "review"; aml_status?: "review" } {
  const status = String(sessionStatus ?? "").toLowerCase().replace(/_/g, " ");
  if (status !== "in review") return {};
  const untouched = (v: string | null | undefined) => !v || v === "not_started" || v === "pending";
  const out: { kyc_status?: "review"; aml_status?: "review" } = {};
  if (untouched(person.kyc_status)) out.kyc_status = "review";
  if (untouched(person.aml_status)) out.aml_status = "review";
  return out;
}
