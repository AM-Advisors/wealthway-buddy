// @ts-nocheck - in-memory service-role fake; authorization behavior is under test.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkBelongsToInvestor, managerDecisionNoteError } from "@/lib/manager-verification-model";

const FUND_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FUND_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ONB_A = "11111111-1111-4111-8111-111111111111";
const ONB_B = "22222222-2222-4222-8222-222222222222";
const CHECK_A = "33333333-3333-4333-8333-333333333333";
const CHECK_B = "44444444-4444-4444-8444-444444444444";
const MANAGER_A = "manager-a";
const MANAGER_B = "manager-b";
const INVESTOR_A = "investor-a";
const INVESTOR_B = "investor-b";
const PERSON_A = "55555555-5555-4555-8555-555555555555";
const PERSON_B = "66666666-6666-4666-8666-666666666666";

const tables: Record<string, any[]> = {};
function query(table: string) {
  let rows = [...(tables[table] ?? [])];
  const api: any = {
    select: () => api,
    eq: (key: string, value: unknown) => { rows = rows.filter((r) => r[key] === value); return api; },
    or: (expression: string) => {
      const clauses = expression.split(",").map((part) => {
        const [key, op, ...rest] = part.split(".");
        if (op !== "eq") throw new Error(`Unsupported test operator: ${op}`);
        return (r: any) => r[key] === rest.join(".");
      });
      rows = rows.filter((r) => clauses.some((matches) => matches(r)));
      return api;
    },
    order: () => api,
    limit: (n: number) => { rows = rows.slice(0, n); return api; },
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (resolve: any, reject: any) => Promise.resolve({ data: rows, error: null }).then(resolve, reject),
  };
  return api;
}
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (table: string) => query(table) } }));

import { assertManagerVerificationCheck, managerInvestorChecks } from "@/lib/manager-verification-access.server";
import { decideAccountCheck } from "@/lib/account-kyc.server";

beforeEach(() => {
  for (const key of Object.keys(tables)) delete tables[key];
  tables.user_roles = [{ user_id: MANAGER_A, role: "fund_manager" }, { user_id: MANAGER_B, role: "fund_manager" }];
  tables.fund_managers = [{ user_id: MANAGER_A, offering_id: FUND_A }, { user_id: MANAGER_B, offering_id: FUND_B }];
  tables.investor_onboardings = [
    { id: ONB_A, offering_id: FUND_A, person_id: PERSON_A, investor_user_id: INVESTOR_A, application_id: null, removed_at: null },
    { id: ONB_B, offering_id: FUND_B, person_id: PERSON_B, investor_user_id: INVESTOR_B, application_id: null, removed_at: null },
  ];
  tables.account_identity_checks = [
    { id: CHECK_A, user_id: INVESTOR_A, person_id: PERSON_A, status: "review", review_details: { idDocument: { fullName: "Casey Example" } }, warnings: [], created_at: "2026-01-01", updated_at: "2026-01-01" },
    { id: CHECK_B, user_id: INVESTOR_B, person_id: PERSON_B, status: "review", review_details: { idDocument: { fullName: "Other Example" } }, warnings: [], created_at: "2026-01-01", updated_at: "2026-01-01" },
  ];
  tables.persons = [
    { id: PERSON_A, legal_first_name: "Casey", legal_last_name: "Example", email: "casey@example.test" },
    { id: PERSON_B, legal_first_name: "Other", legal_last_name: "Example", email: "other@example.test" },
  ];
});

describe("exact-fund manager verification access", () => {
  it("returns the full check for the manager's own fund investor", async () => {
    const { check } = await assertManagerVerificationCheck(MANAGER_A, { fundId: FUND_A, onboardingId: ONB_A }, CHECK_A);
    expect(check.id).toBe(CHECK_A);
    const rows = await managerInvestorChecks(MANAGER_A, { fundId: FUND_A, onboardingId: ONB_A });
    expect(rows.map((r) => r.id)).toEqual([CHECK_A]);
    expect(rows[0].email).toBe("casey@example.test");
  });

  it("refuses a manager of another fund before exposing the check", async () => {
    await expect(assertManagerVerificationCheck(MANAGER_A, { fundId: FUND_B, onboardingId: ONB_B }, CHECK_B)).rejects.toThrow("You don't have access to this Fund.");
  });

  it("refuses a check belonging to a different investor even inside the same fund", async () => {
    tables.account_identity_checks[0]!.person_id = PERSON_B;
    tables.account_identity_checks[0]!.user_id = INVESTOR_B;
    await expect(assertManagerVerificationCheck(MANAGER_A, { fundId: FUND_A, onboardingId: ONB_A }, CHECK_A)).rejects.toThrow("does not belong to this investor");
  });

  it("does not expose another investor's check in the scoped list", async () => {
    tables.investor_onboardings[0]!.person_id = null;
    tables.investor_onboardings[0]!.investor_user_id = INVESTOR_A;
    const rows = await managerInvestorChecks(MANAGER_A, { fundId: FUND_A, onboardingId: ONB_A });
    expect(rows.map((r) => r.id)).toEqual([CHECK_A]);
  });

  it("never lets a manager decide their own identity check", async () => {
    tables.investor_onboardings[0]!.investor_user_id = MANAGER_A;
    tables.account_identity_checks[0]!.user_id = MANAGER_A;
    await expect(decideAccountCheck(MANAGER_A, CHECK_A, "approve", "Reviewed this check", { fundId: FUND_A, onboardingId: ONB_A })).rejects.toThrow("can't decide your own");
  });

  it("requires the manager reason before any decision write", async () => {
    await expect(decideAccountCheck(MANAGER_A, CHECK_A, "approve", "ok", { fundId: FUND_A, onboardingId: ONB_A })).rejects.toThrow("at least 5 characters");
    expect(tables.account_identity_checks[0]!.status).toBe("review");
  });

  it("requires a meaningful manager decision reason", () => {
    expect(managerDecisionNoteError("")).toMatch(/reason/);
    expect(managerDecisionNoteError("ok")).toMatch(/reason/);
    expect(managerDecisionNoteError("Reviewed ID and cleared the unrelated match")).toBeNull();
  });

  it("matches only the investor's person or login", () => {
    expect(checkBelongsToInvestor({ person_id: PERSON_A, investor_user_id: INVESTOR_A }, { user_id: INVESTOR_A, person_id: null })).toBe(true);
    expect(checkBelongsToInvestor({ person_id: PERSON_A, investor_user_id: INVESTOR_A }, { user_id: INVESTOR_B, person_id: PERSON_B })).toBe(false);
  });
});
