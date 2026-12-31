import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { onboardingChecklist, type ChecklistItem } from "@/lib/onboarding-checklist";
import { outstandingOnboardingItems } from "@/lib/distribution-onboarding-items";

const db = () => supabaseAdmin as any;

type Summary = { onboarding_id?: string; computed_at?: string | null; checklist?: unknown };

function currentChecklist(row: any, summary: Summary | undefined): ChecklistItem[] | null {
  if (!Array.isArray(summary?.checklist)) return null;
  const updated = Date.parse(String(row.updated_at ?? ""));
  const computed = Date.parse(String(summary?.computed_at ?? ""));
  if (Number.isFinite(updated) && (!Number.isFinite(computed) || computed < updated)) return null;
  return summary.checklist as ChecklistItem[];
}

/**
 * Outstanding onboarding labels for one distribution's investments. Saved canonical
 * checklists keep the read light; missing or out-of-date ones are recomputed in one
 * batch. Read-only: no readiness records, approvals or payments are changed.
 */
export async function distributionOnboardingItems(rows: any[]): Promise<Map<string, string[]>> {
  const unique = [...new Map(rows.filter((r) => r?.id).map((r) => [String(r.id), r])).values()];
  const out = new Map<string, string[]>();
  if (!unique.length) return out;

  const summaries = new Map<string, Summary>();
  for (let i = 0; i < unique.length; i += 200) {
    const ids = unique.slice(i, i + 200).map((r) => String(r.id));
    const { data } = await db().from("onboarding_readiness_summaries")
      .select("onboarding_id, computed_at, checklist").in("onboarding_id", ids);
    for (const summary of (data ?? []) as Summary[]) summaries.set(String(summary.onboarding_id), summary);
  }

  const checklists = new Map<string, ChecklistItem[]>();
  const refresh: any[] = [];
  for (const row of unique) {
    const saved = currentChecklist(row, summaries.get(String(row.id)));
    if (saved) checklists.set(String(row.id), saved);
    else refresh.push(row);
  }

  if (refresh.length) {
    try {
      const { readinessForMany } = await import("@/lib/investor-onboarding.server");
      const computed = await readinessForMany(refresh);
      for (let i = 0; i < computed.length; i++) {
        const row = refresh[i];
        const result = computed[i];
        if (row && result) checklists.set(String(row.id), onboardingChecklist(result.result.items));
      }
    } catch {
      // A previously saved checklist remains useful if a live refresh is unavailable.
    }
  }

  for (const row of unique) {
    const id = String(row.id);
    const checklist = checklists.get(id)
      ?? (Array.isArray(summaries.get(id)?.checklist) ? summaries.get(id)!.checklist as ChecklistItem[] : null);
    out.set(id, outstandingOnboardingItems(checklist));
  }
  return out;
}
