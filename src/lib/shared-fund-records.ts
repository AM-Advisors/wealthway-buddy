/** Client-safe visibility rules for the exact-fund auditor reader. */
export function auditorFundFileVisible(
  file: { category?: string | null; title?: string | null; file_name?: string | null },
  canViewBanking: boolean,
): boolean {
  const text = [file.category, file.title, file.file_name].filter(Boolean).join(" ").toLowerCase();
  if (/ein|w-?9|ss-?4|tax.?id|identity|kyc|kyb/.test(text)) return false;
  if (/bank|wire|ach|routing|account/.test(text)) return canViewBanking;
  return true;
}

/** Auditor document access is fund-level, never a personalized investor version. */
export function auditorOfferingVersionVisible(version: {
  rollout_scope?: string | null;
  target_onboarding_id?: string | null;
}): boolean {
  return version.rollout_scope !== "single" && !version.target_onboarding_id;
}
