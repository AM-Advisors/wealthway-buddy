import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { feeClassParts, type ClassPart } from "@/lib/class-split";
import type { FeeClassPart } from "@/lib/economic-terms";
import { investmentAmountCents } from "@/lib/investment-amounts";

/** Live class divisions for a fund's investments, keyed by investment. Callers authorize the fund first. */
export async function liveClassSplits(offeringId: string): Promise<Map<string, ClassPart[]>> {
  const out = new Map<string, ClassPart[]>();
  const { data, error } = await supabaseAdmin
    .from("investment_class_allocations")
    .select("onboarding_id, class_key, amount_cents")
    .eq("offering_id", offeringId)
    .is("ended_at", null)
    .order("created_at");
  // A full page means rows may be missing; refuse rather than show a partial division.
  if (error || (data ?? []).length >= 1000)
    throw new Error("Investor class amounts could not be loaded. Please try again.");
  for (const r of data ?? []) {
    const list = out.get(r.onboarding_id) ?? [];
    list.push({ classKey: String(r.class_key), amountCents: Number(r.amount_cents) });
    out.set(r.onboarding_id, list);
  }
  return out;
}

export async function liveClassSplit(onboardingId: string): Promise<ClassPart[]> {
  const { data, error } = await supabaseAdmin
    .from("investment_class_allocations")
    .select("class_key, amount_cents")
    .eq("onboarding_id", onboardingId)
    .is("ended_at", null)
    .order("created_at");
  if (error) throw new Error("Investor class amounts could not be loaded. Please try again.");
  return (data ?? []).map((r) => ({
    classKey: String(r.class_key),
    amountCents: Number(r.amount_cents),
  }));
}

type FeePositionRow = { id: string; application_id?: string | null; person_id?: string | null; investment_profile_id?: string | null };

/**
 * Class parts for the fee engine, keyed by capital-account position. Callers authorize the fund first.
 * A divided investment is matched to its position by its own application, or by the same person
 * and investing party; an unclear match or a division that no longer adds up stops the run.
 */
export async function feeClassPartsByPosition(offeringId: string, positions: FeePositionRow[]): Promise<Map<string, FeeClassPart[]>> {
  const out = new Map<string, FeeClassPart[]>();
  const splits = await liveClassSplits(offeringId);
  const ids = [...splits.entries()].filter(([, parts]) => parts.length >= 2).map(([id]) => id);
  if (!ids.length) return out;
  const [{ data: rows, error }, { data: classRows, error: classError }] = await Promise.all([
    supabaseAdmin
      .from("investor_onboardings")
      .select("id, application_id, person_id, investment_profile_id, accepted_amount_cents, commitment_amount_cents, requested_amount_cents, removed_at, merged_into_onboarding_id")
      .in("id", ids),
    supabaseAdmin.from("investor_classes").select("id, code").eq("offering_id", offeringId),
  ]);
  if (error || classError) throw new Error("Investor class amounts could not be loaded. Please try again.");
  const idsByClassKey = new Map<string, string[]>();
  for (const c of classRows ?? []) idsByClassKey.set(String(c.code), [...(idsByClassKey.get(String(c.code)) ?? []), String(c.id)]);
  for (const o of rows ?? []) {
    if (o.removed_at || o.merged_into_onboarding_id) continue;
    const byApplication = o.application_id ? positions.filter((p) => p.application_id === o.application_id) : [];
    const matches = byApplication.length
      ? byApplication
      : positions.filter((p) => !p.application_id && !!o.person_id && p.person_id === o.person_id && (p.investment_profile_id ?? null) === (o.investment_profile_id ?? null));
    if (!matches.length) continue;
    if (matches.length > 1) throw new Error("An investor divided between classes matches more than one capital account. Review the investor's records before running fees.");
    const checked = feeClassParts(splits.get(o.id) ?? [], investmentAmountCents(o), idsByClassKey);
    if (!checked.ok) throw new Error(checked.error);
    out.set(String(matches[0]!.id), checked.parts);
  }
  return out;
}
