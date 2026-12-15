/** Explicit routine-only allowlist. Existing approve permissions must be checked first. */
export const ROUTINE_APPROVAL_ACTIONS = ["fund_economics", "fund_document_review", "fund_questionnaire_section", "side_letter", "marketing_post", "marketing_email", "marketing_collateral", "internal_service_change", "internal_entity_action"] as const;
export function routineApprovalAllowed(action: string, authorizedApprover: boolean): boolean {
  return authorizedApprover && ROUTINE_APPROVAL_ACTIONS.some((candidate) => candidate === action);
}
/** Unknown and financially consequential Approval Center categories stay protected. */
export function routineApprovalType(type: string, amount?: unknown): boolean {
  return amount == null && (type === "SERVICE_CHANGE" || type === "ENTITY_ACTION");
}

/**
 * Routine fund setup corrections need one authorized save, not a second staff
 * handoff. Investor, client, EIN and other identity or money-adjacent records
 * deliberately stay outside this list.
 */
export const ROUTINE_LOCKED_EDIT_ACTIONS = ["fund_fields", "legal_name", "economics", "administration"] as const;
export function routineLockedEditAllowed(action: string): boolean {
  return ROUTINE_LOCKED_EDIT_ACTIONS.some((candidate) => candidate === action);
}

/**
 * Harmonious staff save the Investment details box (amounts, date, units, source, notes)
 * without a second approval, because amounts change with capital calls. A payload that also
 * touches the person, profile or tax ID keeps the lock.
 */
export function staffInvestmentOnlyEdit(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const p = payload as Record<string, unknown>;
  if (!p["investment"] || typeof p["investment"] !== "object") return false;
  return Object.keys(p).every((k) => ["onboardingId", "investment", "reason"].includes(k) || p[k] === undefined);
}
