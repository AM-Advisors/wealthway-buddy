/**
 * The one investor onboarding checklist. A pure, display-only regrouping of the
 * canonical readiness items (computeReadiness) into the four investor steps:
 *
 *   Answer → Provide → Sign → Fund
 *
 * It never decides completion itself: every item's state comes from the
 * readiness item it wraps, so every screen reading this agrees by construction.
 */
import type { ReadinessItem, ReadinessStatus } from "./investment-readiness";
import type { StepStatus, StepKey, StepState as LegacyStepState } from "./investor-step-status";

export const CHECKLIST_STEPS = ["answer", "provide", "sign", "fund"] as const;
export type ChecklistStep = (typeof CHECKLIST_STEPS)[number];
export const CHECKLIST_STEP_LABELS: Record<ChecklistStep, string> = { answer: "Answer", provide: "Provide", sign: "Sign", fund: "Fund" };

export type ItemState = "done" | "todo" | "waiting" | "blocked";
export type WaitingOn = "investor" | "manager" | "harmonious" | null;
export type ChecklistItem = { key: string; step: ChecklistStep; label: string; state: ItemState; status: ReadinessStatus; waitingOn: WaitingOn; reason: string | null };
export type ChecklistStepView = { step: ChecklistStep; label: string; state: "done" | "todo" | "waiting" | "blocked" | "empty"; open: ChecklistItem[]; total: number };

const STEP_OF: Record<string, ChecklistStep> = {
  account: "answer", investment_profile: "answer", investment_amount: "answer", beneficial_owners: "answer",
  identity_verification: "provide", entity_verification: "provide", aml: "provide", eligibility: "provide", accreditation: "provide",
  bad_actor: "sign", bsa_aml: "sign", tax_classification: "sign",
  subscription_questionnaire: "sign", certifications: "sign", tax_documentation: "sign",
  subscription_documents: "sign", signature: "sign",
  manager_approval: "fund", acceptance: "fund", approved_to_fund: "fund", funding: "fund", close_amount: "fund", closed: "fund",
};
const STAGE_FALLBACK: Record<string, ChecklistStep> = {
  investment_profile: "answer", identity: "provide", eligibility: "answer", tax: "answer", subscription: "sign", funding: "fund", close_readiness: "fund", closed: "fund",
};

export function stepFor(item: Pick<ReadinessItem, "key" | "stage">): ChecklistStep {
  return STEP_OF[item.key] ?? STAGE_FALLBACK[String(item.stage)] ?? "answer";
}

function waitingOn(item: Pick<ReadinessItem, "status" | "owner">): WaitingOn {
  switch (item.status) {
    case "not_started": return null;
    case "needs_investor": return "investor";
    case "needs_fund_manager": return "manager";
    case "needs_harmonious": case "under_review": return "harmonious";
    default: return item.owner === "fund_manager" ? "manager" : (item.owner ?? null);
  }
}

function stateOf(item: Pick<ReadinessItem, "status" | "owner">): ItemState {
  if (item.status === "complete" || item.status === "not_applicable") return "done";
  if (item.status === "blocked") return "blocked";
  return waitingOn(item) === "investor" ? "todo" : "waiting";
}

/** Required items only; optional or informational readiness rows never show as to-dos. */
export function onboardingChecklist(items: ReadinessItem[]): ChecklistItem[] {
  return items.filter((i) => i.required && i.status !== "not_applicable").map((i) => {
    const state = stateOf(i);
    return {
      key: i.key, step: stepFor(i), label: i.label, state, status: i.status, waitingOn: state === "done" ? null : waitingOn(i),
      reason: i.reason ?? i.action ?? null,
    };
  });
}

export function checklistSteps(list: ChecklistItem[]): ChecklistStepView[] {
  return CHECKLIST_STEPS.map((step) => {
    const all = list.filter((i) => i.step === step);
    const open = all.filter((i) => i.state !== "done");
    const state: ChecklistStepView["state"] = !all.length ? "empty"
      : !open.length ? "done"
      : open.some((i) => i.state === "blocked") ? "blocked"
      : open.some((i) => i.state === "todo") ? "todo" : "waiting";
    return { step, label: CHECKLIST_STEP_LABELS[step], state, open, total: all.length };
  });
}

/** The first open item, in step order; the single "Next" for every screen. */
export function nextItem(list: ChecklistItem[]): ChecklistItem | null {
  let later: ChecklistItem | null = null;
  for (const step of CHECKLIST_STEPS) {
    const open = list.filter((i) => i.step === step && i.state !== "done");
    const pick = open.find((i) => i.state === "blocked") ?? open.find((i) => i.state === "todo") ?? open.find((i) => i.waitingOn !== null);
    if (pick) return pick;
    later ??= open[0] ?? null;
  }
  return later;
}

/** Paperwork is never excused by money: funding done with earlier steps open is flagged. */
export function moneyBeforePaperwork(list: ChecklistItem[]) {
  const funded = list.some((i) => i.key === "funding" && i.state === "done");
  return funded && list.some((i) => i.step !== "fund" && i.state !== "done");
}

const WAIT_LABEL: Record<Exclude<WaitingOn, null>, string> = { investor: "Waiting on investor", manager: "With fund manager", harmonious: "With Harmonious" };
export function waitingLabel(w: WaitingOn) { return w ? WAIT_LABEL[w] : "Not started"; }

/** Project onto the step-status shape older back-office screens render, so they read the same checklist. */
export function toStepStatuses(list: ChecklistItem[]): StepStatus[] {
  const keys: Record<ChecklistStep, StepKey> = { answer: "about_you", provide: "verification", sign: "sign", fund: "fund" };
  return checklistSteps(list).map((s) => {
    const first = s.open[0];
    const state: LegacyStepState = s.state === "done" || s.state === "empty" ? "complete"
      : s.state === "blocked" ? "blocked"
      : s.state === "todo" ? "in_progress"
      : s.open.every((item) => item.status === "not_started") ? "not_started"
      : first?.waitingOn === "manager" ? "waiting_manager" : "waiting_harmonious";
    const detail = s.state === "done" || s.state === "empty" ? "Complete"
      : `${first?.label ?? ""}${s.open.length > 1 ? ` (+${s.open.length - 1} more)` : ""}`;
    return { key: keys[s.step], label: s.label, state, detail };
  });
}
