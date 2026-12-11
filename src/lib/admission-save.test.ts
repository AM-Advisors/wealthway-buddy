import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RequirementResult } from "./investor-onboarding-model";

// Fictional in-memory persistence only. Real authorization, admission and ledger orchestration run below.
const fixture = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  requirements: [] as RequirementResult[],
  drive: vi.fn(async () => undefined),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: query } }));
vi.mock("@/lib/drive.server", () => ({ onInvestmentAccepted: fixture.drive }));
vi.mock("./investor-onboarding-model", async importOriginal => ({
  ...await importOriginal<typeof import("./investor-onboarding-model")>(),
  determineOnboardingRequirements: () => fixture.requirements.map(r => ({ ...r })),
}));
vi.mock("@/lib/prepared-investor.server", () => ({ loadProvenanceMany: async () => new Map() }));
vi.mock("@/lib/prior-subscription.server", () => ({ latestPriors: async () => new Map() }));
vi.mock("@/lib/prior-signed-documents.server", () => ({ outsideSubscriptionStates: async () => new Map() }));
vi.mock("@/lib/questionnaire-completion.server", () => ({ loadCompletionQuestions: async () => new Map() }));
vi.mock("@/lib/onboarding-compliance.server", () => ({
  readIn: async (ids: unknown[], read: (ids: unknown[]) => PromiseLike<{ data: Array<Record<string, unknown>> }>) =>
    ids.filter(Boolean).length ? (await read(ids.filter(Boolean))).data : [],
  groupBy: (rows: Array<Record<string, unknown>>, key: string) => {
    const grouped = new Map<string, Array<Record<string, unknown>>>();
    for (const row of rows) grouped.set(String(row[key]), [...(grouped.get(String(row[key])) ?? []), row]);
    return grouped;
  },
  loadStage2Inputs: async () => ({}),
  resolveStage2: async () => null,
}));

function query(table: string) {
  const rows = fixture.tables[table] ?? (fixture.tables[table] = []);
  const filters: Array<(row: Record<string, unknown>) => boolean> = [];
  let update: Record<string, unknown> | null = null;
  const result = () => {
    const selected = rows.filter(row => filters.every(filter => filter(row)));
    if (update) selected.forEach(row => Object.assign(row, update));
    return { data: selected, error: null };
  };
  const q = {
    select: (_columns?: string) => q,
    eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return q; },
    is: (key: string, value: unknown) => { filters.push(row => (row[key] ?? null) === value); return q; },
    in: (key: string, values: unknown[]) => { filters.push(row => values.includes(row[key])); return q; },
    order: (_key: string, _options?: unknown) => q,
    limit: (_count: number) => q,
    update: (value: Record<string, unknown>) => { update = value; return q; },
    insert: (value: Record<string, unknown> | Array<Record<string, unknown>>) => {
      const inserted = (Array.isArray(value) ? value : [value]).map(row => ({ id: `saved-${table}-${rows.length}`, ...row }));
      rows.push(...inserted);
      filters.push(row => inserted.includes(row as typeof inserted[number]));
      return q;
    },
    maybeSingle: async () => ({ ...result(), data: result().data[0] ?? null }),
    single: async () => ({ ...result(), data: result().data[0] ?? null }),
    then: <T>(resolve: (value: ReturnType<typeof result>) => T) => Promise.resolve(resolve(result())),
  };
  return q;
}

import { closeInvestment, reviewDetail } from "./investor-onboarding.server";

function investment() {
  const row = fixture.tables['investor_onboardings']?.[0];
  if (!row) throw new Error("Missing fictional investment");
  return row;
}

beforeEach(() => {
  fixture.drive.mockClear();
  fixture.requirements = [{ key: "signature", label: "Subscription signature", state: "valid", reason: "Signed" }];
  fixture.tables = {
    user_roles: [{ user_id: "staff", role: "admin" }],
    fund_managers: [{ user_id: "manager", offering_id: "fund" }],
    investor_onboardings: [{ id: "investment", offering_id: "fund", investor_user_id: "investor", investment_profile_id: "profile",
      stage: "funded", funding_status: "funded", funded_amount_cents: 10_000_000, commitment_amount_cents: 10_000_000,
      accepted_amount_cents: null, accepted_at: null, approved_to_fund_at: null, removed_at: null, position_id: null }],
    offerings: [{ id: "fund", min_investment_cents: 0 }],
    investment_profiles: [{ id: "profile", profile_type: "individual", display_label: "Fictional Investor" }],
    document_signature_signers: [{ signer_user_id: null, status: "signed", role_key: "fund_manager" }],
  };
});

describe("explicit authorized admission save", () => {
  it("admits an email-only countersigned investment as the manager, then reads it back without duplicate events", async () => {
    expect((await reviewDetail("manager", "investment")).canAdmit).toBe(true);
    expect(await closeInvestment("manager", { onboardingId: "investment" })).toMatchObject({ closed: true });
    const readback = await reviewDetail("manager", "investment");
    expect(readback.onboarding).toMatchObject({ stage: "closed", accepted_by: "manager", accepted_amount_cents: 10_000_000, closed_by: "manager" });
    expect(fixture.tables['commitment_events']?.map(row => [row['event_type'], row['amount_cents']])).toEqual([["original_commitment", 10_000_000], ["contribution", 10_000_000]]);
    await closeInvestment("manager", { onboardingId: "investment" });
    expect(fixture.tables['investor_onboarding_events']?.filter(row => row['event'] === "subscription_accepted")).toHaveLength(1);
    expect(fixture.tables['commitment_events']).toHaveLength(2);
  });
  it("admits investor-only documents without inventing a fund signature", async () => {
    fixture.tables['document_signature_signers'] = [];
    await closeInvestment("manager", { onboardingId: "investment" });
    expect(investment()['stage']).toBe("closed");
    expect(fixture.tables['document_signature_signers']).toEqual([]);
    expect(investment()['acceptance_capacity']).toBe("Fund manager admission confirmation");
  });
  it("lets authorized staff finish admission after a non-manager signatory signed", async () => {
    fixture.tables['document_signature_signers'] = [{ signer_user_id: "signatory", status: "signed" }];
    await closeInvestment("staff", { onboardingId: "investment" });
    expect(investment()['accepted_by']).toBe("staff");
    expect(investment()['stage']).toBe("closed");
  });
  it("refuses a signatory who is not the exact-fund manager", async () => {
    await expect(closeInvestment("signatory", { onboardingId: "investment" })).rejects.toThrow("Forbidden:");
    expect(investment()['accepted_at']).toBeNull();
  });
  it("refuses the manager's own investment", async () => {
    investment()['investor_user_id'] = "manager";
    await expect(closeInvestment("manager", { onboardingId: "investment" })).rejects.toThrow("Another authorized reviewer");
    expect(investment()['accepted_at']).toBeNull();
  });
  it("refuses the staff member's own investment", async () => {
    investment()['investor_user_id'] = "staff";
    await expect(closeInvestment("staff", { onboardingId: "investment" })).rejects.toThrow("Another authorized reviewer");
    expect(investment()['accepted_at']).toBeNull();
  });
  it("refuses a removed investment without changing its acceptance", async () => {
    investment()['removed_at'] = "2026-12-11";
    expect((await reviewDetail("manager", "investment")).canAdmit).toBe(false);
    await expect(closeInvestment("manager", { onboardingId: "investment" })).rejects.toThrow("removed");
    expect(investment()['accepted_at']).toBeNull();
  });
  it("rechecks a newly pending required countersignature before recording any acceptance", async () => {
    expect((await reviewDetail("manager", "investment")).canAdmit).toBe(true);
    fixture.requirements[0] = { key: "signature", label: "Subscription signature", state: "missing", reason: "Awaiting fund signature", awaitingCountersign: true };
    await expect(closeInvestment("manager", { onboardingId: "investment" })).rejects.toThrow("Subscription signature");
    expect(investment()['accepted_at']).toBeNull();
    expect(fixture.tables['investor_positions'] ?? []).toEqual([]);
  });
});