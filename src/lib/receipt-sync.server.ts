/**
 * One money-received path: every older application-level action (manual bank-feed
 * match, automatic match, wire approval, payment decision, closing, posted accounting
 * receipt) asks here before it shows funding as received. A linked investment is only
 * ever updated through its canonical receipt posting (applyBankActivity). Never moves money.
 */
import {
  NEEDS_MATCH_NOTE,
  applicationMayShowFunded,
  investmentIsFunded,
  receiptRoute,
  type LinkedInvestment,
  type ReceiptRoute,
} from "@/lib/receipt-gate";

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
}

export async function linkedInvestment(applicationId: string): Promise<LinkedInvestment> {
  const { data, error } = await (await admin()).from("investor_onboardings")
    .select("id, funding_status").eq("application_id", applicationId)
    .is("removed_at", null).is("merged_into_onboarding_id", null).limit(1).maybeSingle();
  if (error) throw new Error("Couldn't read the investment's funding record. Try again.");
  return data ? { onboardingId: String(data.id), fundingStatus: (data.funding_status ?? null) as string | null } : null;
}

export async function bankLineCounted(bankTransactionId: string): Promise<boolean> {
  const { data, error } = await (await admin()).from("investor_onboarding_events")
    .select("id").eq("event", "bank_transaction_matched").eq("subject_id", bankTransactionId).limit(1);
  if (error) throw new Error("Couldn't check whether this deposit is already counted. Try again.");
  return ((data ?? []) as unknown[]).length > 0;
}

export async function actorIsStaff(userId: string): Promise<boolean> {
  const engine = await import("@/lib/investor-onboarding.server");
  return (await engine.onboardingActor(userId)).isStaff;
}

export type ReceiptOutcome = {
  route: ReceiptRoute;
  onboardingId: string | null;
  investmentFunded: boolean;
  /** Whether the older application record may now show money received. */
  applicationMayBeFunded: boolean;
  note: string | null;
};

/** Reads the route without saving anything. */
export async function receiptContext(
  userId: string,
  input: { applicationId: string; bankTransactionId?: string | null },
): Promise<ReceiptOutcome> {
  const investment = await linkedInvestment(input.applicationId);
  const route = receiptRoute({
    investment,
    bankTransactionId: input.bankTransactionId ?? null,
    lineAlreadyCounted: investment && input.bankTransactionId ? await bankLineCounted(input.bankTransactionId) : false,
    actorIsStaff: investment ? await actorIsStaff(userId) : false,
  });
  const funded = investmentIsFunded(investment?.fundingStatus);
  return {
    route,
    onboardingId: investment?.onboardingId ?? null,
    investmentFunded: funded,
    applicationMayBeFunded: applicationMayShowFunded(route, investment?.fundingStatus),
    note: route === "needs_harmonious_match" ? NEEDS_MATCH_NOTE : null,
  };
}

/**
 * Counts the receipt through the investment when there is one. A refusal from the
 * canonical posting is thrown, so callers save nothing when the money was not counted.
 */
export async function countReceipt(
  userId: string,
  input: { applicationId: string; bankTransactionId?: string | null },
): Promise<ReceiptOutcome> {
  const ctx = await receiptContext(userId, input);
  if (ctx.route === "legacy_record" || ctx.route === "already_funded" || !ctx.onboardingId) return ctx;
  const engine = await import("@/lib/investor-onboarding.server");

  if (ctx.route === "count_bank_line") {
    let status: string | null = null;
    try {
      const out: any = await engine.applyBankActivity(userId, { bankTransactionId: String(input.bankTransactionId), onboardingId: ctx.onboardingId });
      status = (out?.fundingStatus ?? null) as string | null;
    } catch (e) {
      if (!/already been applied/i.test(e instanceof Error ? e.message : "")) throw e;
      status = (await linkedInvestment(input.applicationId))?.fundingStatus ?? null;
    }
    await engine.reconcileAfter([ctx.onboardingId], { actorUserId: userId, trigger: "receipt_sync" });
    const funded = investmentIsFunded(status);
    return {
      ...ctx,
      investmentFunded: funded,
      applicationMayBeFunded: applicationMayShowFunded(ctx.route, status),
      note: funded ? null : "The deposit is counted. The investment is not fully funded yet.",
    };
  }

  // No bank line to count, or the person is not Harmonious: never infer "funded".
  if (input.bankTransactionId) return ctx;
  try {
    await engine.raiseException(userId, {
      onboardingId: ctx.onboardingId,
      type: "funding_mismatch",
      detail: "A wire was confirmed on the application. Match the bank deposit to finish recording funding.",
    });
  } catch {
    // Raising the reminder needs Harmonious authority; the mismatch report still lists it.
  }
  return ctx;
}
