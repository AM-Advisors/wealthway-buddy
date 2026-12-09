import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>,
  updates: [] as Array<{ table: string; value: Record<string, any> }>,
  fetchDecision: vi.fn(),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const filters: Array<(row: any) => boolean> = [];
      let one = false;
      let update: Record<string, any> | null = null;
      const query: any = {
        select: () => query,
        eq: (key: string, value: any) => { filters.push((row) => row[key] === value); return query; },
        maybeSingle: () => { one = true; return query; },
        update: (value: Record<string, any>) => { update = value; return query; },
        then: (resolve: (value: unknown) => unknown) => {
          const rows = (state.tables[table] ?? []).filter((row) => filters.every((filter) => filter(row)));
          if (update) {
            state.updates.push({ table, value: update });
            for (const row of rows) Object.assign(row, update);
          }
          return Promise.resolve({ data: one ? rows[0] ?? null : rows, error: null }).then(resolve);
        },
      };
      return query;
    },
  },
}));

vi.mock("@/lib/kyc-verification.server", () => ({
  fetchSessionDecision: state.fetchDecision,
}));

import { refreshAccountCheckDetails } from "@/lib/account-kyc.server";

const completedDecision = () => ({
  session_id: "session-1",
  status: "Approved",
  id_verifications: [{
    status: "Approved",
    document_type: "Driver's License",
    document_number: "D1234567",
    full_name: "Casey Jordan Example",
    date_of_birth: "1980-04-05",
    expiration_date: "2032-01-01",
    issuing_state: "USA",
    warnings: [],
  }],
  liveness_checks: [{ status: "Approved", score: 99.91, warnings: [] }],
  face_matches: [{ status: "Approved", score: 96.72, warnings: [] }],
  aml_screenings: [{ status: "Approved", total_hits: 0, hits: [], warnings: [] }],
});

beforeEach(() => {
  state.updates = [];
  state.fetchDecision.mockReset();
  state.fetchDecision.mockResolvedValue(completedDecision());
  state.tables = {
    user_roles: [{ user_id: "staff-1", role: "operations" }],
    account_identity_checks: [{
      id: "check-1",
      user_id: "person-1",
      session_id: "session-1",
      status: "approved",
      decided_by: "staff-2",
      decided_at: "2026-12-08T21:58:00.000Z",
      decision_note: "Reviewed and approved",
      decision_summary: { document: {}, liveness: "not_started", faceMatch: "not_started" },
    }],
  };
});

describe("single identity review refresh", () => {
  it("updates list-format evidence without changing the recorded approval", async () => {
    await expect(refreshAccountCheckDetails("staff-1", "check-1")).resolves.toEqual({ ok: true });

    const check = state.tables["account_identity_checks"]?.[0];
    expect(check).toMatchObject({
      status: "approved",
      decided_by: "staff-2",
      decided_at: "2026-12-08T21:58:00.000Z",
      decision_note: "Reviewed and approved",
    });
    expect(check?.decision_summary).toMatchObject({
      document: { type: "Driver's License", country: "USA", last4: "4567" },
      liveness: "approved",
      faceMatch: "approved",
      aml: { status: "approved", hits: 0 },
    });
    expect(check?.review_details?.liveness).toMatchObject({ status: "pass", score: 99.91 });
    expect(check?.review_details?.faceMatch).toMatchObject({ status: "pass", score: 96.72 });
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]?.value).not.toHaveProperty("status");
    expect(state.updates[0]?.value).not.toHaveProperty("decided_by");
  });

  it("requires an authorized reviewer", async () => {
    state.tables["user_roles"] = [];
    await expect(refreshAccountCheckDetails("staff-1", "check-1")).rejects.toThrow("Only Harmonious compliance");
    expect(state.updates).toHaveLength(0);
  });

  it("refuses a result from another verification session", async () => {
    state.fetchDecision.mockResolvedValue({ ...completedDecision(), session_id: "another-session" });
    await expect(refreshAccountCheckDetails("staff-1", "check-1")).rejects.toThrow("could not be matched");
    expect(state.updates).toHaveLength(0);
  });
});
