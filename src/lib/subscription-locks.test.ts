import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ personStatus: "approved", verifiedName: null as string | null, personSelect: "" }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from: (table: string) => {
    let single = false;
    const query = {
      select: (columns: string) => { if (table === "persons") state.personSelect = columns; return query; },
      eq: () => query, neq: () => query, is: () => query, not: () => query, order: () => query, limit: () => query,
      maybeSingle: () => { single = true; return query; },
      then: (resolve: (value: unknown) => unknown) => {
        const rows: Record<string, unknown>[] = table === "persons" ? [{ id: "person", kyc_status: state.personSelect.includes("kyc_status") ? state.personStatus : undefined, email: "casey@example.com", phone: "555-0100" }]
          : table === "investment_profiles" ? [{ profile_type: "individual", legal_name: "Casey Jordan Example", country: "US" }]
          : table === "profiles" ? [{ email: "different-login@example.com" }]
          : table === "account_identity_checks" ? [{ review_details: { idDocument: null }, decision_summary: {} }] : [];
        return Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null }).then(resolve);
      },
    };
    return query;
  },
} }));
vi.mock("@/lib/person-identity.server", () => ({ personPrefillFacts: async () => state.verifiedName ? { fullName: state.verifiedName, documentCountry: "US" } : null }));

import { subscriptionLocks } from "./investor-onboarding.server";
import { applyLocked } from "./subscription-prefill";

describe("subscriber locks from exact investment records", () => {
  beforeEach(() => { state.personStatus = "approved"; state.verifiedName = null; state.personSelect = ""; });
  const row = { id: "investment", person_id: "person", investor_user_id: "login", investment_profile_id: "party", requested_amount_cents: 2_500_000 };
  const questions = [{ key: "name_of_subscriber", type: "text" as const, label: "Name of Subscriber", required: true }];
  it("fills the locked field and save payload when an approved older account check has no ID text", async () => {
    const result = await subscriptionLocks(row, questions);
    expect(result.locked["name_of_subscriber"]).toBe("Casey Jordan Example");
    expect(result.questions[0]).toMatchObject({ locked: true });
    expect(applyLocked({}, result.locked, questions.map((q) => q.key))["name_of_subscriber"]).toBe("Casey Jordan Example");
  });
  it("does not fill from the selected profile before the person's approval", async () => {
    state.personStatus = "pending";
    expect((await subscriptionLocks(row, questions)).locked["name_of_subscriber"]).toBeNull();
  });
  it("keeps the extracted verified name authoritative when present", async () => {
    state.verifiedName = "Casey Verified Example";
    expect((await subscriptionLocks(row, questions)).locked["name_of_subscriber"]).toBe("Casey Verified Example");
  });
});