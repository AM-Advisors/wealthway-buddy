/** Shared, client-safe scope and rules for exact-fund manager identity review. */
export type ManagerVerificationScope = { fundId: string; onboardingId: string };

export type ManagerInvestorSubject = {
  id: string;
  offering_id: string;
  person_id: string | null;
  investor_user_id: string | null;
  application_id: string | null;
  removed_at?: string | null;
};

export type AccountCheckSubject = { id: string; user_id: string | null; person_id?: string | null };

/** A check is visible only when it belongs to this investor's person or login, never merely to the fund. */
export function checkBelongsToInvestor(subject: Pick<ManagerInvestorSubject, "person_id" | "investor_user_id">, check: Pick<AccountCheckSubject, "user_id" | "person_id">): boolean {
  const samePerson = Boolean(subject.person_id && check.person_id && subject.person_id === check.person_id);
  const sameUser = Boolean(subject.investor_user_id && check.user_id && subject.investor_user_id === check.user_id);
  return samePerson || sameUser;
}

/** Manager decisions are explanatory audit records, not one-click status changes. */
export function managerDecisionNoteError(note: string | null | undefined): string | null {
  return (note?.trim().length ?? 0) >= 5 ? null : "Add a short reason (at least 5 characters) before deciding.";
}
