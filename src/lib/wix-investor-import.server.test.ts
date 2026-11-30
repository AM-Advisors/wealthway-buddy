import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, any>[]>, denied: false, failEvents: false, failCreate: false }));
const create = vi.hoisted(() => vi.fn());
vi.mock("@/lib/investor-onboarding.server", () => ({ assertStaff: async () => { if (state.denied) throw new Error("Forbidden"); } }));
vi.mock("@/lib/person-resolution.server", async (original) => ({ ...(await original<typeof import("@/lib/person-resolution.server")>()), withPersonCreationLock: async (_s: unknown, fn: () => unknown) => fn() }));
vi.mock("@/lib/investor-record.server", () => ({ createInvestor: create }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from(table: string) {
    let rows = [...(state.tables[table] ?? [])]; let single = false; let limit = Infinity; let error: unknown = null;
    const q = {
      select: (_s: string) => q,
      eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q; },
      is: (k: string, v: unknown) => { rows = rows.filter((r) => (r[k] ?? null) === v); return q; },
      in: (k: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[k])); return q; },
      ilike: (k: string, value: unknown) => { rows = rows.filter((r) => String(r[k] ?? "").toLowerCase() === String(value).toLowerCase()); return q; },
      not: (k: string, operator: string, value: unknown) => { if (operator === "is") rows = rows.filter((r) => (r[k] ?? null) !== value); return q; },
      contains: (k: string, values: Record<string, unknown>) => { rows = rows.filter((r) => Object.entries(values).every(([key, value]) => r[k]?.[key] === value)); return q; },
      order: (_s: string, _opts?: unknown) => q,
      limit: (n: number) => { limit = n; return q; },
      maybeSingle: () => { single = true; return q; },
      insert: (row: Record<string, unknown>) => {
        if (state.failEvents && table === "investor_onboarding_events") error = { message: "unavailable" };
        else { const target = state.tables[table] ?? []; target.push(row); state.tables[table] = target; }
        rows = []; return q;
      },
      then: (resolve: (r: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve({ data: single ? rows[0] ?? null : rows.slice(0, limit), error }).then(resolve, reject),
    };
    return q;
  },
} }));
import { importInvestor, previewInvestorImport } from "./wix-investor-import.server";
import { approveRequest } from "./migration-requests.server";
const input = { wixFundId: "wix-clear", offeringId: "existing-clear" };
beforeEach(() => {
  state.denied = false; state.failEvents = false; state.failCreate = false;
  state.tables = {
    wix_staging_associations: [{ kind: "fund", wix_id: "wix-clear", offering_id: "existing-clear", wix_fund_id: null, created_at: "2026-01-01" }],
    offerings: [{ id: "existing-clear", name: "Fictional Clearmatrix", consolidated_into: null }],
    wix_investment_staging: Array.from({ length: 34 }, (_, n) => ({ wix_id: `source-${n}`, wix_fund_id: "wix-clear", full_name: `Taylor Example${n}`, entity_name: null, email: `example${n}@example.com`, committed_cents: 1000000, received_cents: 900000,
      details: { firstName: "Taylor", lastName: `Example${n}`, investorsPhone: "202-555-0123", taxId: "123456789" } })),
    investor_onboarding_events: [], investor_onboardings: [],
  };
  create.mockReset();
  create.mockImplementation(async (_actor, draft) => {
    if (state.failCreate) throw new Error("Possible existing person, review required");
    const id = `onboarding-${create.mock.calls.length}`;
    state.tables["investor_onboardings"]?.push({ id, offering_id: draft.offeringId });
    return { onboardingId: id };
  });
});
describe("authorized linked-fund import handlers, fictional backend only", () => {
  it("returns all source file names without exposing delivery URLs or changing records", async () => {
    const row = state.tables["wix_investment_staging"]?.[0];
    if (!row) throw new Error("Missing fictional investor fixture");
    row["details"]["signedFundDocuments"] = [
      "wix:document://v1/ugd/subscription.pdf/Taylor_Subscription.pdf",
      "wix:document://v1/ugd/letter.pdf/Taylor_Side_Letter.pdf",
    ];
    const before = JSON.stringify(state.tables);
    const plan = await previewInvestorImport("staff", input);
    expect(plan.rows[0]?.signedFileNames).toEqual(["Taylor_Subscription.pdf", "Taylor_Side_Letter.pdf"]);
    expect(plan.rows[0]?.signedDocs).toBe(2);
    expect(plan.rows[1]?.signedFileNames).toEqual([]);
    expect(JSON.stringify(plan)).not.toContain("static.wixstatic.com");
    expect(JSON.stringify(state.tables)).toBe(before);
    expect(create).not.toHaveBeenCalled();
  });
  it("previews and creates all 34 in the existing fund, with phones and no tax IDs", async () => {
    const plan = await previewInvestorImport("staff", input);
    expect(plan.rows).toHaveLength(34);
    for (const row of plan.rows) await importInvestor("staff", { ...input, wixId: row.wixId });
    expect(create).toHaveBeenCalledTimes(34);
    for (const [, draft] of create.mock.calls) {
      expect(draft.offeringId).toBe("existing-clear");
      expect(draft.person.phone).toBe("2025550123");
      expect(draft).not.toHaveProperty("taxId");
    }
    expect(state.tables["investor_onboardings"]).toHaveLength(34);
    expect((await previewInvestorImport("staff", input)).rows.every((r) => r.imported)).toBe(true);
  });
  it("loads both emails on a new canonical person", async () => {
    const row = state.tables["wix_investment_staging"]?.[0];
    if (!row) throw new Error("Missing fictional investor fixture");
    row["email"] = "Example0@Example.com, second0@example.com";
    await importInvestor("staff", { ...input, wixId: "source-0" });
    expect(create.mock.calls[0]?.[1].person).toMatchObject({ email: "example0@example.com", secondaryEmail: "second0@example.com" });
    expect((await previewInvestorImport("staff", input)).rows[0]).toMatchObject({ email: "example0@example.com", secondaryEmail: "second0@example.com" });
  });
  it("reuses an exact existing person and matching investing profile", async () => {
    state.tables["persons"] = [{ id: "person-existing", email: "example1@example.com", secondary_email: null, legal_first_name: "Taylor", legal_last_name: "Example1", user_id: null }];
    state.tables["investment_profiles"] = [{ id: "profile-existing", person_id: "person-existing", legal_name: "Taylor Example1", profile_type: "individual" }];
    const row = state.tables["wix_investment_staging"]?.[1];
    if (!row) throw new Error("Missing fictional investor fixture");
    row["email"] = "example1@example.com; copy1@example.com";
    await importInvestor("staff", { ...input, wixId: "source-1" });
    expect(create.mock.calls[0]?.[1]).toMatchObject({ personId: "person-existing", profileId: "profile-existing" });
    expect(create.mock.calls[0]?.[1].person.secondaryEmail).toBe("copy1@example.com");
    expect(state.tables["investor_onboarding_events"]?.[0]?.["detail"]).toMatchObject({ existingPersonReused: true, existingProfileReused: true });
  });
  it("stops ambiguous existing-person matches instead of guessing", async () => {
    state.tables["persons"] = [
      { id: "person-a", email: "example2@example.com", secondary_email: null, legal_first_name: "Taylor", legal_last_name: "Example2", user_id: null },
      { id: "person-b", email: "other@example.com", secondary_email: "example2@example.com", legal_first_name: "Taylor", legal_last_name: "Example2", user_id: null },
    ];
    await expect(importInvestor("staff", { ...input, wixId: "source-2" })).rejects.toThrow(/Review the existing investor matches/);
    expect(create).not.toHaveBeenCalled();
  });
  it("joint row leaves the co-owner's existing email with her and creates the first person separately", async () => {
    state.tables["persons"] = [{ id: "jill", email: "jill@example.com", secondary_email: null, legal_first_name: "Jill", legal_last_name: "Example3", user_id: null }];
    const row = state.tables["wix_investment_staging"]?.[3];
    if (!row) throw new Error("Missing fictional investor fixture");
    row["email"] = "jill@example.com, kyle@example.com";
    row["details"] = { ...(row["details"] ?? {}), firstName: "Kyle, Jill", lastName: "Example3" };
    await importInvestor("staff", { ...input, wixId: "source-3" });
    const arg = create.mock.calls[0]?.[1];
    expect(arg.personId).toBeNull();
    expect(arg.person.email).toBe("kyle@example.com");
    expect(arg.person.secondaryEmail).toBeUndefined();
    expect(arg.profile.type).toBe("joint");
  });
  it("repeat import returns the original onboarding without another creation", async () => {
    const first = await importInvestor("staff", { ...input, wixId: "source-0" });
    const again = await importInvestor("staff", { ...input, wixId: "source-0" });
    expect(again).toMatchObject({ onboardingId: first.onboardingId, alreadyImported: true });
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("records received amounts only as unconfirmed source evidence", async () => {
    await importInvestor("staff", { ...input, wixId: "source-0" });
    expect(state.tables["investor_onboarding_events"]?.[0]?.["detail"]).toEqual({ wixId: "source-0", wixFundId: "wix-clear", commitmentCents: 1000000, receivedCents: 900000, historicalReviewRequired: true });
    expect(state.tables["prior_subscriptions"]).toBeUndefined();
    expect(state.tables["fund_invitations"]).toBeUndefined();
  });
  it("rejects nonstaff before any investor write", async () => {
    state.denied = true;
    await expect(importInvestor("viewer", { ...input, wixId: "source-0" })).rejects.toThrow("Forbidden");
    expect(create).not.toHaveBeenCalled();
  });
  it("rechecks the confirmed target instead of using a stale preview", async () => {
    await expect(importInvestor("staff", { ...input, offeringId: "other-fund", wixId: "source-0" })).rejects.toThrow(/connection changed/);
    expect(create).not.toHaveBeenCalled();
  });
  it("honors investor reassignment and blocks the old fund", async () => {
    state.tables["wix_staging_associations"]?.push({ kind: "investment", wix_id: "source-0", wix_fund_id: "other-wix", offering_id: null, created_at: "2026-02-01" });
    expect((await previewInvestorImport("staff", input)).rows).toHaveLength(33);
    await expect(importInvestor("staff", { ...input, wixId: "source-0" })).rejects.toThrow(/no longer assigned/);
    expect(create).not.toHaveBeenCalled();
  });
  it("does not bypass canonical possible-person review", async () => {
    state.failCreate = true;
    await expect(importInvestor("staff", { ...input, wixId: "source-0" })).rejects.toThrow(/review required/);
    expect(state.tables["investor_onboarding_events"]).toHaveLength(0);
  });
  it("reports a partial save rather than claiming successful receipt", async () => {
    state.failEvents = true;
    await expect(importInvestor("staff", { ...input, wixId: "source-0" })).rejects.toThrow(/investor was saved/);
    expect(state.tables["investor_onboarding_events"]).toHaveLength(0);
  });
  it("old pending migration cannot create a duplicate of the connected fund", async () => {
    state.tables["fund_migration_requests"] = [{ id: "pending-request", source: "wix", source_ref: "wix-clear", fund_name: "Fictional Clearmatrix", status: "pending", requested_by: "different-staff" }];
    state.tables["wix_fund_staging"] = [{ wix_id: "wix-clear", name: "Fictional Clearmatrix", details: {} }];
    await expect(approveRequest("reviewer", { id: "pending-request" })).rejects.toThrow(/already connected/);
    expect(state.tables["offerings"]).toHaveLength(1);
    expect(create).not.toHaveBeenCalled();
  });
});