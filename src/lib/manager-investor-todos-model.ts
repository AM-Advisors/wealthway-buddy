import { SIGNING_PHASE_LABEL } from "@/lib/investment-lifecycle";
/**
 * Pure projection for the fund manager's cross-investor to-do list. No database,
 * no authorization: the reader in manager-investor-todos.server.ts supplies
 * recorded states, and every item links to a canonical review surface without
 * granting authority by itself.
 */
import { identityScreeningSummary } from "@/lib/verification-status";
import { MANAGER_REVIEW_KINDS } from "@/lib/investor-upload-review.server";

const RECOVERED_LEGACY_DOCUMENT_NOTE = "recovered from the previous onboarding system";

/**
 * Harmonious recovered these files during migration for Operations review.
 * They remain visible in the Operations queue, but are not manager to-dos.
 */
export function isRecoveredLegacyDocument(note: string | null | undefined) {
  return note?.trim().toLowerCase().startsWith(RECOVERED_LEGACY_DOCUMENT_NOTE) ?? false;
}

export const KIND_LABELS: Record<string, string> = {
  entity_formation: "entity formation document",
  operating_agreement: "operating agreement",
  trust_agreement: "trust agreement",
  ownership_list: "ownership list",
  tax_form: "tax form copy",
  other: "document",
  accreditation_proof: "accreditation proof",
};

export type ManagerTodoKind = "signing_window" | "accreditation" | "document_copy" | "signature" | "countersign" | "admission" | "verification" | "questionnaire";
export type ManagerInvestorTodo = {
  onboardingId: string;
  investorName: string;
  kind: ManagerTodoKind;
  label: string;
  detail: string | null;
};
export type ManagerInvestorTodoInput = {
  onboardingId: string;
  investorName: string;
  applicationId: string | null;
  started: boolean;
  kyc: string | null;
  aml: string | null;
  questionnaireSubmitted: boolean;
  /** Recorded investment stage; harmonious_review means the investor signed and awaits the manager's approval. */
  stage?: string | null;
};

const KIND_ORDER: ManagerTodoKind[] = ["countersign", "signature", "admission", "signing_window", "accreditation", "document_copy", "verification", "questionnaire"];

/** Pure: turns recorded states into one list of manager to-dos. */
export function buildInvestorTodos(args: {
  investors: ManagerInvestorTodoInput[];
  newDocs: { onboardingId: string | null; docKind: string; note?: string | null }[];
  accreditationPendingApplicationIds: Set<string>;
  signaturePending: { onboardingId: string; countersign: boolean }[];
  /** Subscription documents whose signing window the investor opened but that never loaded. */
  signingNeverLoaded?: { onboardingId: string; title: string }[];
}): ManagerInvestorTodo[] {
  const docsByOnboarding = new Map<string, string[]>();
  for (const d of args.newDocs) {
    if (!d.onboardingId || isRecoveredLegacyDocument(d.note)) continue;
    const list = docsByOnboarding.get(d.onboardingId) ?? [];
    if (!list.includes(d.docKind)) list.push(d.docKind);
    docsByOnboarding.set(d.onboardingId, list);
  }
  const countersign = new Set(args.signaturePending.filter((s) => s.countersign).map((s) => s.onboardingId));
  const approve = new Set(args.signaturePending.filter((s) => !s.countersign).map((s) => s.onboardingId));
  const items: ManagerInvestorTodo[] = [];
  for (const inv of args.investors) {
    const push = (kind: ManagerTodoKind, label: string, detail: string | null = null) =>
      items.push({ onboardingId: inv.onboardingId, investorName: inv.investorName, kind, label, detail });
    for (const s of args.signingNeverLoaded ?? []) {
      if (s.onboardingId !== inv.onboardingId) continue;
      push("signing_window", `${s.title}: signing window didn't load`, "Ask them to press Open in a new tab, or use Chrome");
    }
    for (const kind of docsByOnboarding.get(inv.onboardingId) ?? []) {
      if (kind === "accreditation_proof") push("accreditation", "Review accreditation proof");
      else if ((MANAGER_REVIEW_KINDS as readonly string[]).includes(kind)) push("document_copy", `Review uploaded ${KIND_LABELS[kind] ?? "document"}`);
    }
    if (inv.applicationId && args.accreditationPendingApplicationIds.has(inv.applicationId)) push("accreditation", "Review accreditation");
    if (countersign.has(inv.onboardingId)) push("countersign", SIGNING_PHASE_LABEL.awaiting_countersign);
    else if (approve.has(inv.onboardingId)) push("signature", SIGNING_PHASE_LABEL.awaiting_approval);
    else if (inv.stage === "harmonious_review") push("admission", "Approve the signed investor", "They signed; approval releases wire instructions");
    if (inv.started) {
      const v = identityScreeningSummary(inv.kyc, inv.aml);
      if (!v.ok) push("verification", v.label);
      if (!inv.questionnaireSubmitted) push("questionnaire", "Investor questionnaire not submitted yet");
    }
  }
  return items.sort(
    (a, b) =>
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      a.investorName.localeCompare(b.investorName),
  );
}
