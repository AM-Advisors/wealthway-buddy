import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory fake of the database client, recording which columns each read asks for.
const tables: Record<string, any[]> = {};
const reads: { table: string; columns: string; ids: string[] | null }[] = [];

function query(table: string) {
  const filters: ((r: any) => boolean)[] = [];
  const read = { table, columns: "", ids: null as string[] | null };
  const q: any = {
    select: (c: string) => ((read.columns = c), q),
    eq: (c: string, v: any) => (filters.push((r) => r[c] === v), q),
    in: (c: string, vs: any[]) => ((read.ids = vs), filters.push((r) => vs.includes(r[c])), q),
    not: () => q,
    order: () => q,
    limit: () => q,
    then: (res: any, rej: any) => {
      reads.push(read);
      return Promise.resolve({ data: (tables[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }).then(res, rej);
    },
  };
  return q;
}
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (t: string) => query(t) } }));
vi.mock("@/lib/commercial-agreements.server", () => ({ agreementStatusForClients: async () => new Map() }));
vi.mock("@/lib/fund-launch-percent.server", () => ({ fundLaunchPercents: async () => new Map() }));

const readinessForMany = vi.fn();
const saveReadinessSummary = vi.fn(async () => undefined);
vi.mock("@/lib/investor-onboarding.server", () => ({ assertStaff: async () => ({}), readinessForMany, saveReadinessSummary }));

const FUND = "fund-1";
const recent = () => new Date(Date.now() - 60_000).toISOString();
const longAgo = () => new Date(Date.now() - 5 * 60 * 60_000).toISOString();
const investor = (id: string, extra: Record<string, unknown> = {}) => ({ id, offering_id: FUND, stage: "verification", funding_status: "not_funded", funded_amount_cents: 0, updated_at: longAgo(), removed_at: null, merged_into_onboarding_id: null, is_test_investor: false, answers: { large: "payload" }, ...extra });
const ready = { result: { closeReady: true, terminal: null, items: [], nextAction: { owner: "manager" } } };

async function dashboard() {
  vi.resetModules();
  const { opsFundsDashboard } = await import("@/lib/ops-funds.server");
  return opsFundsDashboard("staff-1", null);
}

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  reads.length = 0;
  readinessForMany.mockReset();
  saveReadinessSummary.mockClear();
  Object.assign(tables, {
    offerings: [{ id: FUND, name: "Fund One", client_id: null, is_open: true, is_demo: false }],
    investor_onboardings: [investor("fresh"), investor("stale"), investor("test", { is_test_investor: true })],
    onboarding_readiness_summaries: [
      { onboarding_id: "fresh", close_ready: true, terminal: null, blocked: false, next_owner: "manager", computed_at: recent() },
      { onboarding_id: "stale", close_ready: false, terminal: null, blocked: false, next_owner: "investor", computed_at: new Date(Date.now() - 9 * 60 * 60_000).toISOString() },
    ],
  });
});

describe("Operations funds dashboard reads", () => {
  it("lists investors without their full records and loads full records only for the summaries it refreshes", async () => {
    readinessForMany.mockResolvedValue([ready]);
    const out = await dashboard();

    const list = reads.filter((r) => r.table === "investor_onboardings" && !r.ids);
    expect(list).toHaveLength(1);
    expect(list[0]?.columns).not.toContain("*");
    const full = reads.filter((r) => r.table === "investor_onboardings" && r.ids);
    expect(full.map((r) => [r.columns, r.ids])).toEqual([["*", ["stale"]]]);

    expect(readinessForMany.mock.calls[0]?.[0].map((r: any) => r.id)).toEqual(["stale"]);
    expect(saveReadinessSummary).toHaveBeenCalledTimes(1);
    // Both counted investors are ready: one from its saved summary, one from the refresh. The test investor never counts.
    expect(out.rows[0]?.metrics).toMatchObject({ investors: 2, ready: 2 });
  });

  it("shows saved summaries when nothing is stale, with no recalculation", async () => {
    tables["investor_onboardings"] = [investor("fresh")];
    const out = await dashboard();
    expect(readinessForMany).not.toHaveBeenCalled();
    expect(out.rows[0]?.metrics).toMatchObject({ investors: 1, ready: 1 });
  });

  it("does not hold the table for a slow refresh and shows the saved summaries instead", async () => {
    vi.useFakeTimers();
    try {
      readinessForMany.mockReturnValue(new Promise(() => undefined));
      const pending = dashboard();
      await vi.advanceTimersByTimeAsync(6_000);
      const out = await pending;
      expect(out.rows[0]?.metrics).toMatchObject({ investors: 2, ready: 1 });
      expect(saveReadinessSummary).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
