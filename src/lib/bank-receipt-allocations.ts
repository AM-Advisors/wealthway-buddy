/** Read-only projection of the investor receipts linked to one bank transaction. */
export type BankReceiptAllocation = { onboardingId: string; amountCents: number };

export function bankReceiptAllocations(events: Array<{ onboarding_id?: string | null; detail?: unknown }>): BankReceiptAllocation[] {
  const totals = new Map<string, number>();
  for (const event of events) {
    const onboardingId = typeof event.onboarding_id === "string" ? event.onboarding_id : null;
    const detail = (event.detail ?? {}) as { amountCents?: unknown };
    const amountCents = Math.max(0, Number(detail.amountCents ?? 0) || 0);
    if (!onboardingId || !amountCents) continue;
    totals.set(onboardingId, (totals.get(onboardingId) ?? 0) + amountCents);
  }
  return [...totals.entries()].map(([onboardingId, amountCents]) => ({ onboardingId, amountCents }));
}

export function singleReceiptInvestor(allocations: BankReceiptAllocation[]): string | null {
  const only = allocations[0];
  return allocations.length === 1 && only ? only.onboardingId : null;
}

/** Older receipt events did not store an allocation amount; retain their existing single-investor status. */
export function legacyReceiptInvestor(events: Array<{ onboarding_id?: string | null }>): string | null {
  const ids = events.map((event) => typeof event.onboarding_id === "string" ? event.onboarding_id : null).filter((id): id is string => Boolean(id));
  return ids.at(-1) ?? null;
}
