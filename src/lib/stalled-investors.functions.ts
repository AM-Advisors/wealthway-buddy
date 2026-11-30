import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/require-auth";

export const stalledInvestorsSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertStaff } = await import("@/lib/investor-onboarding.server");
    await assertStaff(context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { groupStalled, isStalled } = await import("@/lib/stalled-investors-model");
    const { data, error } = await supabaseAdmin.from("investor_onboardings")
      .select("*");
    if (error) throw new Error("Could not load investments.");
    const rows = (data ?? []) as any[];
    const now = new Date();
    const stalledByFund = new Map<string, number>();
    for (const r of rows) if (isStalled(r, now)) stalledByFund.set(r.offering_id, (stalledByFund.get(r.offering_id) ?? 0) + 1);
    const ids = [...stalledByFund.keys()];
    const { data: offs } = ids.length ? await supabaseAdmin.from("offerings").select("id, name").in("id", ids) : { data: [] };
    const names = new Map(((offs ?? []) as any[]).map((o) => [o.id, o.name as string]));
    const stalledRows = rows.filter((r) => isStalled(r, now))
      .sort((a, b) => String(a.last_activity_at).localeCompare(String(b.last_activity_at))).slice(0, 40);
    const { whatsLeftForStalled } = await import("@/lib/investor-onboarding.server");
    const people = (await whatsLeftForStalled(stalledRows)).map((p) => ({ ...p, fund: names.get(p.offeringId) ?? "Fund" }));
    const { nextItem } = await import("@/lib/onboarding-checklist");
    const nextOf = new Map<string, { step: string; waitingOn: string | null }>();
    const live = rows.filter((r) => !r.removed_at).map((r) => r.id as string);
    for (let i = 0; i < live.length; i += 300) {
      const { data: sums } = await supabaseAdmin.from("onboarding_readiness_summaries").select("onboarding_id, checklist").in("onboarding_id", live.slice(i, i + 300));
      for (const s of (sums ?? []) as any[]) {
        const n = Array.isArray(s.checklist) ? nextItem(s.checklist) : null;
        if (n) nextOf.set(s.onboarding_id, { step: n.step, waitingOn: n.waitingOn });
      }
    }
    return {
      people,
      stages: groupStalled(rows, now, nextOf),
      funds: ids.map((id) => ({ id, name: names.get(id) ?? "Fund", stalled: stalledByFund.get(id)! }))
        .sort((a, b) => b.stalled - a.stalled),
    };
  });
