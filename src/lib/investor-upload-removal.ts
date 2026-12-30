/**
 * Pure rules for removing a mistakenly uploaded investor document.
 * Removal is a human decision: it needs a written reason, and only Harmonious
 * or that fund's manager may do it. The copy's details are written to the audit
 * trail before the file is deleted, so the record still says what was removed.
 */

export type UploadRemovalActor = { isStaff: boolean; managesFund: boolean };

export function canRemoveInvestorUpload(actor: UploadRemovalActor): { ok: true } | { ok: false; reason: string } {
  if (!actor.isStaff && !actor.managesFund) return { ok: false, reason: "Only Harmonious or this fund's manager can remove an uploaded file." };
  return { ok: true };
}

/** A removal with no written reason is refused. The reason is kept with the audit entry. */
export function uploadRemovalProblem(reason: string | null | undefined): string | null {
  const trimmed = (reason ?? "").trim();
  if (!trimmed) return "A reason is required.";
  if (trimmed.length < 8) return "Enter a reason of at least 8 characters.";
  return null;
}
