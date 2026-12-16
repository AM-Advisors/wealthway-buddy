import { investorClassLines, type InvestorClassLine } from "@/lib/investor-class-view";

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
