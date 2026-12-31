import type { ChecklistItem } from "@/lib/onboarding-checklist";

/** Automatic admission is an outcome, not another item for the investor or fund team to complete. */
const AUTOMATIC_OUTCOMES = new Set(["acceptance"]);

/** Plain labels only: no screening evidence, private reasons or internal review notes. */
export function outstandingOnboardingItems(checklist: readonly ChecklistItem[] | null | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of checklist ?? []) {
    if (entry.state === "done" || AUTOMATIC_OUTCOMES.has(entry.key)) continue;
    const label = entry.label.trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out;
}
