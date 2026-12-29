import { describe, expect, it } from "vitest";

import { ITEM_GUIDANCE, itemGuidance } from "@/lib/investor-item-guidance";
import {
  attentionEvents, autoReminderDecision, boardCounts, boardRow, boardWaiting, buildBoard, businessDaysBetween, defaultAttentionSettings, filterBoard, itemReminderDecision,
  parseAttentionSettings, summaryBucket, type BoardInput,
} from "@/lib/manager-board-model";
import type { ChecklistItem } from "@/lib/onboarding-checklist";
import { createQaManagerBoard, qaManagerBoardCall } from "@/lib/qa-sandbox/manager-board-fixture";
import { QA_FUND_ID } from "@/lib/qa-sandbox/fictional-data";

const NOW = Date.parse("2026-12-29T15:00:00Z");
const ago = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const open = (key: string, waitingOn: ChecklistItem["waitingOn"]): ChecklistItem => ({ key, step: "provide", label: key, state: waitingOn === "investor" ? "todo" : "waiting", status: "needs_investor", waitingOn, reason: null });
const input = (over: Partial<BoardInput> = {}): BoardInput => ({
  onboardingId: "a", name: "Avery Example", hasEmail: true, hasAccount: true, stage: "verification", lastActivityAt: ago(1), closeReady: false, terminal: null,
  testInvestor: false, removed: false, merged: false, closed: false, checklist: [open("identity_verification", "investor")], waitingSince: {}, lastReminderAt: {}, ...over,
});

describe("investor progress board", () => {
  it("leaves out test, removed, merged and finished investments", () => {
    for (const over of [{ testInvestor: true }, { removed: true }, { merged: true }, { closed: true }, { terminal: "declined" }, { stage: "cancelled" }] as Partial<BoardInput>[]) {
      expect(boardRow(input(over), NOW)).toBeNull();
    }
  });
  it("counts an item the manager may decide as waiting on the manager, and funding matching as Harmonious", () => {
    expect(boardWaiting({ key: "identity_verification", waitingOn: "harmonious" })).toBe("you");
    expect(boardWaiting({ key: "manager_approval", waitingOn: "manager" })).toBe("you");
    expect(boardWaiting({ key: "funding", waitingOn: "harmonious" })).toBe("harmonious");
    expect(boardWaiting({ key: "tax_documentation", waitingOn: "investor" })).toBe("investor");
  });
  it("marks an investor stalled after 7 quiet days, never one who is ready to close", () => {
    expect(boardRow(input({ lastActivityAt: ago(6) }), NOW)!.stalled).toBe(false);
    expect(boardRow(input({ lastActivityAt: ago(7) }), NOW)!.stalled).toBe(true);
    expect(boardRow(input({ lastActivityAt: ago(30), closeReady: true }), NOW)!.stalled).toBe(false);
  });
  it("puts each investor under every view that applies and sorts needs-you first", () => {
    const rows = buildBoard([
      input({ onboardingId: "a", name: "Waiting", lastActivityAt: ago(10) }),
      input({ onboardingId: "b", name: "Needs", checklist: [open("manager_approval", "manager")] }),
      input({ onboardingId: "c", name: "NoEmail", hasEmail: false, hasAccount: false, checklist: null }),
      input({ onboardingId: "d", name: "Ready", closeReady: true, checklist: [] }),
    ], NOW);
    expect(rows[0]!.name).toBe("Needs");
    const c = boardCounts(rows);
    expect(c).toMatchObject({ all: 4, needs_you: 1, waiting_investor: 2, stalled: 1, ready: 1, no_account: 1, no_email: 1 });
    expect(filterBoard(rows, "stalled").map((r) => r.name)).toEqual(["Waiting"]);
    expect(filterBoard(rows, "all", "read").map((r) => r.name)).toEqual(["Ready"]);
  });
  it("shows the manager's own item first when the investor also owes a step", () => {
    const r = boardRow(input({ checklist: [open("beneficial_owners", "investor"), open("entity_verification", "harmonious")] }), NOW)!;
    expect(r.waitingOn).toBe("you");
    expect(r.nextKey).toBe("entity_verification");
    expect(autoReminderDecision({ choice: "3", row: { ...r, daysQuiet: 5 }, sentCount: 0, lastReminderAt: null }, NOW).send).toBe(true);
  });
  it("names the next action for an investor with no email", () => {
    expect(boardRow(input({ hasEmail: false, hasAccount: false, checklist: null }), NOW)!.nextAction).toBe("Add an email so the investor can be invited");
  });
});

describe("item reminders", () => {
  const base = { waitingOn: "investor" as const, hasEmail: true, lastReminderAt: null, investorAsk: "Please finish." };
  it("sends only for items waiting on the investor with an email on file", () => {
    expect(itemReminderDecision(base, NOW)).toEqual({ send: true });
    expect(itemReminderDecision({ ...base, waitingOn: "you" }, NOW).send).toBe(false);
    expect(itemReminderDecision({ ...base, waitingOn: "harmonious" }, NOW).send).toBe(false);
    expect(itemReminderDecision({ ...base, hasEmail: false }, NOW).send).toBe(false);
    expect(itemReminderDecision({ ...base, investorAsk: "" }, NOW).send).toBe(false);
  });
  it("never sends the same item twice within 7 days", () => {
    expect(itemReminderDecision({ ...base, lastReminderAt: ago(6.9) }, NOW).send).toBe(false);
    expect(itemReminderDecision({ ...base, lastReminderAt: ago(7) }, NOW).send).toBe(true);
  });
  it("the fictional board refuses a repeat reminder and another fund", () => {
    const state: { managerBoard?: ReturnType<typeof createQaManagerBoard> } = {};
    const board = qaManagerBoardCall("managerBoardFn", { fundId: QA_FUND_ID }, state) as any;
    const avery = board.rows.find((r: any) => r.name === "Avery Example");
    const args = { fundId: QA_FUND_ID, onboardingId: avery.onboardingId, itemKey: "identity_verification" };
    expect(qaManagerBoardCall("sendItemReminderFn", args, state)).toMatchObject({ outcome: "sent" });
    expect(qaManagerBoardCall("sendItemReminderFn", args, state)).toMatchObject({ outcome: "skipped" });
    expect(() => qaManagerBoardCall("managerBoardFn", { fundId: "other" }, state)).toThrow();
  });
});

describe("automatic investor reminders", () => {
  const row = (over: Partial<BoardInput> = {}) => boardRow(input({ lastActivityAt: ago(8), ...over }), NOW)!;
  it("is off unless the fund manager turns it on", () => {
    expect(autoReminderDecision({ choice: "off", row: row(), sentCount: 0, lastReminderAt: null }, NOW).send).toBe(false);
    expect(autoReminderDecision({ choice: "7", row: row(), sentCount: 0, lastReminderAt: null }, NOW).send).toBe(true);
  });
  it("skips investors with no account, recent activity, a recent reminder, or four reminders already", () => {
    expect(autoReminderDecision({ choice: "7", row: row({ hasAccount: false }), sentCount: 0, lastReminderAt: null }, NOW).send).toBe(false);
    expect(autoReminderDecision({ choice: "7", row: row({ lastActivityAt: ago(3) }), sentCount: 0, lastReminderAt: null }, NOW).send).toBe(false);
    expect(autoReminderDecision({ choice: "3", row: row({ lastActivityAt: ago(3) }), sentCount: 0, lastReminderAt: null }, NOW).send).toBe(true);
    expect(autoReminderDecision({ choice: "7", row: row(), sentCount: 0, lastReminderAt: ago(2) }, NOW).send).toBe(false);
    expect(autoReminderDecision({ choice: "7", row: row(), sentCount: 4, lastReminderAt: ago(20) }, NOW).send).toBe(false);
  });
  it("never reminds about a step that waits on the fund or Harmonious", () => {
    expect(autoReminderDecision({ choice: "7", row: row({ checklist: [open("manager_approval", "manager")] }), sentCount: 0, lastReminderAt: null }, NOW).send).toBe(false);
  });
});

describe("manager alerts", () => {
  it("fires once per item that became the manager's turn and once per stall episode", () => {
    const rows = buildBoard([
      input({ onboardingId: "a", lastActivityAt: ago(9) }),
      input({ onboardingId: "b", checklist: [open("aml", "harmonious")], waitingSince: { aml: "2026-12-20T10:00:00Z" } }),
    ], NOW);
    const events = attentionEvents(rows, { a: ago(9), b: ago(1) });
    expect(events.map((e) => e.kind).sort()).toEqual(["manager_investor_stalled", "manager_needs_you"]);
    expect(events.find((e) => e.kind === "manager_needs_you")!.dedupeKey).toBe("needs:b:aml:2026-12-20");
    expect(attentionEvents(rows, { a: ago(9), b: ago(1) }).map((e) => e.dedupeKey)).toEqual(events.map((e) => e.dedupeKey));
  });
  it("starts new funds with alerts and a weekly summary, and leaves existing funds as they were", () => {
    expect(defaultAttentionSettings("2026-12-30T00:00:00Z")).toEqual({ needsYou: true, stalled: true, summary: "weekly", investorReminders: "off" });
    expect(defaultAttentionSettings("2026-06-01T00:00:00Z")).toEqual({ needsYou: false, stalled: false, summary: "off", investorReminders: "off" });
    expect(parseAttentionSettings({ summary: "daily", investorReminders: "99" }, "2026-06-01")).toEqual({ needsYou: false, stalled: false, summary: "daily", investorReminders: "off" });
  });
  it("sends one summary per day or week", () => {
    expect(summaryBucket("off", new Date(NOW))).toBeNull();
    expect(summaryBucket("daily", new Date("2026-12-29T09:00:00Z"))).toBeNull();
    expect(summaryBucket("daily", new Date(NOW))).toBe("daily:2026-12-29");
    expect(summaryBucket("weekly", new Date(NOW))).toBe("weekly:2026-12-28");
    expect(summaryBucket("weekly", new Date("2027-01-03T20:00:00Z"))).toBe("weekly:2026-12-28");
  });
  it("flags an item held by Harmonious for more than 5 business days", () => {
    expect(businessDaysBetween("2026-12-21T15:00:00Z", NOW)).toBe(6);
    const held = (since: string) => boardRow(input({ checklist: [open("funding", "harmonious")], waitingSince: { funding: since } }), NOW)!.open[0]!.stuckWithHarmonious;
    expect(held("2026-12-21T15:00:00Z")).toBe(true);
    expect(held("2026-12-22T15:00:00Z")).toBe(false);
  });
});

describe("how to finish this", () => {
  it("explains every item with steps, who can finish it and where to go", () => {
    for (const [key, g] of Object.entries(ITEM_GUIDANCE)) {
      expect(g.steps.length, key).toBeGreaterThan(0);
      expect(g.who.length && g.why.length && g.action.length && g.after.length, key).toBeGreaterThan(0);
    }
    expect(itemGuidance("unknown_item").action).toBe("Open investor");
  });
  it("uses no stand-alone dashes and names no outside platform", () => {
    const text = JSON.stringify(ITEM_GUIDANCE);
    expect(text).not.toMatch(/ - |—|–/);
    expect(text).not.toMatch(/Didit|Box Sign|Plaid/i);
  });
});
