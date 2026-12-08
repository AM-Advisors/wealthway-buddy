import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, any>[]>,
  staff: true,
  managedFunds: [] as string[],
  released: false,
  wireAvailable: false,
}));

vi.mock("./investor-onboarding.server", () => ({
  onboardingActor: async (userId: string) => ({ userId, isStaff: state.staff, managedOfferingIds: state.managedFunds }),
}));
vi.mock("./reconciliation.server", () => ({ advanceReconciliationJournal: vi.fn(), prepareReconciliationJournal: vi.fn() }));
vi.mock("./accounting.server", () => ({ ledgerBookForOffering: vi.fn(), seedChartOfAccounts: vi.fn() }));
vi.mock("./client-inbox.server", () => ({ recordClientInboxCopy: vi.fn(async () => null) }));
vi.mock("@/lib/wire-release.server", () => ({ wireReleaseState: async () => ({ available: state.wireAvailable }) }));
vi.mock("@lovable.dev/email-js", () => ({ sendLovableEmail: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from(table: string) {
      const filters: ((row: Record<string, any>) => boolean)[] = [];
      let inserted: Record<string, any> | null = null;
      const resolve = () => {
        if (inserted) {
          state.tables[table] ??= [];
          state.tables[table].push(inserted);
          return { data: [inserted], error: null };
        }
        return { data: (state.tables[table] ?? []).filter((row) => filters.every((f) => f(row))), error: null };
      };
      const query: any = {
        select: () => query,
        order: () => query,
        limit: () => query,
        eq: (key: string, value: unknown) => { filters.push((row) => row[key] === value); return query; },
        in: (key: string, values: unknown[]) => { filters.push((row) => values.includes(row[key])); return query; },
        insert: (value: Record<string, any>) => { inserted = { id: "fictional-generated-id", ...value }; return query; },
        maybeSingle: async () => { const r = resolve(); return { ...r, data: r.data?.[0] ?? null }; },
        single: async () => { const r = resolve(); return { ...r, data: r.data?.[0] ?? null }; },
        then: (cb: (value: unknown) => unknown) => Promise.resolve(resolve()).then(cb),
      };
      return query;
    },
    rpc: () => ({
      maybeSingle: async () => ({
        data: state.released ? { version: 1, details: { bank_name: "Fictional Bank", account_number: "00000000" }, verified_at: "2026-12-01" } : null,
        error: null,
      }),
    }),
    auth: { admin: { getUserById: async () => ({ data: { user: null }, error: null }) } },
  },
}));

import { capitalCallDetailForStaff, capitalCallLetterForStaff } from "./capital-calls.server";

beforeEach(() => {
  state.staff = true;
  state.managedFunds = [];
  state.released = false;
  state.wireAvailable = false;
  state.tables = {
    capital_calls: [{
      id: "call", offering_id: "fund", status: "requested", prepared_by: "preparer", call_number: 9, version: 1,
      title: "Follow-on", purpose: "Portfolio company", notice_date: "2026-12-01", due_date: "2026-12-15",
      basis: "percentage_of_commitment", percentage_micro: 237000, call_type: "whole_fund",
    }],
    capital_call_lines: [
      { id: "l1", capital_call_id: "call", investment_profile_id: "p1", display_name: "Alyssa Pettitt", commitment_cents: 2_500_000, previously_contributed_cents: 0, called_cents: 592_560, fee_cents: 26_667, fee_detail: [{ label: "Management fee", cents: 10_000 }, { label: "K-1 fee", cents: 16_667 }], total_due_cents: 619_227, received_cents: 0, participating: true, status: "outstanding", due_date: "2026-12-15" },
      { id: "l2", capital_call_id: "call", investment_profile_id: "p2", display_name: null, commitment_cents: 25_000_000, previously_contributed_cents: 0, called_cents: 5_925_600, fee_cents: 116_667, fee_detail: [], total_due_cents: 6_042_267, received_cents: 6_042_267, participating: true, status: "paid", due_date: "2026-12-15" },
      { id: "l3", capital_call_id: "call", investment_profile_id: "p3", display_name: null, commitment_cents: 0, called_cents: 0, fee_cents: 0, fee_detail: [], total_due_cents: 0, received_cents: 0, participating: false, status: "waived", due_date: "2026-12-15" },
    ],
    capital_call_events: [],
    investment_profiles: [{ id: "p1", display_label: "Alyssa Pettitt" }, { id: "p2", display_label: "Karner Living Trust" }, { id: "p3", display_label: "Oside Commerce LLC" }],
    offerings: [{ id: "fund", name: "Flagger Lane SPV I" }],
    fund_setups: [{ id: "setup", offering_id: "fund" }],
    fund_banking_setups: [{ id: "banking", setup_id: "setup" }],
    expected_fundings: [],
    ledger_books: [],
    funding_instruction_versions: [],
  };
});

describe("opening one capital call", () => {
  it("shows Harmonious every investor line, the fee breakdown and the totals", async () => {
    const d = await capitalCallDetailForStaff("staff-user", "call");
    expect(d).toMatchObject({
      fundName: "Flagger Lane SPV I",
      callNumber: 9,
      status: "requested",
      preparedBy: "preparer",
      purpose: "Portfolio company",
      totals: {
        investors: 2,
        notTakingPart: 1,
        calledCents: 6_518_160,
        feeCents: 143_334,
        totalDueCents: 6_661_494,
        receivedCents: 6_042_267,
        remainingCents: 619_227,
      },
    });
    expect(d.lines.map((l: any) => l.name)).toEqual(["Alyssa Pettitt", "Karner Living Trust", "Oside Commerce LLC"]);
    expect(d.lines[0]).toMatchObject({ participating: true, remainingCents: 619_227, fees: [{ label: "Management fee", cents: 10_000 }, { label: "K-1 fee", cents: 16_667 }] });
    expect(d.lines[1]).toMatchObject({ participating: true, receivedCents: 6_042_267, remainingCents: 0 });
    expect(d.lines[2]).toMatchObject({ participating: false, totalDueCents: 0 });
  });

  it("shows this fund's own manager the same lines without the preparer's identity", async () => {
    state.staff = false;
    state.managedFunds = ["fund"];
    const d = await capitalCallDetailForStaff("manager-user", "call");
    expect(d.preparedBy).toBeNull();
    expect(d.lines).toHaveLength(3);
    expect(d.totals).toMatchObject({ investors: 2, calledCents: 6_518_160, remainingCents: 619_227 });
  });

  it("refuses a manager of another fund and changes nothing", async () => {
    state.staff = false;
    state.managedFunds = ["other-fund"];
    await expect(capitalCallDetailForStaff("outside-user", "call")).rejects.toThrow("Only Harmonious or this fund's manager can open its capital calls.");
    expect(state.tables["capital_calls"]?.[0]?.["status"]).toBe("requested");
    expect(state.tables["capital_call_events"]).toHaveLength(0);
  });
});

describe("opening one investor's capital call letter", () => {
  it("does not open a letter before the call is published", async () => {
    await expect(capitalCallLetterForStaff("staff-user", "l1")).rejects.toThrow("Letters are available once this capital call is published to investors.");
  });

  it("keeps individual investor letters staff-only even for this fund's manager", async () => {
    state.staff = false;
    state.managedFunds = ["fund"];
    await expect(capitalCallLetterForStaff("manager-user", "l1")).rejects.toThrow("Only Harmonious staff can open an investor's capital call letter.");
  });

  it("does not open a published call's letter while its wire instructions are unavailable", async () => {
    const call = state.tables["capital_calls"]?.[0];
    const line = state.tables["capital_call_lines"]?.[0];
    if (!call || !line) throw new Error("Missing fictional capital call");
    call["status"] = "published";
    Object.assign(line, { offering_id: "fund", investor_user_id: "investor", position_id: null, onboarding_id: null });
    await expect(capitalCallLetterForStaff("staff-user", "l1")).rejects.toThrow("This investor's letter is not ready: the wire instructions are not released or nothing is owed.");
  });

  it("opens the exact investor's letter when the published call has released wire instructions", async () => {
    const call = state.tables["capital_calls"]?.[0];
    const line = state.tables["capital_call_lines"]?.[0];
    if (!call || !line) throw new Error("Missing fictional capital call");
    call["status"] = "published";
    Object.assign(line, { offering_id: "fund", investor_user_id: "investor", position_id: null, onboarding_id: null });
    state.released = true;
    state.wireAvailable = true;
    const d = await capitalCallLetterForStaff("staff-user", "l1");
    expect(d).toMatchObject({
      lineId: "l1",
      callId: "call",
      profile: { label: "Alyssa Pettitt" },
      totalDueCents: 619_227,
      funding: {
        unlocked: true,
        instructions: { bankName: "Fictional Bank", details: { account_number: "00000000" } },
      },
    });
  });
});
