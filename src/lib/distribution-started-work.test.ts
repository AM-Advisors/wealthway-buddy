import { beforeEach, describe, expect, it, vi } from "vitest";

// All records are fictional and every read/write is intercepted in memory.
const state = vi.hoisted(() => ({
  batch: {} as Record<string, unknown>,
  lines: [] as Array<Record<string, unknown>>,
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: query } }));
vi.mock("@/lib/investor-onboarding.server", () => ({
  onboardingActor: async (userId: string) => ({ userId, isStaff: false, managedOfferingIds: userId === "manager" ? ["fund"] : [] }),
}));

function query(table: string) {
  const rows = table === "distribution_batches" ? [state.batch] : table === "distribution_lines" ? state.lines : [];
  let selected = rows;
  const q = {
    select: () => q,
    eq: (key: string, value: unknown) => { selected = selected.filter(r => r[key] === value); return q; },
    maybeSingle: async () => ({ data: selected[0] ?? null, error: null }),
    update: (value: Record<string, unknown>) => ({
      eq: async (key: string, match: unknown) => { rows.filter(r => r[key] === match).forEach(r => Object.assign(r, value)); return { error: null }; },
    }),
    then: <T>(resolve: (value: { data: Array<Record<string, unknown>>; error: null }) => T) => Promise.resolve(resolve({ data: selected, error: null })),
  };
  return q;
}

import { finalApproveDistribution } from "./distributions.server";

beforeEach(() => {
  state.batch = { id: "batch", offering_id: "fund", status: "final_approval", distribution_kind: "shares", prepared_by: "preparer", prepared_at: "2026-12-10", fee_approved_at: null, declared_amount_cents: 100, reserve_cents: 0 };
  state.lines = [{ id: "line", batch_id: "batch", gross_cents: 100, withholding_cents: 0, fee_cents: 0, net_cents: 100 }];
});

describe("started distribution work has no separate fee blocker", () => {
  it.each(["cash", "shares", "cash_and_shares"])("allows %s work to reach final tax checks without fee approval", async kind => {
    state.batch['distribution_kind'] = kind;
    await expect(finalApproveDistribution("manager", "batch")).rejects.toThrow("Withholding has not been reviewed");
    expect(state.batch['fee_approved_at']).toBeNull();
    expect(state.batch['status']).toBe("final_approval");
  });
  it("still rejects a person without exact-fund approval authority", async () => {
    await expect(finalApproveDistribution("outsider", "batch")).rejects.toThrow("Forbidden");
    expect(state.batch['status']).toBe("final_approval");
  });
  it("still rejects an unbalanced distribution", async () => {
    state.batch['declared_amount_cents'] = 200;
    await expect(finalApproveDistribution("manager", "batch")).rejects.toThrow("does not balance");
    expect(state.batch['status']).toBe("final_approval");
  });
  it("still requires each investor's withholding decision", async () => {
    state.batch['withholding_reviewed_by'] = "tax-reviewer";
    state.lines[0]!['withholding_status'] = "review_required";
    await expect(finalApproveDistribution("manager", "batch")).rejects.toThrow("WITHHOLDING REVIEW REQUIRED");
    expect(state.batch['status']).toBe("final_approval");
  });
});