import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  staff: false,
  features: [] as string[],
  tables: {} as Record<string, any[]>,
  inserts: [] as { table: string; row: any }[],
  managed: [] as string[],
}));

vi.mock("@/lib/fund-tabs.server", () => ({ isStaff: async () => state.staff }));
vi.mock("@/lib/fund-calendar.server", () => ({ entitledFeatures: async () => ({ features: new Set(state.features), engagements: [] }) }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const b: any = {};
      for (const k of ["select", "eq", "neq", "in", "not", "is", "order", "limit"]) b[k] = () => b;
      b.maybeSingle = async () => ({ data: (state.tables[table] ?? [])[0] ?? null, error: null });
      b.insert = async (row: any) => { state.inserts.push({ table, row }); return { error: null }; };
      b.then = (resolve: (v: any) => void) => resolve({ data: state.tables[table] ?? [], error: null });
      return b;
    },
  },
}));

import { assertFundServicePaid, fundServiceAccessView, openFundIds, setFundServiceAccess } from "./fund-paid-services.server";

beforeEach(() => { state.staff = false; state.features = []; state.tables = { offerings: [{ id: "f" }] }; state.inserts = []; });

describe("paid service guard", () => {
  it("refuses a manager when the fund has nothing recorded", async () => {
    await expect(assertFundServicePaid("manager", "f", "taxes")).rejects.toThrow("Taxes is not part of this fund's services yet");
    await expect(assertFundServicePaid("manager", "f", "financial_statements")).rejects.toThrow("Financial statements is not part of this fund's services yet");
  });
  it("lets Harmonious staff in so work can be prepared on a locked fund", async () => {
    state.staff = true;
    await expect(assertFundServicePaid("staff", "f", "taxes")).resolves.toBeUndefined();
  });
  it("opens Taxes for a manager when the agreement includes it, and nothing else", async () => {
    state.features = ["TAX_DOCUMENT_DELIVERY"];
    await expect(assertFundServicePaid("manager", "f", "taxes")).resolves.toBeUndefined();
    await expect(assertFundServicePaid("manager", "f", "financial_statements")).rejects.toThrow();
  });
  it("opens for a manager once Harmonious opened the fund", async () => {
    state.tables["fund_service_access_overrides"] = [{ area: "financial_statements", is_open: true, created_at: "2026-01-01T00:00:00Z" }];
    await expect(assertFundServicePaid("manager", "f", "financial_statements")).resolves.toBeUndefined();
    expect(await openFundIds(["f"], "financial_statements")).toEqual(["f"]);
    expect(await openFundIds(["f"], "taxes")).toEqual([]);
  });
  it("never tells a manager how or why a fund is open", async () => {
    state.tables["fund_service_access_overrides"] = [{ area: "taxes", is_open: true, created_at: "2026-01-01T00:00:00Z", reason: "private", actor_user_id: "s" }];
    const view = await fundServiceAccessView("manager", "f");
    expect(view.areas.taxes).toEqual({ open: true, source: null });
    expect(view.history).toEqual([]);
  });
});

describe("Harmonious switch", () => {
  it("refuses a manager and saves nothing", async () => {
    await expect(setFundServiceAccess("manager", { fundId: "f", area: "taxes", open: true, reason: "Please open it" })).rejects.toThrow("Only Harmonious");
    expect(state.inserts).toEqual([]);
  });
  it("requires a reason from staff", async () => {
    state.staff = true;
    await expect(setFundServiceAccess("staff", { fundId: "f", area: "taxes", open: true, reason: " " })).rejects.toThrow("reason");
    expect(state.inserts).toEqual([]);
  });
  it("adds a history entry with who and why", async () => {
    state.staff = true;
    await setFundServiceAccess("staff", { fundId: "f", area: "taxes", open: true, reason: "Signed agreement on file" });
    expect(state.inserts).toEqual([{ table: "fund_service_access_overrides", row: { offering_id: "f", area: "taxes", is_open: true, reason: "Signed agreement on file", actor_user_id: "staff" } }]);
  });
});
