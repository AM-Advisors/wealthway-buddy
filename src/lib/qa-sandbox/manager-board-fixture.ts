/** Fictional investors for the fund manager's progress board. Same rules as the real board; no email is sent and no request is filed. */
import { boardCounts, boardRow, buildBoard, defaultAttentionSettings, itemReminderDecision, type AttentionSettings, type BoardInput } from "../manager-board-model";
import { itemGuidance } from "../investor-item-guidance";
import type { ChecklistItem } from "../onboarding-checklist";
import { QA_FUND_ID } from "./fictional-data";

export const QA_MANAGER_BOARD_FNS = ["managerBoardFn", "sendItemReminderFn", "askHarmoniousAboutItemFn", "saveAttentionSettingsFn"] as const;

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const item = (key: string, label: string, waitingOn: ChecklistItem["waitingOn"], reason: string | null = null): ChecklistItem =>
  ({ key, step: "provide", label, state: waitingOn === "investor" ? "todo" : "waiting", status: waitingOn === "investor" ? "needs_investor" : waitingOn === "manager" ? "needs_fund_manager" : "needs_harmonious", waitingOn, reason });
const done = (key: string, label: string): ChecklistItem => ({ key, step: "answer", label, state: "done", status: "complete", waitingOn: null, reason: null });
const person = (i: number, name: string, over: Partial<BoardInput>): BoardInput => ({
  onboardingId: `0c000000-0000-4000-8000-0000000000${String(i).padStart(2, "0")}`, name, hasEmail: true, hasAccount: true, stage: "verification", lastActivityAt: ago(1),
  closeReady: false, terminal: null, testInvestor: false, removed: false, merged: false, closed: false, checklist: [done("account", "Account")], waitingSince: {}, lastReminderAt: {}, ...over,
});

export function createQaManagerBoard() {
  return {
    settings: defaultAttentionSettings("2026-01-01") as AttentionSettings,
    requests: [] as { onboardingId: string; itemKey: string; note: string }[],
    inputs: [
      person(1, "Avery Example", { lastActivityAt: ago(12), checklist: [done("account", "Account"), item("identity_verification", "Identity verification", "investor", "Complete identity verification"), item("tax_documentation", "Tax form", "investor")] }),
      person(2, "Blake Example LLC", { lastActivityAt: ago(3), checklist: [done("account", "Account"), item("entity_verification", "Entity verification", "harmonious", "Paperwork uploaded and waiting for a decision"), item("beneficial_owners", "Owners and signers", "investor", "We still need: authorized signer")], waitingSince: { entity_verification: ago(3) } }),
      person(3, "Casey Example", { stage: "harmonious_review", lastActivityAt: ago(2), checklist: [done("account", "Account"), done("signature", "Signature"), item("manager_approval", "Fund approval", "manager")], waitingSince: { manager_approval: ago(2) } }),
      person(4, "Devon Example", { stage: "awaiting_funds", lastActivityAt: ago(9), checklist: [done("signature", "Signature"), item("funding", "Funding", "harmonious", "Investor reports funds sent; not yet reconciled.")], waitingSince: { funding: ago(9) } }),
      person(5, "Emery Example", { hasAccount: false, stage: "profile_selected", lastActivityAt: ago(20), checklist: null }),
      person(6, "Finley Example", { hasAccount: false, hasEmail: false, stage: "profile_selected", lastActivityAt: ago(20), checklist: null }),
      person(7, "Gray Example", { stage: "awaiting_funds", closeReady: true, checklist: [done("funding", "Funding")] }),
      person(8, "Harper Example", { lastActivityAt: ago(2), checklist: [done("account", "Account"), item("tax_classification", "Tax classification", "investor")], lastReminderAt: { tax_classification: ago(2) } }),
      person(9, "Test Example", { testInvestor: true }),
    ] as BoardInput[],
  };
}

export function qaManagerBoardCall(name: string, data: any, state: { managerBoard?: ReturnType<typeof createQaManagerBoard> }) {
  if (data?.fundId !== QA_FUND_ID) throw new Error("Only the fictional fund is available.");
  const st = (state.managerBoard ??= createQaManagerBoard());
  if (name === "managerBoardFn") { const rows = buildBoard(st.inputs, Date.now()); return { rows, counts: boardCounts(rows), settings: st.settings, canChangeSettings: true }; }
  if (name === "saveAttentionSettingsFn") { const { fundId: _f, ...next } = data; st.settings = next as AttentionSettings; return st.settings; }
  const input = st.inputs.find((i) => i.onboardingId === data.onboardingId);
  if (!input) throw new Error("That investor is not in this fund.");
  if (name === "askHarmoniousAboutItemFn") {
    const existing = st.requests.some((r) => r.onboardingId === data.onboardingId && r.itemKey === data.itemKey);
    if (!existing) st.requests.push({ onboardingId: data.onboardingId, itemKey: data.itemKey, note: String(data.note ?? "") });
    return { id: "0c000000-0000-4000-8000-00000000req1", existing };
  }
  const row = boardRow(input, Date.now());
  const open = row?.open.find((o) => o.key === data.itemKey);
  if (!row || !open) return { outcome: "skipped", reason: "This item is already finished." };
  const d = itemReminderDecision({ waitingOn: open.waitingOn, hasEmail: input.hasEmail, lastReminderAt: open.lastReminderAt, investorAsk: itemGuidance(open.key).investorAsk }, Date.now());
  if (!d.send) return { outcome: "skipped", reason: d.reason };
  input.lastReminderAt = { ...input.lastReminderAt, [open.key]: new Date().toISOString() };
  return input.hasAccount ? { outcome: "sent" } : { outcome: "sent", invitation: true };
}
