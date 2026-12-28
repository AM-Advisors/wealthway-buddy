import { beforeEach, describe, expect, it, vi } from "vitest";

// Every record and save is fictional; this exercises the real save handler without network calls.
const state = vi.hoisted(() => ({
  authorized: true,
  profileId: "profile",
  writes: [] as Array<{ table: string; row: Record<string, unknown> }>,
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: query } }));
vi.mock("@/lib/investor-onboarding.server", () => ({
  onboardingActor: async (userId: string) => ({ userId, isStaff: false, managedOfferingIds: state.authorized ? ["fund"] : [] }),
}));
vi.mock("@/lib/fund-access.server", () => ({
  fundAccessDb: async () => ({}),
  fundMembershipAllows: async (_db: unknown, userId: string, fundId: string) => state.authorized && userId === "manager" && fundId === "fund",
}));

function query(table: string) {
  let rows: Array<Record<string, unknown>> = table === "investor_onboardings"
    ? [{ id: "onboarding", offering_id: "fund", investor_user_id: null, investment_profile_id: state.profileId || null, removed_at: null, merged_into_onboarding_id: null }]
    : [];
  const q: any = {
    select: () => q,
    eq: (key: string, value: unknown) => { rows = rows.filter(row => row[key] === value); return q; },
    is: (key: string, value: unknown) => { rows = rows.filter(row => row[key] === value); return q; },
    order: () => q,
    limit: () => q,
    insert: (row: Record<string, unknown>) => {
      state.writes.push({ table, row });
      rows = [{ ...row, id: `${table}-new` }];
      return q;
    },
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    single: async () => ({ data: rows[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(resolve({ data: rows, error: null })),
  };
  return q;
}

import { requestPaymentInstruction } from "./distributions.server";

const input = {
  onboardingId: "onboarding", offeringId: "fund",
  destination: { method: "wire", beneficiaryName: "Fictional Investor", bankName: "Fictional Bank", accountNumber: "1234567890", routingNumber: "123456789", country: "US", currency: "USD" },
};
beforeEach(() => { state.authorized = true; state.profileId = "profile"; state.writes = []; });

describe("manager distribution bank entry before investor login", () => {
  it("saves to the exact investing profile and fund without an investor account, pending verification", async () => {
    const result = await requestPaymentInstruction("manager", input);
    expect(result.enteredForInvestor).toBe(true);
    expect(state.writes.find(w => w.table === "investor_payment_instructions")?.row).toMatchObject({
      investor_user_id: null, investment_profile_id: "profile", offering_id: "fund", created_by: "manager",
      status: "pending_verification", verification_status: "unverified",
    });
    expect(state.writes.find(w => w.table === "payment_instruction_changes")?.row).toMatchObject({ investor_user_id: null, investment_profile_id: "profile", status: "requested" });
    expect(state.writes.find(w => w.table === "distribution_events")?.row).toMatchObject({ detail: { enteredByManager: true, investorHasAccount: false } });
    expect(JSON.stringify(result)).not.toContain(input.destination.accountNumber);
    expect(state.writes.map(w => w.table)).toEqual(["investor_payment_instructions", "payment_instruction_changes", "distribution_events"]);
  });
  it("refuses someone without exact-fund manager authority before any save", async () => {
    state.authorized = false;
    await expect(requestPaymentInstruction("manager", input)).rejects.toThrow("you can only enter payment details for investors in a fund you manage");
    expect(state.writes).toEqual([]);
  });
  it("refuses an unlinked investing profile rather than saving under the manager's account", async () => {
    state.profileId = "";
    await expect(requestPaymentInstruction("manager", input)).rejects.toThrow("no investing profile yet");
    expect(state.writes).toEqual([]);
  });
});