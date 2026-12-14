import { beforeEach, describe, expect, it, vi } from "vitest";
import { enrichDistributionRows } from "./distributions-inkind-model";

const state = vi.hoisted(() => ({
  batch: { id: "batch", offering_id: "fund", status: "draft", distribution_kind: "cash", harmonious_fee_cents: 250000, fee_paid_on: null } as Record<string, unknown>,
  deductions: [] as Array<Record<string, unknown>>,
  lines: [] as Array<Record<string, unknown>>,
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: query } }));
vi.mock("./distributions.server", () => ({
  distributionAuthority: async () => undefined,
  distributionRole: async () => ({ role: "harmonious" }),
  distributionBatchRow: async () => state.batch,
  proposeDistribution: async () => ({ batchId: "batch" }),
}));

function query(table: string) {
  const rows = table === "distribution_batches" ? [state.batch] : table === "distribution_lines" ? state.lines : state.deductions;
  let selected = rows;
  const q = {
    select: (_columns?: string) => q,
    eq: (key: string, value: unknown) => { selected = selected.filter(row => row[key] === value); return q; },
    order: (_key: string) => q,
    update: (value: Record<string, unknown>) => {
      const next = { ...value };
      return { eq: (key: string, match: unknown) => { rows.filter(row => row[key] === match).forEach(row => Object.assign(row, next)); return Promise.resolve({ error: null }); } };
    },
    insert: (value: Record<string, unknown>) => { rows.push({ id: "fee", ...value }); return Promise.resolve({ error: null }); },
    delete: () => ({ eq: (key: string, value: unknown) => { state.deductions = state.deductions.filter(row => row[key] !== value); return Promise.resolve({ error: null }); } }),
    then: <T>(resolve: (value: { data: Array<Record<string, unknown>>; error: null }) => T) => Promise.resolve(resolve({ data: selected, error: null })),
  };
  return q;
}

import { setupDistribution, updateDistributionFee } from "./distributions-inkind.server";
import { listDeductions } from "./distribution-deductions.server";

beforeEach(() => {
  state.batch = { id: "batch", offering_id: "fund", status: "draft", distribution_kind: "cash", harmonious_fee_cents: 250000, fee_paid_on: null };
  state.deductions = [];
  state.lines = [{ id: "line", batch_id: "batch", gross_cents: 6581590 }];
});

describe("fees shown only when paid or actually deducted", () => {
  it("does not describe an unpaid $2,000 fee as deducted from a new $65,815.90 cash payment", async () => {
    await setupDistribution("staff", { offeringId: "fund", kind: "cash", distributionType: "return_of_capital", cashCents: 6581590, harmoniousFeeCents: 200000 });
    const fees = await listDeductions("batch");
    expect(fees).toEqual([]);
    expect(state.batch['fee_approved_at']).toBeNull();
    expect(state.lines[0]?.['cash_cents']).toBe(6581590);
    expect(enrichDistributionRows([{ cashCents: 6581590, netCents: 6581590, paidInCents: 37500000 }], fees, null)[0]?.unpaidFeeShareCents).toBe(0);
  });
  it("shows the already-paid $2,000 fee without reducing the $65,815.90 cash payment", async () => {
    await setupDistribution("staff", { offeringId: "fund", kind: "cash", distributionType: "return_of_capital", cashCents: 6581590, harmoniousFeeCents: 200000, feePaidOn: "2026-11-13" });
    const fees = await listDeductions("batch");
    expect(fees[0]).toMatchObject({ amountCents: 200000, paidOn: "2026-11-13" });
    const row = enrichDistributionRows([{ cashCents: 6581590, netCents: 6581590, paidInCents: 37500000 }], fees, null)[0];
    expect(row).toMatchObject({ cashCents: 6581590, paidFeeShareCents: 200000, unpaidFeeShareCents: 0 });
  });
  it.each(["shares", "cash_and_shares"])("keeps %s fee edits and paid status in the sheet’s recorded line", async kind => {
    state.batch['distribution_kind'] = kind;
    state.deductions = [{ id: "fee", batch_id: "batch", kind: "harmonious_fee", label: "Fee", amount_cents: 250000, paid_on: null, note: null }];
    await updateDistributionFee("staff", { batchId: "batch", feeCents: 200000, paidOn: "2026-11-13" });
    expect(state.batch['harmonious_fee_cents']).toBe(200000);
    expect(state.batch['fee_approved_at']).toBeNull();
    expect((await listDeductions("batch"))[0]).toMatchObject({ amountCents: 200000, paidOn: "2026-11-13" });
    expect(state.lines[0]?.['gross_cents']).toBe(6581590);
  });
  it("requires recalculation rather than changing a cash fee already deducted from payments", async () => {
    state.deductions = [{ id: "fee", batch_id: "batch", kind: "harmonious_fee", amount_cents: 250000, paid_on: null }];
    await expect(updateDistributionFee("staff", { batchId: "batch", feeCents: 200000, paidOn: "2026-11-13" })).rejects.toThrow("recalculated");
    expect(state.batch['harmonious_fee_cents']).toBe(250000);
    expect(state.deductions[0]?.['amount_cents']).toBe(250000);
  });
});