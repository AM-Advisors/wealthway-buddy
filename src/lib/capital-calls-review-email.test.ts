import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, any>[]>,
  users: {} as Record<string, Record<string, any>>,
  staff: true,
  managedFunds: [] as string[],
  databaseFailure: false,
  send: vi.fn(),
}));
vi.mock("@lovable.dev/email-js", () => ({ sendLovableEmail: state.send }));
vi.mock("./client-inbox.server", () => ({ recordClientInboxCopy: vi.fn(async () => null) }));
vi.mock("./investor-onboarding.server", () => ({ onboardingActor: async (userId: string) => ({ userId, isStaff: state.staff, managedOfferingIds: state.managedFunds }) }));
vi.mock("./reconciliation.server", () => ({ advanceReconciliationJournal: vi.fn(), prepareReconciliationJournal: vi.fn() }));
vi.mock("./accounting.server", () => ({ ledgerBookForOffering: vi.fn(), seedChartOfAccounts: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from(table: string) {
    const filters: ((row: Record<string, any>) => boolean)[] = [];
    let patch: Record<string, any> | null = null;
    let inserted: Record<string, any> | null = null;
    const resolve = () => {
      if (state.databaseFailure && table === "capital_calls" && patch) return { data: null, error: { message: "Fictional failed save" } };
      const rows = (state.tables[table] ?? []).filter(row => filters.every(filter => filter(row)));
      if (patch) for (const row of rows) Object.assign(row, patch);
      if (inserted) { state.tables[table] ??= []; state.tables[table].push(inserted); }
      return { data: rows, error: null };
    };
    const query: any = {
      select: () => query, order: () => query,
      eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return query; },
      in: (key: string, values: unknown[]) => { filters.push(row => values.includes(row[key])); return query; },
      update: (value: Record<string, any>) => { patch = value; return query; },
      insert: (value: Record<string, any>) => { inserted = value; return query; },
      maybeSingle: async () => { const result = resolve(); return { ...result, data: result.data?.[0] ?? null }; },
      then: (callback: (value: unknown) => unknown) => Promise.resolve(resolve()).then(callback),
    };
    return query;
  },
  auth: { admin: { getUserById: async (id: string) => ({ data: { user: state.users[id] ?? null }, error: null }) } },
} }));

import { requestCapitalCall } from "./capital-calls.server";
import { sendFundReview } from "./fund-review-notify.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

beforeEach(() => {
  vi.stubEnv("LOVABLE_API_KEY", "fictional-offline-key");
  state.staff = true;
  state.managedFunds = [];
  state.databaseFailure = false;
  state.send.mockReset().mockResolvedValue({ success: true, status: "sent", message_id: "fictional-message" });
  state.tables = {
    capital_calls: [{ id: "call", offering_id: "fund", status: "draft", prepared_by: "preparer", total_called_cents: 6_518_160, total_fees_cents: 0, call_number: 1, basis: "percentage_of_commitment" }],
    capital_call_lines: [{ capital_call_id: "call", called_cents: 6_518_160, fee_cents: 0, total_due_cents: 6_518_160 }],
    capital_call_events: [],
    offerings: [{ id: "fund", name: "Fictional Fund", routine_review_user_id: "reviewer" }],
    fund_managers: [{ offering_id: "other-fund", user_id: "outside" }, { offering_id: "fund", user_id: "preparer" }, { offering_id: "fund", user_id: "manager" }],
  };
  state.users = Object.fromEntries(["preparer", "manager", "outside", "reviewer"].map(id => [id, { email: `${id}@example.com`, email_confirmed_at: "2026-01-01" }]));
});

describe("capital-call review request to managed email, fictional offline services only", () => {
  it("saves the request then sends one real rendered managed email to the exact-fund manager, never staff, an outside manager or preparer", async () => {
    const result = await requestCapitalCall("preparer", "call");
    expect(result).toMatchObject({ requested: true, notification: { sent: true } });
    expect(state.tables["capital_calls"]?.[0]?.['status']).toBe("requested");
    expect(state.tables["capital_call_events"]).toHaveLength(1);
    expect(state.send).toHaveBeenCalledTimes(1);
    expect(state.send.mock.calls[0]?.[0]).toMatchObject({ to: "manager@example.com", label: "fund-review", purpose: "transactional" });
    expect(state.tables["capital_calls"]?.[0]?.['reviewed_by']).toBeUndefined();
    expect(state.tables["capital_calls"]?.[0]?.['published_at']).toBeUndefined();
  });
  it("does not send until the request is successfully saved", async () => {
    state.databaseFailure = true;
    await expect(requestCapitalCall("preparer", "call")).rejects.toThrow("Fictional failed save");
    expect(state.send).not.toHaveBeenCalled();
    expect(state.tables["capital_call_events"]).toHaveLength(0);
  });
  it("refuses an unauthorized requester without sending or changing the call", async () => {
    state.staff = false;
    state.managedFunds = ["other-fund"];
    await expect(requestCapitalCall("outside", "call")).rejects.toThrow("Forbidden");
    expect(state.send).not.toHaveBeenCalled();
    expect(state.tables["capital_calls"]?.[0]?.['status']).toBe("draft");
  });
  it("retries a saved review with the same delivery key and no duplicate transition", async () => {
    await requestCapitalCall("preparer", "call");
    const firstKey = state.send.mock.calls[0]?.[0]?.idempotency_key;
    expect(firstKey).toMatch(/^fund-review:capital_call:call:manager:/);
    await requestCapitalCall("preparer", "call");
    expect(state.send.mock.calls[1]?.[0]?.idempotency_key).toBe(firstKey);
    expect(state.tables["capital_call_events"]).toHaveLength(1);
  });
  it("keeps a failed email request saved and allows a delivery retry", async () => {
    state.send.mockRejectedValueOnce(new Error("Fictional transport failure"));
    expect(await requestCapitalCall("preparer", "call")).toMatchObject({ requested: true, notification: { sent: false } });
    expect(state.tables["capital_calls"]?.[0]?.['status']).toBe("requested");
    expect(await requestCapitalCall("preparer", "call")).toMatchObject({ notification: { sent: true } });
    expect(state.tables["capital_call_events"]).toHaveLength(1);
  });
  it("reports suppression without sending to a different recipient or claiming success", async () => {
    state.send.mockResolvedValueOnce({ success: false, status: "recipient_suppressed" });
    expect(await requestCapitalCall("preparer", "call")).toMatchObject({ notification: { sent: false, reason: "recipient_suppressed" } });
    expect(state.send).toHaveBeenCalledTimes(1);
  });
  it("reports no eligible manager rather than falling back to staff or the preparer", async () => {
    state.tables["fund_managers"] = [{ offering_id: "fund", user_id: "preparer" }];
    expect(await requestCapitalCall("preparer", "call")).toMatchObject({ notification: { sent: false } });
    expect(state.send).not.toHaveBeenCalled();
  });
  it("skips unconfirmed manager accounts", async () => {
    const manager = state.users["manager"];
    if (!manager) throw new Error("Missing fictional manager");
    delete manager['email_confirmed_at'];
    expect(await requestCapitalCall("preparer", "call")).toMatchObject({ notification: { sent: false } });
    expect(state.send).not.toHaveBeenCalled();
  });
  it("skips banned accounts and reaches another confirmed manager of this fund", async () => {
    const manager = state.users["manager"];
    if (!manager) throw new Error("Missing fictional manager");
    manager['banned_until'] = "2099-01-01T00:00:00Z";
    state.users["backup"] = { email: "backup@example.com", email_confirmed_at: "2026-01-01" };
    state.tables["fund_managers"]?.push({ offering_id: "fund", user_id: "backup" });
    expect(await requestCapitalCall("preparer", "call")).toMatchObject({ notification: { sent: true } });
    expect(state.send).toHaveBeenCalledTimes(1);
    expect(state.send.mock.calls[0]?.[0]?.to).toBe("backup@example.com");
  });
  it("honors an assigned reviewer only when that person is also an eligible exact-fund manager", async () => {
    const fund = state.tables["offerings"]?.[0];
    if (!fund) throw new Error("Missing fictional fund");
    fund['routine_review_user_id'] = "backup";
    state.users["backup"] = { email: "backup@example.com", email_confirmed_at: "2026-01-01" };
    state.tables["fund_managers"]?.push({ offering_id: "fund", user_id: "backup" });
    await requestCapitalCall("preparer", "call");
    expect(state.send.mock.calls[0]?.[0]?.to).toBe("backup@example.com");
  });
  it("rejects mismatched allocation totals before notifying anyone", async () => {
    const line = state.tables["capital_call_lines"]?.[0];
    if (!line) throw new Error("Missing fictional allocation");
    line['called_cents'] = 6_518_159;
    await expect(requestCapitalCall("preparer", "call")).rejects.toThrow("do not equal");
    expect(state.send).not.toHaveBeenCalled();
    expect(state.tables["capital_calls"]?.[0]?.['status']).toBe("draft");
  });
  it("does not send review emails for published calls", async () => {
    const call = state.tables["capital_calls"]?.[0];
    if (!call) throw new Error("Missing fictional call");
    call['status'] = "published";
    expect(await sendFundReview(supabaseAdmin, "capital_call", "call")).toMatchObject({ sent: false });
    await expect(requestCapitalCall("preparer", "call")).rejects.toThrow("cannot move");
    expect(state.send).not.toHaveBeenCalled();
  });
});