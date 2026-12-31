import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>, role: "staff" as "staff" | "manager" | "investor",
  fetchDecision: vi.fn(), reconcile: vi.fn(), notify: vi.fn(), sendEmail: vi.fn(), seq: 0,
}));
const PROFILE = "10000000-0000-4000-8000-000000000001";
const ONBOARDING = "20000000-0000-4000-8000-000000000001";
const FUND = "30000000-0000-4000-8000-000000000001";
const SESSION = "40000000-0000-4000-8000-000000000001";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from(table: string) {
    let rows = [...(state.tables[table] ?? [])];
    let op: "read" | "update" | "insert" = "read"; let patch: any = null; let max = Infinity;
    const run = () => {
      if (op === "insert") {
        const added = (Array.isArray(patch) ? patch : [patch]).map((p) => ({ id: `50000000-0000-4000-8000-${String(++state.seq).padStart(12, "0")}`, created_at: new Date(Date.UTC(2026, 11, 29, 0, 0, state.seq)).toISOString(), updated_at: "t", ...p }));
        (state.tables[table] ??= []).push(...added);
        return { data: added, error: null };
      }
      if (op === "update") rows.forEach((r) => Object.assign(r, patch));
      return { data: rows.slice(0, max), error: null };
    };
    const q: any = {
      select: () => q,
      eq: (k: string, v: any) => { rows = rows.filter((r) => (k === "payload->>session_kind" ? r.payload?.session_kind : r[k]) === v); return q; },
      neq: (k: string, v: any) => { rows = rows.filter((r) => r[k] !== v); return q; },
      in: (k: string, vs: any[]) => { rows = rows.filter((r) => vs.includes(r[k])); return q; },
      is: (k: string, v: any) => { rows = rows.filter((r) => (r[k] ?? null) === v); return q; },
      not: () => q,
      order: (k: string, o: { ascending: boolean } = { ascending: true }) => { rows.sort((a, b) => String(a[k] ?? "").localeCompare(String(b[k] ?? "")) * (o.ascending ? 1 : -1)); return q; },
      limit: (n: number) => { max = n; return q; },
      update: (v: any) => { op = "update"; patch = v; return q; },
      insert: (v: any) => { op = "insert"; patch = v; return q; },
      maybeSingle: async () => { const r = run(); return { data: r.data[0] ?? null, error: null }; },
      single: async () => { const r = run(); return { data: r.data[0] ?? null, error: r.data[0] ? null : { message: "none" } }; },
      then: (resolve: (v: any) => void) => Promise.resolve(run()).then(resolve),
    };
    return q;
  },
} }));
vi.mock("@/lib/investor-onboarding.server", () => ({
  assertOnboardingAccess: async (_u: string, id: string) => {
    if (id !== ONBOARDING) throw new Error("this investment is not yours.");
    return { role: state.role, actor: { userId: "u", isStaff: state.role === "staff" }, row: { id: ONBOARDING, offering_id: FUND, investment_profile_id: PROFILE, person_id: "p1" } };
  },
  reconcileReadinessForSubjects: state.reconcile,
}));
vi.mock("@/lib/didit.server", () => ({ fetchDiditSessionDecision: state.fetchDecision }));
vi.mock("@/lib/ops-slack-notify.server", () => ({ notifyVerificationConfirmation: state.notify }));
vi.mock("@/lib/email-templates/send-email", () => ({ sendTemplateEmail: state.sendEmail }));
vi.mock("@/lib/person-identity.server", () => ({ personIdentityCheck: async () => ({ status: "approved" }) }));

import { applyCompanyCheckNotice, attachCompanyCheck, companyCheckCard, sendFullCompanyCheck } from "./entity-check.server";
import { missingInfo, runAutomaticEntityVerification } from "./prior-verification.server";

const registry = { company_name: "BLAKE EXAMPLE LLC", registration_number: "7654321", data_resolved: true, fetch_status: "resolved" };
const decision = (status: string) => ({ status, session_kind: "business", registry_checks: [{ company: registry, warnings: [] }], aml_screenings: [{ status: "Approved", total_hits: 0, hits: [] }] });

beforeEach(() => {
  state.role = "staff"; state.seq = 0;
  state.fetchDecision.mockReset().mockResolvedValue(null); state.reconcile.mockReset(); state.notify.mockReset(); state.sendEmail.mockReset().mockResolvedValue({ sent: true });
  state.tables = {
    investment_profiles: [{ id: PROFILE, profile_type: "entity", legal_name: "Blake Example LLC", details: { jurisdiction: "Delaware" }, country: "US", tax_id_type: "ein", tax_id_last4: "6789" }],
    entity_verifications: [], entity_check_results: [], investor_onboarding_events: [], account_identity_checks: [], didit_webhook_events: [],
    persons: [{ id: "p1", email: "avery@example.test", legal_first_name: "Avery", legal_last_name: "Example" }],
    investment_profile_relationships: [], offerings: [{ id: FUND, name: "Fablewood Ventures I LP", didit_kyb_workflow_id: null }],
  };
});

describe("who may open the company check", () => {
  it.each(["ira", "retirement_plan"])("does not ask a %s investor for a business check, even with a legacy pending check", async (profileType) => {
    state.tables["investment_profiles"]![0].profile_type = profileType;
    state.tables["entity_verifications"] = [{ id: "ev", profile_id: PROFILE, kyb_status: "review", entity_aml_status: "approved" }];
    expect(await companyCheckCard("u", ONBOARDING)).toEqual({ isCompany: false, isTrust: false });
    expect(await missingInfo("u", ONBOARDING)).toMatchObject({ entity: null, kyb: null, entityAml: null, canDecideEntity: false, kyc: "approved" });
    await expect(runAutomaticEntityVerification("u", ONBOARDING)).rejects.toThrow();
    expect(state.tables["entity_verifications"]![0].kyb_status).toBe("review");
    expect(state.tables["entity_check_results"]).toHaveLength(0);
    expect(state.sendEmail).not.toHaveBeenCalled();
  });
  it("refuses the investor", async () => {
    state.role = "investor";
    await expect(companyCheckCard("u", ONBOARDING)).rejects.toThrow("Only Harmonious or this fund's managers");
  });
  it("refuses an investment outside the manager's fund", async () => {
    state.role = "manager";
    await expect(companyCheckCard("u", "20000000-0000-4000-8000-000000000999")).rejects.toThrow("not yours");
  });
  it("lets the fund's manager read it without the staff-only list", async () => {
    state.role = "manager";
    state.tables["didit_webhook_events"] = [{ session_id: SESSION, status: "In Review", received_at: "2026-10-14", payload: { session_kind: "business" }, company: "Blake Example LLC", hasRegistry: "In Review" }];
    const card = await companyCheckCard("u", ONBOARDING, true);
    expect(card).toMatchObject({ isCompany: true, staff: false, unattached: [] });
  });
  it("omits unconnected checks by default, even for a staff caller on a client screen", async () => {
    state.tables["didit_webhook_events"] = [{ session_id: SESSION, status: "In Review", received_at: "2026-10-14", payload: { session_kind: "business" }, company: "Private company", hasRegistry: "In Review" }];
    const card = await companyCheckCard("u", ONBOARDING);
    expect(card).toMatchObject({ isCompany: true, unattached: [] });
    expect(JSON.stringify(card)).not.toContain("Private company");
  });
});

describe("attaching an earlier check", () => {
  beforeEach(() => { state.tables["didit_webhook_events"] = [{ session_id: SESSION, status: "In Review", received_at: "2026-10-14", webhook_type: "status.updated", payload: { session_kind: "business", _harmonious_full_payload_verified: true, decision: decision("In Review") }, company: "Blake Example LLC", hasRegistry: "In Review" }]; });
  it("is Harmonious only", async () => {
    state.role = "manager";
    await expect(attachCompanyCheck("u", { onboardingId: ONBOARDING, sessionId: SESSION })).rejects.toThrow("Only Harmonious can attach");
    expect(state.tables["entity_check_results"]).toHaveLength(0);
  });
  it("is offered but never attached without the explicit action, and approves nothing when attached", async () => {
    const card = await companyCheckCard("u", ONBOARDING, true);
    expect(card).toMatchObject({ unattached: [{ sessionId: SESSION, sameName: true }] });
    expect(state.tables["entity_check_results"]).toHaveLength(0);
    await attachCompanyCheck("u", { onboardingId: ONBOARDING, sessionId: SESSION });
    expect(state.tables["entity_check_results"]?.[0]).toMatchObject({ method: "attached", status: "in_review", provider_ref: SESSION, profile_id: PROFILE });
    expect(state.tables["entity_verifications"]).toHaveLength(0);
    await expect(attachCompanyCheck("u", { onboardingId: ONBOARDING, sessionId: SESSION })).rejects.toThrow("no longer available");
  });
});

describe("the full company check link", () => {
  it("only goes to someone already listed on the investment", async () => {
    await expect(sendFullCompanyCheck("u", { onboardingId: ONBOARDING, email: "stranger@example.test" })).rejects.toThrow("already listed");
    expect(state.sendEmail).not.toHaveBeenCalled();
    expect(state.tables["entity_check_results"]).toHaveLength(0);
  });
});

describe("a provider notice", () => {
  it("is left alone when the platform did not start the check", async () => {
    expect(await applyCompanyCheckNotice({ sessionId: SESSION, vendorData: null, status: "Approved", decision: decision("Approved") })).toEqual({ matched: false });
  });
  it("lands on the investor, moves the company check to review and never approves it", async () => {
    state.tables["entity_check_results"] = [
      { id: "r-old", profile_id: PROFILE, onboarding_id: ONBOARDING, offering_id: FUND, method: "lookup", status: "resolved", provider_ref: "older", summary: { registry: { legalName: "OLD RECORD" }, parts: ["Registry record"] }, created_at: "2026-12-01" },
      { id: "r-link", profile_id: PROFILE, onboarding_id: ONBOARDING, offering_id: FUND, method: "link", status: "sent", provider_ref: SESSION, summary: {}, created_at: "2026-12-20" },
    ];
    const out = await applyCompanyCheckNotice({ sessionId: SESSION, vendorData: null, status: "Approved", decision: decision("Approved") });
    expect(out).toEqual({ matched: true, status: "finished" });
    const link = state.tables["entity_check_results"]?.find((r) => r.id === "r-link");
    expect(link.summary.registry.legalName).toBe("BLAKE EXAMPLE LLC");
    expect(state.tables["entity_check_results"]?.find((r) => r.id === "r-old")).toMatchObject({ status: "resolved", summary: { registry: { legalName: "OLD RECORD" } } });
    expect(state.tables["entity_verifications"]?.[0]).toMatchObject({ profile_id: PROFILE, kyb_status: "review" });
  });
  it("does not reopen an approved company check or move a finished result backwards", async () => {
    state.tables["entity_verifications"] = [{ id: "ev", profile_id: PROFILE, kyb_status: "approved", updated_at: "t" }];
    state.tables["entity_check_results"] = [{ id: "r-link", profile_id: PROFILE, onboarding_id: ONBOARDING, offering_id: FUND, method: "link", status: "finished", provider_ref: SESSION, summary: {}, created_at: "2026-12-20" }];
    const out = await applyCompanyCheckNotice({ sessionId: SESSION, vendorData: null, status: "In Progress", decision: null });
    expect(out).toEqual({ matched: true, status: "finished" });
    expect(state.tables["entity_verifications"]?.[0]?.kyb_status).toBe("approved");
  });
});
