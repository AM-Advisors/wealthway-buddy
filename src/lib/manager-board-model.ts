/**
 * The fund manager's investor progress board: where every investor is, who each open item is
 * waiting on, how long it has been quiet and the single next action. Pure and display-only.
 * It reads the saved progress summary, never recomputes readiness and grants no authority.
 */
import { MANAGER_CAN_COMPLETE } from "@/lib/investment-readiness";
import { itemGuidance, itemTitle } from "@/lib/investor-item-guidance";
import { nextItem, type ChecklistItem } from "@/lib/onboarding-checklist";
import { STAGE_LABEL, STALL_DAYS } from "@/lib/stalled-investors-model";

export const REMINDER_QUIET_DAYS = 7;
export const HARMONIOUS_STUCK_BUSINESS_DAYS = 5;
export const AUTO_REMINDER_MAX = 4;
const DAY = 86_400_000;
const FINISHED: ReadonlySet<string> = new Set(["funded", "closed", "complete", "cancelled", "declined", "withdrawn"]);

export type BoardWaiting = "investor" | "you" | "harmonious";
export type BoardFilter = "all" | "needs_you" | "waiting_investor" | "stalled" | "waiting_harmonious" | "ready" | "no_account" | "no_email";
export const BOARD_FILTERS: { key: BoardFilter; label: string }[] = [
  { key: "needs_you", label: "Needs you" },
  { key: "waiting_investor", label: "Waiting on investor" },
  { key: "stalled", label: "Stalled" },
  { key: "waiting_harmonious", label: "Waiting on Harmonious" },
  { key: "ready", label: "Ready to close" },
  { key: "no_account", label: "No account yet" },
  { key: "no_email", label: "No email on file" },
];
export const WAITING_LABEL: Record<BoardWaiting, string> = { investor: "Investor", you: "You", harmonious: "Harmonious" };

export type BoardInput = {
  onboardingId: string; name: string; hasEmail: boolean; hasAccount: boolean; stage: string | null; lastActivityAt: string | null;
  closeReady: boolean; terminal: string | null; testInvestor: boolean; removed: boolean; merged: boolean; closed: boolean;
  checklist: ChecklistItem[] | null;
  /** When each open item started waiting, by item key. */
  waitingSince: Record<string, string>;
  /** Latest reminder actually sent for each item, by item key. */
  lastReminderAt: Record<string, string>;
};
export type BoardOpenItem = {
  key: string; title: string; waitingOn: BoardWaiting; reason: string | null; since: string | null; daysWaiting: number | null;
  /** Business days this item has waited on Harmonious past the expected time. */
  stuckWithHarmonious: boolean; lastReminderAt: string | null; canRemind: boolean; remindNote: string | null;
};
export type BoardRow = {
  onboardingId: string; name: string; hasEmail: boolean; hasAccount: boolean; step: string; waitingOn: BoardWaiting | null; nextAction: string;
  nextKey: string | null; daysQuiet: number | null; stalled: boolean; closeReady: boolean; open: BoardOpenItem[]; filters: BoardFilter[];
};

/** Whole business days (Monday to Friday) between two moments. */
export function businessDaysBetween(fromIso: string, nowMs: number): number {
  const from = new Date(fromIso).getTime();
  if (!Number.isFinite(from) || from >= nowMs) return 0;
  let days = 0;
  for (let t = from + DAY; t <= nowMs; t += DAY) { const d = new Date(t).getUTCDay(); if (d !== 0 && d !== 6) days += 1; }
  return days;
}

/** Who an open item is waiting on from the fund manager's side. Items the manager may decide count as theirs. */
export function boardWaiting(item: Pick<ChecklistItem, "key" | "waitingOn">): BoardWaiting {
  if (item.waitingOn === "manager") return "you";
  if (item.waitingOn === "harmonious") return MANAGER_CAN_COMPLETE.has(item.key) ? "you" : "harmonious";
  return "investor";
}

export type ReminderDecision = { send: true } | { send: false; reason: string };
/** One reminder per item per quiet period, only for items the investor can act on, only to a recorded email. */
export function itemReminderDecision(a: { waitingOn: BoardWaiting; hasEmail: boolean; lastReminderAt: string | null; investorAsk: string }, nowMs: number, quietDays: number = REMINDER_QUIET_DAYS): ReminderDecision {
  if (a.waitingOn !== "investor") return { send: false, reason: "This item is not waiting on the investor." };
  if (!a.investorAsk) return { send: false, reason: "The investor has nothing to do for this item." };
  if (!a.hasEmail) return { send: false, reason: "No email on file. Add the investor's email first." };
  const last = a.lastReminderAt ? new Date(a.lastReminderAt).getTime() : NaN;
  if (Number.isFinite(last) && nowMs - last < quietDays * DAY) return { send: false, reason: `Reminded in the last ${quietDays} days.` };
  return { send: true };
}

export function boardRow(i: BoardInput, nowMs: number): BoardRow | null {
  if (i.removed || i.merged || i.testInvestor || i.closed || i.terminal || FINISHED.has(String(i.stage ?? ""))) return null;
  // Nothing saved yet and no sign-in: the one open step is creating the account from the invitation.
  const notStarted: ChecklistItem[] = !i.checklist && !i.hasAccount ? [{ key: "account", step: "answer", label: "Account", state: "todo", status: "needs_investor", waitingOn: "investor", reason: null }] : [];
  const list = [...notStarted, ...(i.checklist ?? []).filter((c) => c.state !== "done")];
  const open: BoardOpenItem[] = list.map((c) => {
    const waitingOn = boardWaiting(c);
    const since = i.waitingSince[c.key] ?? null;
    const lastReminderAt = i.lastReminderAt[c.key] ?? null;
    const d = itemReminderDecision({ waitingOn, hasEmail: i.hasEmail, lastReminderAt, investorAsk: itemGuidance(c.key).investorAsk }, nowMs);
    return {
      key: c.key, title: itemTitle(c.key, c.label), waitingOn, reason: c.reason ?? null, since,
      daysWaiting: since ? Math.max(0, Math.floor((nowMs - new Date(since).getTime()) / DAY)) : null,
      stuckWithHarmonious: waitingOn === "harmonious" && !!since && businessDaysBetween(since, nowMs) > HARMONIOUS_STUCK_BUSINESS_DAYS,
      lastReminderAt, canRemind: d.send, remindNote: d.send ? null : d.reason,
    };
  });
  const next = i.checklist ? nextItem(i.checklist) : null;
  // The manager's own item comes first: it is the one thing on this row they can finish now.
  const nextOpen = open.find((o) => o.waitingOn === "you") ?? (next ? open.find((o) => o.key === next.key) ?? null : null) ?? (notStarted.length ? open[0] ?? null : null);
  const quietMs = i.lastActivityAt ? nowMs - new Date(i.lastActivityAt).getTime() : NaN;
  const daysQuiet = Number.isFinite(quietMs) ? Math.max(0, Math.floor(quietMs / DAY)) : null;
  const stalled = !i.closeReady && daysQuiet !== null && daysQuiet >= STALL_DAYS;
  const noSummary = !i.checklist;
  const waitingOn: BoardWaiting | null = i.closeReady ? null : nextOpen?.waitingOn ?? (noSummary || !i.hasAccount ? "investor" : null);
  const step = i.closeReady ? "Ready to close" : nextOpen ? nextOpen.title : !i.hasAccount ? "Has not started" : STAGE_LABEL[String(i.stage ?? "")] ?? "In progress";
  const nextAction = i.closeReady ? "Nothing left. Include in the next close."
    : !i.hasEmail && !i.hasAccount ? "Add an email so the investor can be invited"
    : !i.hasAccount && waitingOn === "investor" ? "Send or renew the invitation"
    : nextOpen?.waitingOn === "you" ? itemGuidance(nextOpen.key).action
    : nextOpen?.waitingOn === "harmonious" ? `Harmonious is working on: ${nextOpen.title}`
    : nextOpen ? `Remind the investor: ${nextOpen.title}` : "Open the investor";
  const filters: BoardFilter[] = [];
  if (!i.closeReady && open.some((o) => o.waitingOn === "you")) filters.push("needs_you");
  if (!i.closeReady && (open.some((o) => o.waitingOn === "investor") || (noSummary && waitingOn === "investor"))) filters.push("waiting_investor");
  if (stalled) filters.push("stalled");
  if (!i.closeReady && open.some((o) => o.waitingOn === "harmonious")) filters.push("waiting_harmonious");
  if (i.closeReady) filters.push("ready");
  if (!i.hasAccount) filters.push("no_account");
  if (!i.hasEmail) filters.push("no_email");
  return { onboardingId: i.onboardingId, name: i.name, hasEmail: i.hasEmail, hasAccount: i.hasAccount, step, waitingOn, nextAction, nextKey: nextOpen?.key ?? null, daysQuiet, stalled, closeReady: i.closeReady, open, filters };
}

const ORDER: Record<string, number> = { you: 0, investor: 1, harmonious: 2 };
/** Needs you first, then the longest quiet. */
export function buildBoard(inputs: BoardInput[], nowMs: number): BoardRow[] {
  return inputs.map((i) => boardRow(i, nowMs)).filter((r): r is BoardRow => r !== null).sort((a, b) =>
    Number(b.filters.includes("needs_you")) - Number(a.filters.includes("needs_you"))
    || Number(a.closeReady) - Number(b.closeReady)
    || (ORDER[a.waitingOn ?? "harmonious"] ?? 3) - (ORDER[b.waitingOn ?? "harmonious"] ?? 3)
    || (b.daysQuiet ?? -1) - (a.daysQuiet ?? -1) || a.name.localeCompare(b.name));
}
export function boardCounts(rows: BoardRow[]): Record<BoardFilter, number> {
  const out: Record<BoardFilter, number> = { all: rows.length, needs_you: 0, waiting_investor: 0, stalled: 0, waiting_harmonious: 0, ready: 0, no_account: 0, no_email: 0 };
  for (const r of rows) for (const f of r.filters) out[f] += 1;
  return out;
}
export function filterBoard(rows: BoardRow[], filter: BoardFilter, term = ""): BoardRow[] {
  const t = term.trim().toLowerCase();
  return rows.filter((r) => (filter === "all" || r.filters.includes(filter)) && (!t || r.name.toLowerCase().includes(t)));
}

/* ---------------- Alerts, summaries and automatic reminders ---------------- */

export const SUMMARY_FREQUENCIES = ["off", "daily", "weekly"] as const;
export type SummaryFrequency = (typeof SUMMARY_FREQUENCIES)[number];
export const INVESTOR_REMINDER_CHOICES = ["off", "3", "7", "14"] as const;
export type InvestorReminderChoice = (typeof INVESTOR_REMINDER_CHOICES)[number];
export type AttentionSettings = { needsYou: boolean; stalled: boolean; summary: SummaryFrequency; investorReminders: InvestorReminderChoice };
/** Funds created from this day start with alerts on; earlier funds keep what they had until the manager chooses. */
export const ATTENTION_ON_BY_DEFAULT_FROM = "2026-12-30";

export function defaultAttentionSettings(fundCreatedAt: string | null | undefined): AttentionSettings {
  const isNew = !!fundCreatedAt && String(fundCreatedAt).slice(0, 10) >= ATTENTION_ON_BY_DEFAULT_FROM;
  return isNew ? { needsYou: true, stalled: true, summary: "weekly", investorReminders: "off" } : { needsYou: false, stalled: false, summary: "off", investorReminders: "off" };
}
export function parseAttentionSettings(raw: unknown, fundCreatedAt: string | null | undefined): AttentionSettings {
  const d = defaultAttentionSettings(fundCreatedAt);
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  return {
    needsYou: typeof r["needsYou"] === "boolean" ? r["needsYou"] : d.needsYou,
    stalled: typeof r["stalled"] === "boolean" ? r["stalled"] : d.stalled,
    summary: SUMMARY_FREQUENCIES.find((v) => v === r["summary"]) ?? d.summary,
    investorReminders: INVESTOR_REMINDER_CHOICES.find((v) => v === r["investorReminders"]) ?? d.investorReminders,
  };
}

export type AttentionEvent = { kind: "manager_needs_you" | "manager_investor_stalled"; onboardingId: string; itemKey: string | null; dedupeKey: string; title: string; body: string };
/** One event per item that became the manager's turn, and one per stall episode. The key makes each fire once. */
export function attentionEvents(rows: BoardRow[], lastActivity: Record<string, string | null>): AttentionEvent[] {
  const out: AttentionEvent[] = [];
  for (const r of rows) {
    if (r.closeReady) continue;
    for (const o of r.open) {
      if (o.waitingOn !== "you") continue;
      out.push({ kind: "manager_needs_you", onboardingId: r.onboardingId, itemKey: o.key, dedupeKey: `needs:${r.onboardingId}:${o.key}:${(o.since ?? "").slice(0, 10)}`, title: `${r.name}: ${o.title} needs you`, body: itemGuidance(o.key).action });
    }
    if (r.stalled) {
      const at = String(lastActivity[r.onboardingId] ?? "").slice(0, 10);
      out.push({ kind: "manager_investor_stalled", onboardingId: r.onboardingId, itemKey: r.nextKey, dedupeKey: `stalled:${r.onboardingId}:${at}`, title: `${r.name} has stalled`, body: `No movement for ${r.daysQuiet} days. ${r.step}.` });
    }
  }
  return out;
}

/** The period a summary belongs to, or null when it is not time yet (sent from 13:00 UTC; weekly on Monday or later that week). */
export function summaryBucket(frequency: SummaryFrequency, now: Date): string | null {
  if (frequency === "off" || now.getUTCHours() < 13) return null;
  const day = now.toISOString().slice(0, 10);
  if (frequency === "daily") return `daily:${day}`;
  const monday = new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
  return `weekly:${monday}`;
}

/** The investor's own next step, even when the fund also owes something on the same investment. */
export function investorNextItem(row: BoardRow): BoardOpenItem | null {
  return row.open.find((o) => o.waitingOn === "investor") ?? null;
}

export type AutoReminderDecision = { send: true } | { send: false; reason: string };
/** Automatic reminders go only to investors with an account who stopped part way, at the fund's chosen pace, and stop after four. */
export function autoReminderDecision(a: { choice: InvestorReminderChoice; row: BoardRow; sentCount: number; lastReminderAt: string | null }, nowMs: number): AutoReminderDecision {
  if (a.choice === "off") return { send: false, reason: "Automatic reminders are off for this fund." };
  const every = Number(a.choice);
  const item = investorNextItem(a.row);
  if (!item) return { send: false, reason: "Nothing is waiting on the investor." };
  if (!a.row.hasAccount) return { send: false, reason: "No account yet. Invitations are sent only when the fund manager chooses." };
  if (!a.row.hasEmail) return { send: false, reason: "No email on file." };
  if (!itemGuidance(item.key).investorAsk) return { send: false, reason: "The investor has nothing to do for this item." };
  if (a.sentCount >= AUTO_REMINDER_MAX) return { send: false, reason: "Four reminders were already sent. This investor is on the stalled list." };
  if (a.row.daysQuiet === null || a.row.daysQuiet < every) return { send: false, reason: "The investor was active recently." };
  const last = a.lastReminderAt ? new Date(a.lastReminderAt).getTime() : NaN;
  if (Number.isFinite(last) && nowMs - last < every * DAY) return { send: false, reason: "Reminded recently." };
  return { send: true };
}

export type FundSummary = { needsYou: string[]; newlyStalled: string[]; waitingHarmonious: string[]; counts: Record<BoardFilter, number> };
export function fundSummary(rows: BoardRow[]): FundSummary {
  return {
    needsYou: rows.filter((r) => r.filters.includes("needs_you")).map((r) => `${r.name}: ${r.open.filter((o) => o.waitingOn === "you").map((o) => o.title).join(", ")}`),
    newlyStalled: rows.filter((r) => r.stalled).map((r) => `${r.name}: ${r.step}, ${r.daysQuiet} days`),
    waitingHarmonious: rows.filter((r) => r.filters.includes("waiting_harmonious")).map((r) => {
      const o = r.open.filter((x) => x.waitingOn === "harmonious").sort((a, b) => (b.daysWaiting ?? 0) - (a.daysWaiting ?? 0))[0]!;
      return `${r.name}: ${o.title}${o.daysWaiting !== null ? `, ${o.daysWaiting} days` : ""}`;
    }),
    counts: boardCounts(rows),
  };
}
