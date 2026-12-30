/**
 * Pure rules for removing a mistakenly uploaded investor document.
 * Removal is a human decision: it needs a written reason, and only Harmonious
 * staff may do it. Deletion and the audit entry commit together atomically,
 * so failed attempts never leave a removal log behind.
 */

export type UploadRemovalActor = { isStaff: boolean; managesFund?: boolean };

export function canRemoveInvestorUpload(actor: UploadRemovalActor): { ok: true } | { ok: false; reason: string } {
  if (!actor.isStaff) return { ok: false, reason: "Only Harmonious staff can remove an uploaded file." };
  return { ok: true };
}

/** A removal with no written reason is refused. The reason is kept with the audit entry. */
export function uploadRemovalProblem(reason: string | null | undefined): string | null {
  const trimmed = (reason ?? "").trim();
  if (!trimmed) return "A reason is required.";
  if (trimmed.length < 8) return "Enter a reason of at least 8 characters.";
  return null;
}
