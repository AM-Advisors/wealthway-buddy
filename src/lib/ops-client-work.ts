/** Display-only views over canonical client approval and request statuses. */
export type ClientWorkView = "actionable" | "waiting" | "open" | "all";

const APPROVAL_ACTIONABLE = new Set(["DRAFT", "INTERNAL_REVIEW", "CHANGES_REQUESTED"]);
const APPROVAL_WAITING = new Set(["AWAITING_APPROVAL"]);
const REQUEST_ACTIONABLE = new Set(["DRAFT", "SUBMITTED", "IN_REVIEW", "IN_PROGRESS", "CANCELLATION_REVIEW"]);
const REQUEST_WAITING = new Set(["WAITING_ON_CLIENT", "WAITING_ON_INVESTOR", "WAITING_ON_THIRD_PARTY", "READY_FOR_APPROVAL"]);
const REQUEST_CLOSED = new Set(["COMPLETED", "CANCELLED"]);

export function approvalInView(status: string, view: ClientWorkView): boolean {
  if (view === "all") return true;
  if (view === "actionable") return APPROVAL_ACTIONABLE.has(status);
  if (view === "waiting") return APPROVAL_WAITING.has(status);
  return APPROVAL_ACTIONABLE.has(status) || APPROVAL_WAITING.has(status);
}

export function requestInView(status: string, view: ClientWorkView): boolean {
  if (view === "all") return true;
  if (view === "actionable") return REQUEST_ACTIONABLE.has(status);
  if (view === "waiting") return REQUEST_WAITING.has(status);
  return !REQUEST_CLOSED.has(status);
}
