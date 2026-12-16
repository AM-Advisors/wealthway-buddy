import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ClassPart } from "@/lib/class-split";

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
