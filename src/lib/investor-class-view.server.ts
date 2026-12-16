import { investorClassHoldings, investorClassLines, mergeClassHoldings, type InvestorClassHolding, type InvestorClassLine } from "@/lib/investor-class-view";

/** Owner-scoped: only the investor's own account reads their class amounts. */
export async function investorClasses(db: any, userId: string, onboardingId: string): Promise<InvestorClassLine[]> {
  const { data: row, error } = await db.from("investor_onboardings")
    .select("id, investor_user_id, offering_id, offering_class_key, requested_amount_cents, commitment_amount_cents, accepted_amount_cents, removed_at")
    .eq("id", onboardingId).maybeSingle();
  if (error) throw new Error("Your class details could not be loaded. Please try again.");
  if (!row || row.investor_user_id !== userId || row.removed_at) throw new Error("This investment is not available to this account.");
  const { data: offering } = await db.from("offerings").select("id, has_multiple_classes").eq("id", row.offering_id).maybeSingle();
  if (!offering?.has_multiple_classes) return [];
  const { data: setup } = await db.from("fund_setups").select("id").eq("offering_id", row.offering_id).maybeSingle();
  const { data: approved } = setup
    ? await db.from("fund_economics_versions").select("classes").eq("setup_id", setup.id).eq("status", "approved").maybeSingle()
    : { data: null };
  const { liveClassSplit } = await import("@/lib/class-split.server");
  const { investmentAmountCents } = await import("@/lib/investment-amounts");
  return investorClassLines({
    multipleClasses: true,
    approvedClasses: ((approved?.classes ?? []) as any[]).map((c) => ({ key: String(c.key), name: String(c.name) })),
    classKey: (row.offering_class_key ?? null) as string | null,
    parts: await liveClassSplit(onboardingId),
    investmentCents: investmentAmountCents(row),
  });
}

/**
 * Owner-scoped: the investor's own holdings by class for Portfolio, per fund. Approved terms only;
 * an active side letter hides class fee and carry because it sets this investor's own.
 */
export async function investorClassHoldingsByFund(db: any, userId: string): Promise<Map<string, InvestorClassHolding[]>> {
  const out = new Map<string, InvestorClassHolding[]>();
  const { data: rows, error } = await db.from("investor_onboardings")
    .select("id, offering_id, offering_class_key, requested_amount_cents, commitment_amount_cents, accepted_amount_cents, funded_amount_cents, funding_status")
    .eq("investor_user_id", userId).is("removed_at", null).is("merged_into_onboarding_id", null).not("stage", "in", "(declined,cancelled)");
  if (error) throw new Error("Your class details could not be loaded. Please try again.");
  const mine = (rows ?? []) as any[];
  if (!mine.length) return out;
  const fundIds = [...new Set(mine.map((r) => String(r.offering_id)))];
  const [{ data: offerings }, { data: setups }, { data: letters }] = await Promise.all([
    db.from("offerings").select("id, has_multiple_classes").in("id", fundIds),
    db.from("fund_setups").select("id, offering_id").in("offering_id", fundIds),
    db.from("side_letters").select("onboarding_id, status, effective_date, expiry_date").in("onboarding_id", mine.map((r) => r.id)).eq("status", "active"),
  ]);
  const multi = new Set(((offerings ?? []) as any[]).filter((o) => o.has_multiple_classes).map((o) => String(o.id)));
  const setupIds = ((setups ?? []) as any[]).filter((s) => multi.has(String(s.offering_id)));
  if (!setupIds.length) return out;
  const { data: versions } = await db.from("fund_economics_versions").select("setup_id, classes, terms").in("setup_id", setupIds.map((s) => s.id)).eq("status", "approved");
  const { readTerms } = await import("@/lib/fund-cap-table");
  const { expiryStatus } = await import("@/lib/side-letter-model");
  const { liveClassSplit } = await import("@/lib/class-split.server");
  const { investmentAmountCents, reconciledFundedCents } = await import("@/lib/investment-amounts");
  const termsByFund = new Map<string, { key: string; name: string; fee: number | null; carry: number | null; pref: number | null }[]>();
  for (const s of setupIds) {
    const v = ((versions ?? []) as any[]).find((x) => x.setup_id === s.id);
    if (!v) continue;
    const base = readTerms(v.terms);
    termsByFund.set(String(s.offering_id), ((Array.isArray(v.classes) ? v.classes : []) as any[]).filter((c) => c?.key && c?.name).map((c) => {
      const t = readTerms(c?.terms ?? c);
      return { key: String(c.key), name: String(c.name), fee: t.managementFeePercent ?? base.managementFeePercent, carry: t.carryPercent ?? base.carryPercent, pref: t.preferredReturnPercent ?? base.preferredReturnPercent };
    }));
  }
  const withLetter = new Set(((letters ?? []) as any[])
    .filter((l) => ["active", "expiring"].includes(expiryStatus({ effectiveDate: l.effective_date, expiryDate: l.expiry_date })))
    .map((l) => String(l.onboarding_id)));
  for (const r of mine) {
    const approvedClasses = termsByFund.get(String(r.offering_id));
    if (!approvedClasses) continue;
    const lines = investorClassHoldings({
      multipleClasses: true, approvedClasses, classKey: (r.offering_class_key ?? null) as string | null,
      parts: await liveClassSplit(r.id), investmentCents: investmentAmountCents(r), fundedCents: reconciledFundedCents(r), sideLetter: withLetter.has(String(r.id)),
    });
    if (lines.length) out.set(String(r.offering_id), mergeClassHoldings([...(out.get(String(r.offering_id)) ?? []), ...lines]));
  }
  return out;
}
