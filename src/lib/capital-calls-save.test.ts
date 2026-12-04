import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";

const state = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], prefer: "", columns: "" }));
vi.mock("@/lib/investor-onboarding.server", () => ({ onboardingActor: async () => ({ userId: "fictional-staff", isStaff: true, managedOfferingIds: [] }) }));
vi.mock("@/lib/reconciliation.server", () => ({ advanceReconciliationJournal: vi.fn(), prepareReconciliationJournal: vi.fn() }));
vi.mock("@/lib/accounting.server", () => ({ ledgerBookForOffering: vi.fn(), seedChartOfAccounts: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from: (table: string) => {
    if (table === "capital_call_lines") {
      // Use the real client serializer, but intercept every HTTP request locally.
      return createClient("https://fictional.invalid", "fictional-key", {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: async (url, init) => {
          state.rows = JSON.parse(String(init?.body)) as Record<string, unknown>[];
          state.prefer = new Headers(init?.headers).get("Prefer") ?? "";
          state.columns = new URL(String(url)).searchParams.get("columns") ?? "";
          return new Response(null, { status: 201 });
        } },
      }).from(table);
    }
    const investors = [25_000, 100_000, 250_000, 200_000].map((amount, i) => ({
      id: `fictional-${i}`, investor_user_id: null, investment_profile_id: `profile-${i}`,
      requested_amount_cents: amount * 100,
    }));
    const result = () => ({ data: table === "investor_onboardings" ? investors : [], error: null });
    const q: any = {
      select: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q,
      insert: () => q,
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: { id: "fictional-call" }, error: null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return q;
  },
} }));

import { prepareCapitalCall } from "./capital-calls.server";

beforeEach(() => { state.rows = []; state.prefer = ""; state.columns = ""; });

describe("capital-call draft save with opt-outs", () => {
  it("serializes non-null status and received cents for every participating and waived row", async () => {
    const saved = await prepareCapitalCall("fictional-staff", {
      offeringId: "fictional-fund", callType: "whole_fund", basis: "percentage_of_commitment",
      percentageMicro: 23_702_400, excluded: ["fictional-3"],
      fees: [{ label: "Administration", method: "pro_rata", totalCents: 400_000 }],
      dueDate: "2026-12-07",
    });
    expect(saved).toMatchObject({ totalCalledCents: 8_888_400, lines: 4 });
    expect(state.rows.map(row => row['status'])).toEqual(["outstanding", "outstanding", "outstanding", "waived"]);
    expect(state.rows.map(row => row['received_cents'])).toEqual([0, 0, 0, 0]);
    expect(state.rows.map(row => row['investor_user_id'])).toEqual([null, null, null, null]);
    expect(state.rows.map(row => row['called_cents'])).toEqual([592_560, 2_370_240, 5_925_600, 0]);
    expect(state.rows.reduce((sum, row) => sum + Number(row['total_due_cents']), 0)).toBe(9_288_400);
    expect(state.rows[3]).toMatchObject({ participating: false, fee_cents: 0, total_due_cents: 0 });
  });

  it("asks bulk saving to preserve defaults rather than fill missing fields with null", async () => {
    await prepareCapitalCall("fictional-staff", {
      offeringId: "fictional-fund", callType: "whole_fund", basis: "percentage_of_commitment",
      percentageMicro: 23_702_400, excluded: ["fictional-3"],
    });
    expect(state.prefer.split(",")).toContain("missing=default");
    expect(state.columns.split(",")).toContain('"status"');
  });
});