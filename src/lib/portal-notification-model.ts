export type PortalIdentityStatus = { open?: boolean; limited?: boolean } | null | undefined;

/** Protected background reads wait until the same account gate allows them. */
export function portalNotificationReadsEnabled(status: PortalIdentityStatus | unknown): boolean {
  if (!status || typeof status !== "object") return false;
  const value = status as PortalIdentityStatus;
  return value?.open === true || value?.limited === true;
}

/** Server errors and malformed responses never become render-time list operations. */
export function notificationList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function coveredInvestmentIds(investments: unknown): Set<unknown> {
  return new Set(notificationList<{ id?: unknown }>(investments).map((investment) => investment.id));
}

export function outstandingAttentionItems(attention: unknown, covered: Set<unknown>): any[] {
  if (!attention || typeof attention !== "object") return [];
  const groups = (attention as { groups?: unknown }).groups;
  if (!groups || typeof groups !== "object") return [];
  return notificationList<any>((groups as { needs_you?: unknown }).needs_you).filter(
    (item) => !(item?.sourceTable === "investor_onboardings" && covered.has(item?.sourceId)),
  );
}

export function outstandingInvestmentTasks(investments: unknown): any[] {
  return notificationList<any>(investments).flatMap((investment) =>
    notificationList<any>(investment?.outstandingTasks).map((task) => ({
      ...task,
      id: `${String(investment?.id ?? "investment")}:${String(task?.key ?? "task")}`,
      fundName: investment?.fundName,
      href: `/investment/${String(investment?.id ?? "")}`,
    })),
  );
}
