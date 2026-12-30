// @ts-nocheck - in-memory fakes of the service-role client; runtime behavior is what is under test.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  activityFor, bulkSummary, classifyBulk, committable, createNewBlocker, dbProfileType, entrySourceLabel, maskEmail, parseCsv, planIncoming,
  isPaperworkContactRole, profileNameMismatch, canSaveWithoutEmail, helperEmailBlocker, rankMatches, recordStatus, removalBlocker, sanitizePatch, relatedRoleLabel, validateQuickAdd, validPaperworkContact, managerContactCorrectionAllowed, type PersonCandidate,
} from "@/lib/investor-record-model";

/* ---------------- in-memory fake of the service-role client ---------------- */
type Row = Record<string, any>;
const tables: Record<string, Row[]> = {};
let seq = 0;
function q(name: string) {
  const t = (tables[name] ??= []);
  const filters: ((r: Row) => boolean)[] = [];
  let op: "select" | "update" | "insert" = "select"; let payload: any = null; let lim = Infinity;
  const rows = () => t.filter((r) => filters.every((f) => f(r)));
  const run = () => {
    if (op === "insert") {
      const list = (Array.isArray(payload) ? payload : [payload]).map((p: Row) => ({ id: `id-${++seq}`, created_at: new Date(Date.now() + seq).toISOString(), ...p }));
      if (name === "investor_onboardings") for (const r of list) {
        const dupe = t.some((o) => o.offering_id === r.offering_id && r.investment_profile_id && o.investment_profile_id === r.investment_profile_id && !o.removed_at && !["closed", "declined", "cancelled"].includes(o.stage));
        if (dupe) return { data: null, error: { code: "23505", message: "duplicate" } };
      }
      t.push(...list); return { data: Array.isArray(payload) ? list : list[0], error: null };
    }
    if (op === "update") { const hit = rows(); hit.forEach((r) => Object.assign(r, payload)); return { data: hit, error: null }; }
    return { data: rows().slice(0, lim), error: null };
  };
  const b: any = {
    select: () => b,
    eq: (k: string, v: any) => { filters.push((r) => r[k] === v); return b; },
    ilike: (k: string, v: string) => { filters.push((r) => String(r[k] ?? "").toLowerCase() === String(v).toLowerCase()); return b; },
    is: (k: string, v: any) => { filters.push((r) => (r[k] ?? null) === v); return b; },
    neq: (k: string, v: any) => { filters.push((r) => r[k] != null && r[k] !== v); return b; },
    in: (k: string, v: any[]) => { filters.push((r) => v.includes(r[k])); return b; },
    not: (k: string, opx: string, v: any) => {
      if (opx === "in") { const list = String(v).replace(/[()]/g, "").split(","); filters.push((r) => !list.includes(r[k])); }
      else filters.push((r) => (r[k] ?? null) !== v);
      return b;
    },
    order: () => b, limit: (n: number) => { lim = n; return b; },
    insert: (p: any) => { op = "insert"; payload = p; return b; },
    update: (p: any) => { op = "update"; payload = p; return b; },
    maybeSingle: async () => { const r = run(); return { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: r.error }; },
    single: async () => run(),
    then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
  };
  return b;
}
const authUsers: Record<string, { email: string; email_confirmed_at: string | null }> = {};
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (n: string) => q(n),
    // In-memory Person creation lock (mirrors acquire/release_person_creation_lock).
    rpc: async (fn: string, a: any) => {
      const locks = ((globalThis as any).__personLocks ??= new Map<string, string>());
      if (fn === "acquire_person_creation_lock") { if (locks.has(a._key)) return { data: false, error: null }; locks.set(a._key, a._token); return { data: true, error: null }; }
      if (fn === "release_person_creation_lock") { if (locks.get(a._key) === a._token) locks.delete(a._key); return { data: null, error: null }; }
      if (fn === "merge_persons") {
        const keep = tables["persons"]!.find((p) => p.id === a._keep)!;
        const drop = tables["persons"]!.find((p) => p.id === a._drop)!;
        if (!keep || !drop || keep.merged_into_person_id || drop.merged_into_person_id) return { data: null, error: { message: "invalid merge" } };
        for (const name of ["account_identity_checks", "client_contacts", "investment_profiles", "investor_onboardings"]) {
          for (const row of tables[name] ?? []) if (row.person_id === drop.id) row.person_id = keep.id;
        }
        if (!keep.user_id && drop.user_id) { keep.user_id = drop.user_id; drop.user_id = null; }
        drop.merged_into_person_id = keep.id; drop.merged_at = new Date().toISOString();
        for (const flag of tables["person_duplicate_flags"] ?? []) {
          if ([flag.person_a, flag.person_b].includes(keep.id) && [flag.person_a, flag.person_b].includes(drop.id)) flag.status = "merged";
        }
        (tables["person_merge_events"] ??= []).push({ kept_person_id: keep.id, merged_person_id: drop.id, rule: a._rule });
        return { data: {}, error: null };
      }
      return { data: null, error: null };
    },
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: authUsers[id] ?? null } }) } },
  },
}));

const FUND_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FUND_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const STAFF = "staff", MGR_A = "mgr-a", JANE = "jane-user";
const reconciled: string[] = [];
const createPersonalLink = vi.fn(async () => ({ link: {} }));
const sendPersonalLink = vi.fn(async () => ({ emailSent: true }));
const inviteForAddedEmail = vi.fn(async () => ({ emailSent: true }));
const assignParticipantMock = vi.fn(async () => ({ id: "helper-1", emailSent: true }));
vi.mock("@/lib/onboarding-participants.server", async (orig) => ({ ...(await orig<any>()), assignParticipant: (...args) => assignParticipantMock(...args) }));
vi.mock("@/lib/investor-onboarding.server", () => {
  const actor = async (u: string) => ({ userId: u, isStaff: u === STAFF, managedOfferingIds: u === MGR_A ? [FUND_A] : [] });
  return {
    createPersonalLink: (...args) => createPersonalLink(...args),
    sendPersonalLink: (...args) => sendPersonalLink(...args),
    inviteForAddedEmail: (...args) => inviteForAddedEmail(...args),
    forbid: (m: string) => { throw new Error(`Forbidden: ${m}`); },
    onboardingActor: actor,
    // Adding/inviting: managers/staff only in these fixtures (fund team "Manage investors" is covered in fund-roster-access.test.ts).
    investorDeskActor: async (u: string, offeringId: string) => {
      const a = await actor(u);
      if (a.isStaff || a.managedOfferingIds.includes(offeringId)) return { ...a, viaTeam: false };
      throw new Error("Forbidden: you do not manage that fund.");
    },
    // Roster reads: managers/staff only in these fixtures (team/company viewers are covered in fund-roster-access.test.ts).
    fundRosterViewer: async (u: string, offeringId: string) => {
      const a = await actor(u);
      if (a.isStaff || a.managedOfferingIds.includes(offeringId)) return { actor: a, readOnly: false };
      throw new Error("Forbidden: you do not have access to this fund's investors.");
    },
    launchedOffering: async (id: string) => ({ offering: { id }, setup: {} }),
    reconcileAfter: async (ids: string[]) => { reconciled.push(...ids.filter(Boolean)); },
    // Mirrors the real rule: connect the login's single own person, never guess between several.
    linkPersonIfMissing: async (row: any) => {
      const own = (tables["persons"] ?? []).filter((p) => p.user_id === row.investor_user_id && !p.merged_into_person_id);
      if (row.person_id || !row.investor_user_id || own.length !== 1) return;
      row.person_id = own[0]!.id;
    },
    computeReadinessFor: async () => ({ result: { closeReady: false, nextAction: null, stages: [] } }),
    publishedQuestionnaire: async () => null,
    assertOnboardingAccess: async (u: string, id: string) => {
      const a = await actor(u); const row = tables["investor_onboardings"]!.find((r) => r.id === id);
      if (!row) throw new Error("not found");
      if (a.isStaff) return { actor: a, row, role: "staff" };
      if (row.investor_user_id === u) return { actor: a, row, role: "investor" };
      if (a.managedOfferingIds.includes(row.offering_id)) return { actor: a, row, role: "manager" };
      throw new Error("Forbidden: this investment is not yours.");
    },
  };
});
const srv = () => import("@/lib/investor-record.server");

const jane = (over: Record<string, unknown> = {}) => ({
  offeringId: FUND_A, person: { firstName: "Jane", lastName: "Smith", email: "jane@example.com", addressLine1: "1 Main St" },
  profile: { type: "individual" }, investment: { amountCents: 10_000_000 }, ...over,
});

beforeEach(() => { for (const k of Object.keys(tables)) delete tables[k]; reconciled.length = 0; for (const k of Object.keys(authUsers)) delete authUsers[k]; createPersonalLink.mockClear(); inviteForAddedEmail.mockClear(); assignParticipantMock.mockClear(); sendPersonalLink.mockReset(); sendPersonalLink.mockResolvedValue({ emailSent: true }); });

describe("manager contact correction boundaries", () => {
  it("allows exclusive contact fields after the ordinary edit window", () => {
    expect(managerContactCorrectionAllowed({ field: "email", exclusive: true, hasAccount: false })).toBe(true);
    expect(managerContactCorrectionAllowed({ field: "phone", exclusive: true, hasAccount: true })).toBe(true);
    expect(managerContactCorrectionAllowed({ field: "address_line1", exclusive: true, profile: true })).toBe(true);
  });
  it("does not allow a login email, shared record or protected field", () => {
    expect(managerContactCorrectionAllowed({ field: "email", exclusive: true, hasAccount: true })).toBe(false);
    expect(managerContactCorrectionAllowed({ field: "phone", exclusive: false })).toBe(false);
    expect(managerContactCorrectionAllowed({ field: "legal_name", exclusive: true, profile: true })).toBe(false);
  });
});

describe("interactive manager addition invitations", () => {
  it("creates and sends a personal invitation for the exact saved investment", async () => {
    const r = await (await srv()).createInvestorAndInvite(MGR_A, jane());
    expect(createPersonalLink).toHaveBeenCalledExactlyOnceWith(MGR_A, r.onboardingId);
    expect(sendPersonalLink).toHaveBeenCalledExactlyOnceWith(MGR_A, r.onboardingId);
    expect(r.emailSent).toBe(true);
    expect(tables.investor_onboardings).toHaveLength(1);
  });
  it("reuses the attached pending invitation rather than creating another", async () => {
    tables.fund_invitations = [{ id: "inv-1", offering_id: FUND_A, email: "jane@example.com", invite_role: "investor", status: "pending" }];
    const r = await (await srv()).createInvestorAndInvite(MGR_A, jane());
    expect(createPersonalLink).not.toHaveBeenCalled();
    expect(sendPersonalLink).toHaveBeenCalledExactlyOnceWith(MGR_A, r.onboardingId);
  });
  it("keeps the saved investment when sending fails or is suppressed", async () => {
    sendPersonalLink.mockResolvedValue({ emailSent: false });
    const r = await (await srv()).createInvestorAndInvite(MGR_A, jane());
    expect(r.emailSent).toBe(false);
    expect(tables.investor_onboardings[0].id).toBe(r.onboardingId);
  });
  it("keeps the saved investment when invitation creation throws", async () => {
    createPersonalLink.mockRejectedValueOnce(new Error("unavailable"));
    const r = await (await srv()).createInvestorAndInvite(MGR_A, jane());
    expect(r.emailSent).toBe(false);
    expect(tables.investor_onboardings).toHaveLength(1);
    expect(sendPersonalLink).not.toHaveBeenCalled();
  });
  it("does not send for record-only imports or staff creation", async () => {
    await (await srv()).createInvestor(MGR_A, jane({ source: "bulk" }));
    const r = await (await srv()).createInvestorAndInvite(STAFF, jane({ offeringId: FUND_B, personId: tables.persons[0].id }));
    expect(r.emailSent).toBeNull();
    expect(sendPersonalLink).not.toHaveBeenCalled();
  });
  it("rejects another fund before creating or emailing", async () => {
    await expect((await srv()).createInvestorAndInvite(MGR_A, jane({ offeringId: FUND_B }))).rejects.toThrow(/Forbidden/);
    expect(tables.investor_onboardings ?? []).toHaveLength(0);
    expect(sendPersonalLink).not.toHaveBeenCalled();
  });
});

describe("manual entry", () => {
  it("Operations manually creates an investor without an account, labeled as Harmonious", async () => {
    const r = await (await srv()).createInvestor(STAFF, jane());
    const onb = tables["investor_onboardings"]![0]!;
    expect(onb.investor_user_id).toBeNull();
    expect(onb.person_id).toBe(r.personId);
    expect(onb.entry_source).toBe("harmonious");
    expect(tables["persons"]![0]!.user_id).toBeNull();
    expect(reconciled).toContain(r.onboardingId);
  });
  it("stores a distinct secondary email as copy-only contact information", async () => {
    await (await srv()).createInvestor(STAFF, jane({ person: { firstName: "Jane", lastName: "Smith", email: "jane@example.com", secondaryEmail: "Jane.Copy@Example.com" } }));
    expect(tables["persons"]![0]!.secondary_email).toBe("jane.copy@example.com");
    expect(tables["persons"]![0]!.email).toBe("jane@example.com");
  });
  it("Fund Manager creates for own Fund; changes attributed to the manager", async () => {
    await (await srv()).createInvestor(MGR_A, jane());
    expect(tables["investor_onboardings"]![0]!.entry_source).toBe("fund_manager");
    expect(tables["investor_record_changes"]!.every((c) => c.actor_user_id === MGR_A && c.source === "fund_manager")).toBe(true);
  });
  it("Fund Manager cannot create for an unrelated Fund", async () => {
    await expect((await srv()).createInvestor(MGR_A, jane({ offeringId: FUND_B }))).rejects.toThrow(/Forbidden/);
    expect(tables["persons"] ?? []).toHaveLength(0);
  });
  it("managers cannot set staff-only or sensitive fields", async () => {
    await (await srv()).createInvestor(MGR_A, jane({ person: { firstName: "Jane", lastName: "Smith", email: "jane@example.com", dateOfBirth: "1980-01-01" }, investment: { amountCents: 100, acceptedCents: 999, internalNotes: "x" } }));
    const onb = tables["investor_onboardings"]![0]!;
    expect(onb.accepted_amount_cents).toBeUndefined();
    expect(onb.internal_notes).toBeUndefined();
  });
  it("managers may enter a date of birth (approved; only Harmonious can see it once saved)", async () => {
    await (await srv()).createInvestor(MGR_A, jane({ person: { firstName: "Jane", lastName: "Smith", email: "jane@example.com", dateOfBirth: "1980-01-01" } }));
    expect(tables["persons"]![0]!.date_of_birth).toBe("1980-01-01");
  });
});

describe("duplicates and reuse", () => {
  it("same email requires explicit choice; existing Person is reused", async () => {
    const s = await srv();
    const first = await s.createInvestor(STAFF, jane());
    await expect(s.createInvestor(STAFF, jane({ offeringId: FUND_B }))).rejects.toThrow(/already exists/);
    const again = await s.createInvestor(STAFF, jane({ offeringId: FUND_B, personId: first.personId }));
    expect(again.personId).toBe(first.personId);
    expect(tables["persons"]).toHaveLength(1);
  });
  it("fills only a blank secondary email on an exact existing person", async () => {
    const s = await srv();
    const first = await s.createInvestor(STAFF, jane());
    await s.createInvestor(STAFF, jane({ offeringId: FUND_B, personId: first.personId, person: { firstName: "Jane", lastName: "Smith", email: "jane@example.com", secondaryEmail: "copy@example.com" } }));
    expect(tables["persons"]![0]!.secondary_email).toBe("copy@example.com");
    expect(tables["investor_record_changes"]!.some((c) => c.field === "secondary_email" && c.old_value == null)).toBe(true);
  });
  it("multiple Profiles for one Person remain distinct", async () => {
    const s = await srv();
    const a = await s.createInvestor(STAFF, jane());
    const b = await s.createInvestor(STAFF, jane({ personId: a.personId, profile: { type: "trust", legalName: "Smith Family Trust" } }));
    expect(b.profileId).not.toBe(a.profileId);
    expect(tables["investment_profiles"]!.map((p) => p.profile_type).sort()).toEqual(["individual", "trust"]);
  });
  it("same Profile already in the Fund is refused (no duplicate Investment)", async () => {
    const s = await srv();
    const a = await s.createInvestor(STAFF, jane());
    await expect(s.createInvestor(STAFF, jane({ personId: a.personId, profileId: a.profileId }))).rejects.toThrow(/already in this Fund/);
    expect(tables["investor_onboardings"]).toHaveLength(1);
  });
  it("a pending invitation is linked instead of duplicated", async () => {
    tables["fund_invitations"] = [{ id: "inv-1", offering_id: FUND_A, email: "jane@example.com", invite_role: "investor", status: "pending" }];
    await (await srv()).createInvestor(MGR_A, jane());
    expect(tables["investor_onboardings"]![0]!.invitation_id).toBe("inv-1");
  });
});

describe("claim & confirmation", () => {
  it("manually created investor later continues the same record with prefilled data intact", async () => {
    const s = await srv();
    const r = await s.createInvestor(MGR_A, jane());
    authUsers[JANE] = { email: "Jane@Example.com", email_confirmed_at: "2026-01-01" };
    expect(await s.claimPreparedRecords(JANE)).toEqual({ claimed: true });
    const onb = tables["investor_onboardings"]!.find((o) => o.id === r.onboardingId)!;
    expect(onb.investor_user_id).toBe(JANE);
    expect(onb.requested_amount_cents).toBe(10_000_000);
    expect(tables["investment_profiles"]![0]!.owner_user_id).toBe(JANE);
    expect(tables["investor_onboardings"]).toHaveLength(1);
  });
  it("unverified email never claims", async () => {
    const s = await srv();
    await s.createInvestor(MGR_A, jane());
    authUsers[JANE] = { email: "jane@example.com", email_confirmed_at: null };
    expect((await s.claimPreparedRecords(JANE)).claimed).toBe(false);
  });
  it("ambiguous match goes to Harmonious review instead of merging", async () => {
    const s = await srv();
    await s.createInvestor(MGR_A, jane());
    tables["persons"]!.push({ id: "own", user_id: JANE, email: "jane@example.com" });
    authUsers[JANE] = { email: "jane@example.com", email_confirmed_at: "2026-01-01" };
    const res = await s.claimPreparedRecords(JANE);
    expect(res).toMatchObject({ claimed: false, review: true, reviewOfferingIds: [FUND_A] });
    expect(tables["investor_record_suggestions"]![0]!.field).toBe("account_link");
    // No duplicate: starting again in the same Fund must wait for Harmonious, not create a new investment.
    expect(tables["persons"]!.filter((p: any) => p.user_id === JANE)).toHaveLength(1);
  });
  it("absorbs only the new access shell into one exact-email prepared person", async () => {
    const s = await srv();
    const prepared = await s.createInvestor(MGR_A, jane());
    tables["persons"]!.push({ id: "access-shell", user_id: JANE, email: "Jane@Example.com", legal_first_name: "Jan", legal_last_name: "Smith", entry_source: "access_grant", kyc_status: "review", aml_status: "pending" });
    tables["profiles"] = [{ user_id: JANE, person_id: "access-shell" }];
    tables["account_identity_checks"] = [{ id: "identity-1", person_id: "access-shell", status: "review" }];
    tables["person_duplicate_flags"] = [{ person_a: prepared.personId, person_b: "access-shell", status: "open" }];
    tables["investor_record_suggestions"] = [{ id: "link-review", onboarding_id: prepared.onboardingId, field: "account_link", status: "open", proposed_value: { userId: JANE } }];
    authUsers[JANE] = { email: "jane@example.com", email_confirmed_at: "2026-01-01" };

    expect(await s.claimPreparedRecords(JANE)).toEqual({ claimed: true });
    const original = tables["persons"]!.find((p) => p.id === prepared.personId)!;
    const shell = tables["persons"]!.find((p) => p.id === "access-shell")!;
    expect(original.user_id).toBe(JANE);
    expect(original.legal_first_name).toBe("Jane");
    expect(shell.merged_into_person_id).toBe(prepared.personId);
    expect(tables["profiles"]![0]!.person_id).toBe(prepared.personId);
    expect(tables["account_identity_checks"]![0]!.person_id).toBe(prepared.personId);
    expect(tables["investor_onboardings"]![0]!.investor_user_id).toBe(JANE);
    expect(tables["investment_profiles"]![0]!.owner_user_id).toBe(JANE);
    expect(tables["investor_record_suggestions"]![0]!.status).toBe("accepted");
    expect(tables["person_duplicate_flags"]![0]!.status).toBe("merged");
    expect(tables["person_merge_events"]![0]!.rule).toBe("verified_email_access_shell");
  });
  it("keeps an access shell separate when more than one prepared person matches", async () => {
    const s = await srv();
    await s.createInvestor(MGR_A, jane());
    tables["persons"]!.push(
      { id: "second-prepared", user_id: null, email: "jane@example.com", legal_first_name: "Janet", legal_last_name: "Smith" },
      { id: "access-shell", user_id: JANE, email: "jane@example.com", entry_source: "access_grant" },
    );
    authUsers[JANE] = { email: "jane@example.com", email_confirmed_at: "2026-01-01" };
    expect((await s.claimPreparedRecords(JANE)).review).toBe(true);
    expect(tables["persons"]!.find((p) => p.id === "access-shell")!.merged_into_person_id).toBeUndefined();
    expect((tables["person_merge_events"] ?? []).some((e) => e.merged_person_id === "access-shell")).toBe(false);
  });
  it("does not absorb an access shell after identity approval", async () => {
    const s = await srv();
    await s.createInvestor(MGR_A, jane());
    tables["persons"]!.push({ id: "access-shell", user_id: JANE, email: "jane@example.com", entry_source: "access_grant", kyc_status: "approved", aml_status: "approved" });
    authUsers[JANE] = { email: "jane@example.com", email_confirmed_at: "2026-01-01" };
    expect((await s.claimPreparedRecords(JANE)).review).toBe(true);
    expect(tables["person_merge_events"] ?? []).toHaveLength(0);
  });
  it("investor confirms and corrects only permitted fields; provenance retained", async () => {
    const s = await srv();
    const r = await s.createInvestor(MGR_A, jane());
    authUsers[JANE] = { email: "jane@example.com", email_confirmed_at: "x" };
    await s.claimPreparedRecords(JANE);
    const pre = await s.prefillForInvestor(JANE, r.onboardingId);
    expect(pre.needed).toBe(true);
    expect(pre.fields.find((f: any) => f.key === "requested_amount_cents")?.suppliedBy).toBe("fund_manager");
    await s.confirmInvestorInformation(JANE, { onboardingId: r.onboardingId, corrections: { phone: "555", legal_last_name: "Hacked" } });
    const p = tables["persons"]![0]!;
    expect(p.phone).toBe("555");
    expect(p.legal_last_name).toBe("Smith");
    expect(tables["investor_onboardings"]![0]!.investor_confirmed_at).toBeTruthy();
  });
});

describe("sync, provenance and scope", () => {
  it("trust conversion saves the full investing-party name on only the linked profile", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    const other = await s.createInvestor(STAFF, jane({ personId: r.personId, profile: { type: "trust", legalName: "Other Trust" } }));
    const { changeInvestingAs } = await import("@/lib/onboarding-participants.server");
    await changeInvestingAs(STAFF, { onboardingId: r.onboardingId, type: "trust", legalName: "J GIRARDI K GIRARDI REV TRUST" });
    expect(tables.investment_profiles.find((p) => p.id === r.profileId)).toMatchObject({ profile_type: "trust", legal_name: "J GIRARDI K GIRARDI REV TRUST", display_label: "J GIRARDI K GIRARDI REV TRUST" });
    expect(tables.investment_profiles.find((p) => p.id === other.profileId).legal_name).toBe("Other Trust");
    expect(tables.persons[0].legal_first_name).toBe("Jane");
    expect(reconciled).toContain(r.onboardingId);
  });
  it("trust name corrections synchronize the display without renaming the person", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane({ profile: { type: "trust", legalName: "J Girardi" } }));
    await s.updateInvestorRecord(STAFF, { onboardingId: r.onboardingId, profile: { legalName: "J GIRARDI K GIRARDI REV TRUST" } });
    expect(tables.investment_profiles[0]).toMatchObject({ legal_name: "J GIRARDI K GIRARDI REV TRUST", display_label: "J GIRARDI K GIRARDI REV TRUST" });
    expect(tables.persons[0].legal_first_name).toBe("Jane");
  });
  it("details saved on an investment with no person create and connect that person instead of being dropped", async () => {
    const s = await srv();
    tables["investor_onboardings"] = [{ id: "orphan", offering_id: FUND_A, person_id: null, investor_user_id: null, stage: "started" }];
    tables["persons"] = [];
    const out = await s.updateInvestorRecord(STAFF, { onboardingId: "orphan", person: { firstName: "Jenner", lastName: "Smith", email: "Jenner@Example.com" } });
    const person = tables["persons"]![0]!;
    expect(person).toMatchObject({ legal_first_name: "Jenner", legal_last_name: "Smith", email: "jenner@example.com", user_id: null });
    expect(tables["investor_onboardings"]![0]!.person_id).toBe(person.id);
    expect(out.changed).toBeGreaterThan(0);
    expect(tables["investor_record_changes"]!.some((c) => c.field === "person_id" && c.new_value === person.id)).toBe(true);
    expect(reconciled).toContain("orphan");
  });
  it("a signed-in investor's own record is connected rather than duplicated when staff save details", async () => {
    const s = await srv();
    tables["persons"] = [{ id: "own-person", user_id: JANE, email: "jane@example.com", legal_first_name: null, legal_last_name: null }];
    tables["investor_onboardings"] = [{ id: "orphan", offering_id: FUND_A, person_id: null, investor_user_id: JANE, stage: "started" }];
    await s.updateInvestorRecord(STAFF, { onboardingId: "orphan", person: { firstName: "Jane", lastName: "Smith" } });
    expect(tables["persons"]).toHaveLength(1);
    expect(tables["investor_onboardings"]![0]!.person_id).toBe("own-person");
    expect(tables["persons"]![0]).toMatchObject({ legal_first_name: "Jane", legal_last_name: "Smith" });
  });
  it("a name is required before a missing person is created", async () => {
    const s = await srv();
    tables["investor_onboardings"] = [{ id: "orphan", offering_id: FUND_A, person_id: null, investor_user_id: null, stage: "started" }];
    tables["persons"] = [];
    await expect(s.updateInvestorRecord(STAFF, { onboardingId: "orphan", person: { phone: "+12145550100" } })).rejects.toThrow(/legal first and last name/);
    expect(tables["persons"]).toHaveLength(0);
  });
  it("updates change canonical records once, log old/new, and reconcile readiness", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    reconciled.length = 0;
    await s.updateInvestorRecord(STAFF, { onboardingId: r.onboardingId, person: { lastName: "Jones" }, investment: { amountCents: 12_500_000 } });
    expect(tables["persons"]![0]!.legal_last_name).toBe("Jones");
    const list = await s.fundInvestorRecords(STAFF, FUND_A);
    expect(list.items[0]!.name).toBe("Jane Jones");
    expect(list.items[0]!.amountCents).toBe(12_500_000);
    const ch = tables["investor_record_changes"]!.find((c) => c.field === "requested_amount_cents" && c.old_value === 10_000_000)!;
    expect(ch.new_value).toBe(12_500_000);
    expect(reconciled).toEqual([r.onboardingId]);
  });
  it("a manager updates unsigned unfunded investor-owned details directly", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    Object.assign(tables["persons"]![0]!, { user_id: JANE, entry_source: "investor" });
    const out = await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, person: { addressLine1: "9 Other Rd" } });
    expect(out.suggested).toBe(0);
    expect(tables["persons"]![0]!.address_line1).toBe("9 Other Rd");
    expect(tables["investor_record_changes"].some((c) => c.field === "address_line1" && c.actor_user_id === MGR_A)).toBe(true);
  });
  it("a signature still requires review for non-contact profile and investment changes", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    const out = await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, person: { addressLine1: "9 Other Rd" }, profile: { legalName: "Changed investor" }, investment: { amountCents: 200 } });
    expect(out.suggested).toBe(3);
    expect(out.changed).toBe(1);
    expect(tables["persons"][0].address_line1).toBe("9 Other Rd");
    expect(tables["investor_onboardings"][0].requested_amount_cents).toBe(10_000_000);
  });
  it("a manager directly corrects email, phone and address after signing and funding", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    tables["investor_onboardings"][0].funded_amount_cents = 1;
    const out = await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, person: {
      email: "Jane.New@Example.com", phone: "+1 214-555-0100", addressLine1: "9 Other Rd", addressLine2: "Suite 4", city: "Austin", region: "TX", postalCode: "78701", country: "US",
    } });
    expect(out).toMatchObject({ suggested: 0, changed: 8 });
    expect(tables["persons"][0]).toMatchObject({ email: "jane.new@example.com", phone: "+1 214-555-0100", address_line1: "9 Other Rd", address_line2: "Suite 4", city: "Austin", region: "TX", postal_code: "78701", country: "US" });
    expect(tables["investor_record_changes"].filter((c) => c.actor_user_id === MGR_A && ["email", "phone", "address_line1"].includes(c.field))).toHaveLength(3);
    expect(reconciled).toContain(r.onboardingId);
  });
  it("a signed-in investor's phone and address save directly but an email change stays reviewed", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["persons"][0].user_id = JANE;
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    tables["investor_onboardings"][0].funded_amount_cents = 1;
    const out = await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, person: { email: "new-login@example.com", phone: "+12145550100", addressLine1: "9 Other Rd" } });
    expect(out).toMatchObject({ suggested: 1, changed: 2 });
    expect(tables["persons"][0]).toMatchObject({ email: "jane@example.com", phone: "+12145550100", address_line1: "9 Other Rd" });
    expect(tables["investor_record_suggestions"].some((c) => c.field === "email" && c.proposed_value === "new-login@example.com")).toBe(true);
  });
  it("a manager corrects an investing profile's phone and address after signing without changing its legal name", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane({ profile: { type: "entity", subType: "llc", legalName: "Example Holdings LLC" } }));
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    const out = await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, profile: { legalName: "Changed Name LLC", phone: "+12145550100", addressLine1: "9 Other Rd", city: "Austin" } });
    expect(out).toMatchObject({ suggested: 2, changed: 3 });
    expect(tables["investment_profiles"][0]).toMatchObject({ legal_name: "Example Holdings LLC", phone: "+12145550100", address_line1: "9 Other Rd", city: "Austin" });
  });
  it("a direct email correction cannot take another person or login's address", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["persons"].push({ id: "other-person", email: "taken@example.com", user_id: null, merged_into_person_id: null });
    const historyCount = tables["investor_record_changes"].length;
    await expect(s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, person: { email: "taken@example.com" } })).rejects.toThrow(/Another person or login/);
    expect(tables["persons"][0].email).toBe("jane@example.com");
    expect(tables["investor_record_changes"]).toHaveLength(historyCount);
  });
  it("reported capital sent requires review even before reconciliation", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["investor_onboardings"][0].investor_reports_sent_at = "2026-10-17T22:00:00Z";
    const out = await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, investment: { amountCents: 200 } });
    expect(out.suggested).toBe(1);
    expect(tables["investor_onboardings"][0].requested_amount_cents).toBe(10_000_000);
  });
  it("fund setup stops direct editing when any investor signs", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    const { fundEditWindow } = await import("@/lib/manager-edit-window.server");
    expect(await fundEditWindow(FUND_A)).toBe(true);
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    expect(await fundEditWindow(FUND_A)).toBe(false);
    expect(await fundEditWindow(FUND_B)).toBe(true);
  });
  it("manager cannot overwrite a contact shared with another fund", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["persons"][0].user_id = JANE;
    tables["investor_onboardings"].push({ id: "other", person_id: tables["persons"][0].id, offering_id: FUND_B });
    const phone = await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, person: { phone: "+12145550100" } });
    expect(phone.suggested).toBe(1);
    const address = await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, person: { addressLine1: "9 Other Rd" } });
    expect(address.suggested).toBe(1);
    expect(tables["persons"][0].address_line1).toBe("1 Main St");
  });
  it("Fund Manager cannot see or edit another Fund's investments", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane({ offeringId: FUND_B }));
    await expect(s.fundInvestorRecords(MGR_A, FUND_B)).rejects.toThrow(/Forbidden/);
    await expect(s.investorRecordDetail(MGR_A, r.onboardingId)).rejects.toThrow(/Forbidden/);
    await expect(s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, investment: { amountCents: 1 } })).rejects.toThrow(/Forbidden/);
  });
  it("an exact-fund manager can open their own investor record in the manager workspace", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    const row = tables["investor_onboardings"]?.find((item) => item.id === r.onboardingId);
    if (!row) throw new Error("Missing investment fixture");
    row.investor_user_id = MGR_A;
    const detail = await s.investorRecordDetail(MGR_A, r.onboardingId);
    expect(detail.viewer).toBe("manager");
    expect(detail.actor.isStaff).toBe(false);
    expect(detail.overview.investorUserId).toBeNull();
    expect(row.investor_user_id).toBe(MGR_A);
  });
  it("being the investor does not grant fund-team access", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    const row = tables["investor_onboardings"]?.find((item) => item.id === r.onboardingId);
    if (!row) throw new Error("Missing investment fixture");
    row.investor_user_id = JANE;
    await expect(s.investorRecordDetail(JANE, r.onboardingId)).rejects.toThrow(/Forbidden/);
  });
  it("a manager investing in another fund cannot open that fund's team view", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane({ offeringId: FUND_B }));
    const row = tables["investor_onboardings"]?.find((item) => item.id === r.onboardingId);
    if (!row) throw new Error("Missing investment fixture");
    row.investor_user_id = MGR_A;
    await expect(s.investorRecordDetail(MGR_A, r.onboardingId)).rejects.toThrow(/Forbidden/);
  });
  it("manager detail view hides DOB, tax and internal notes", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane({ person: { firstName: "Jane", lastName: "Smith", email: "jane@example.com", dateOfBirth: "1980-01-01" }, investment: { amountCents: 100, internalNotes: "secret" } }));
    Object.assign(tables["persons"]![0]!, { tax_id_last4: "1234", kyc_status: "pending" });
    const d: any = await s.investorRecordDetail(MGR_A, r.onboardingId);
    expect(d.person.dateOfBirth).toBeUndefined();
    expect(d.person.taxIdOnFile).toBeUndefined();
    expect(d.investment.internalNotes).toBeUndefined();
    expect(JSON.stringify(d)).not.toContain("1234");
    expect(d.person.verificationLabel).toBe("Verification pending");
    expect(d.activity.every((a: any) => a.from === undefined)).toBe(true);
  });
  it("document suggestions never auto-apply; acceptance goes through a reviewer", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    await s.proposeUpdate(STAFF, { onboardingId: r.onboardingId, subjectTable: "investor_onboardings", field: "requested_amount_cents", proposed: 12_500_000, source: "document" });
    expect(tables["investor_onboardings"]![0]!.requested_amount_cents).toBe(10_000_000);
    const sug = tables["investor_record_suggestions"]![0]!;
    await expect(s.resolveSuggestion(MGR_A, { id: sug.id, action: "accept" })).rejects.toThrow(/Forbidden/);
    await s.resolveSuggestion(STAFF, { id: sug.id, action: "accept" });
    expect(tables["investor_onboardings"]![0]!.requested_amount_cents).toBe(12_500_000);
  });
  it("removing an investor preserves the Person, profile and history", async () => {
    const s = await srv();
    const r = await s.createInvestor(MGR_A, jane());
    await s.removeFromFund(MGR_A, { onboardingId: r.onboardingId });
    expect(tables["persons"]).toHaveLength(1);
    expect(tables["investment_profiles"]).toHaveLength(1);
    expect(tables["investor_onboardings"]![0]!.removed_at).toBeTruthy();
    expect(tables["investor_record_changes"]!.some((c) => c.field === "removed_from_fund")).toBe(true);
    expect((await s.fundInvestorRecords(MGR_A, FUND_A)).items).toHaveLength(0);
  });
});

describe("bulk import", () => {
  it("previews before committing; conflicts never overwrite silently", async () => {
    const s = await srv();
    const a = await s.createInvestor(STAFF, jane({ offeringId: FUND_B }));
    const csv = "first_name,last_name,email,profile_type,amount,address\nJane,Smith,jane@example.com,individual,50000,2 New Ave\nBob,Lee,bob@example.com,individual,25000,\nBad,,nope,individual,0,";
    const p = await s.bulkPreview(MGR_A, { offeringId: FUND_A, csv });
    expect(tables["investor_onboardings"]).toHaveLength(1); // nothing committed yet
    expect(p.summary).toMatchObject({ needs_review: 1, create_new: 1, invalid: 1 });
    await s.bulkCommit(MGR_A, { importId: p.importId, decisions: {} });
    expect(tables["persons"]!.find((x) => x.id === a.personId)!.address_line1).toBe("1 Main St");
    expect(tables["investor_record_suggestions"]!.some((x) => x.source === "bulk")).toBe(true);
    expect(tables["persons"]!.filter((x) => x.email === "jane@example.com")).toHaveLength(1);
    expect(tables["investor_onboardings"]).toHaveLength(3);
  });
});

/* ---------------- pure rules ---------------- */
const people: PersonCandidate[] = [
  { personId: "p1", email: "alyssa@example.com", firstName: "Alyssa", lastName: "Smith", profiles: [{ id: "pr1", type: "individual", legalName: "Alyssa Smith" }], inFund: false },
];
describe("model", () => {
  it("labels staff-entered records as Harmonious, never Investor", () => {
    expect(entrySourceLabel("staff")).toBe("Harmonious");
    expect(entrySourceLabel("fund_signatory")).toBe("Fund signatory");
    expect(entrySourceLabel("harmonious")).toBe("Harmonious");
    expect(entrySourceLabel("investor")).toBe("Investor");
    expect(entrySourceLabel(null)).not.toBe("Investor");
    expect(entrySourceLabel("something-new-later")).not.toBe("Investor");
  });
  it("masks email and exposes only safe match facts", () => {
    expect(maskEmail("alyssa@example.com")).toBe("a•••••@example.com");
    const m = rankMatches({ email: "ALYSSA@example.com" }, people);
    expect(m[0]).toMatchObject({ strength: "email", maskedEmail: "a•••••@example.com" });
    expect(JSON.stringify(m)).not.toContain("alyssa@");
    expect(createNewBlocker(m, false)).toMatch(/already exists/);
    expect(createNewBlocker(m, true)).toBeNull();
  });
  it("quick add needs only name and email; type and amount are optional", () => {
    expect(validateQuickAdd({ firstName: "A", lastName: "B", email: "a@b.co", profileType: "trust", amountCents: 1 })).toEqual([]);
    expect(validateQuickAdd({ firstName: "A" })).toHaveLength(2);
    expect(validateQuickAdd({ firstName: "A", lastName: "B", email: "a@b.co" })).toEqual([]);
  });
  it("maps entry groups to canonical profile types", () => {
    expect(dbProfileType("entity", "llc")).toBe("llc");
    expect(dbProfileType("entity", "bogus")).toBe("other_entity");
    expect(dbProfileType("ira")).toBe("ira");
  });
  it("record status is separate from readiness", () => {
    const base = { hasEmail: true, hasName: true, hasProfile: true, hasAmount: true, hasAddress: true, entrySource: "investor", investorConfirmed: false, openConflicts: 0, openReviews: 0 };
    expect(recordStatus(base)).toBe("complete");
    expect(recordStatus({ ...base, entrySource: "fund_manager" })).toBe("investor_confirmation_needed");
    expect(recordStatus({ ...base, hasAddress: false })).toBe("missing_information");
    expect(recordStatus({ ...base, openConflicts: 1 })).toBe("conflict_detected");
  });
  it("strips forbidden sensitive keys", () => {
    expect(sanitizePatch({ tax_id: "1", ssn: "2", phone: "3", internal_notes: "x" }, { isStaff: false, managedOfferingIds: [] })).toEqual({ phone: "3" });
  });
  it("incoming values fill blanks and flag conflicts, never overwrite", () => {
    expect(planIncoming({ a: null, b: "x" }, { a: "1", b: "y" })).toEqual({ fill: { a: "1" }, conflicts: [{ field: "b", current: "x", proposed: "y" }] });
  });
  it("bulk classification", () => {
    const rows = parseCsv('first_name,last_name,email,amount\nAlyssa,Smith,alyssa@example.com,"1,000"\nNew,Person,new@x.co,5\nNew,Person,new@x.co,5');
    const c = classifyBulk(rows, [{ ...people[0]!, inFund: true }]);
    expect(c.map((r) => r.cls)).toEqual(["already_in_fund", "create_new", "invalid"]);
    expect(committable(c)).toHaveLength(1);
    expect(bulkSummary(c).invalid).toBe(1);
  });
  it("manager activity hides values and internal rows", () => {
    const a = activityFor([
      { field: "requested_amount_cents", source: "fund_manager", subject_table: "x", created_at: "t", manager_visible: true, old_value: 1, new_value: 2 },
      { field: "internal_notes", source: "harmonious", subject_table: "x", created_at: "t", manager_visible: false },
    ], "manager");
    expect(a).toEqual([{ at: "t", label: "Investment amount changed", source: "Fund Manager" }]);
  });
  it("removal is blocked once closed or funded", () => {
    expect(removalBlocker("closed", 0)).toBeTruthy();
    expect(removalBlocker("started", 100)).toBeTruthy();
    expect(removalBlocker("started", 0)).toBeNull();
  });
});

describe("cross-fund authorization: manager of Fund A vs Fund B (server-side)", () => {
  const setupB = async () => {
    const s = await srv();
    const b = await s.createInvestor(STAFF, jane({ offeringId: FUND_B, investment: { amountCents: 77_700_000 } }));
    return { s, b };
  };
  it("cannot open Fund B records list or an investor record by direct id", async () => {
    const { s, b } = await setupB();
    await expect(s.fundInvestorRecords(MGR_A, FUND_B)).rejects.toThrow(/Forbidden/);
    await expect(s.investorRecordDetail(MGR_A, b.onboardingId)).rejects.toThrow(/Forbidden/);
    await expect(s.prefillForInvestor(MGR_A, b.onboardingId)).rejects.toThrow(/Forbidden|not yours/);
  });
  it("cannot edit Fund B person, profile or investment fields", async () => {
    const { s, b } = await setupB();
    await expect(s.updateInvestorRecord(MGR_A, { onboardingId: b.onboardingId, person: { lastName: "X" } })).rejects.toThrow(/Forbidden/);
    await expect(s.updateInvestorRecord(MGR_A, { onboardingId: b.onboardingId, profile: { legalName: "X" } })).rejects.toThrow(/Forbidden/);
    await expect(s.updateInvestorRecord(MGR_A, { onboardingId: b.onboardingId, investment: { amountCents: 1 } })).rejects.toThrow(/Forbidden/);
    expect(tables["persons"]![0]!.legal_last_name).toBe("Smith");
    expect(tables["investor_onboardings"]![0]!.requested_amount_cents).toBe(77_700_000);
  });
  it("cannot create, search, or bulk import into Fund B", async () => {
    const s = await srv();
    await expect(s.createInvestor(MGR_A, jane({ offeringId: FUND_B }))).rejects.toThrow(/Forbidden/);
    await expect(s.searchInvestors(MGR_A, { offeringId: FUND_B, email: "jane@example.com" })).rejects.toThrow(/Forbidden/);
    await expect(s.bulkPreview(MGR_A, { offeringId: FUND_B, csv: "first_name,last_name,email,amount\nJo,Doe,jo@example.com,1000" })).rejects.toThrow(/Forbidden/);
    expect(tables["investor_bulk_imports"] ?? []).toHaveLength(0);
    expect(tables["persons"] ?? []).toHaveLength(0);
  });
  it("cannot commit or cancel a Fund B bulk import prepared by staff", async () => {
    const s = await srv();
    tables["investor_bulk_imports"] = [{ id: "imp-b", offering_id: FUND_B, created_by: STAFF, status: "previewed", rows: [], summary: {} }];
    await expect(s.bulkCommit(MGR_A, { importId: "imp-b" })).rejects.toThrow(/Forbidden/);
    await expect(s.bulkCancel(MGR_A, "imp-b")).rejects.toThrow(/Forbidden/);
    expect(tables["investor_bulk_imports"]![0]!.status).toBe("previewed");
  });
  it("cannot remove a Fund B investor", async () => {
    const { s, b } = await setupB();
    await expect(s.removeFromFund(MGR_A, { onboardingId: b.onboardingId })).rejects.toThrow(/Forbidden/);
    expect(tables["investor_onboardings"]![0]!.removed_at).toBeFalsy();
  });
  it("cannot accept, reject or defer Fund B suggestions, or propose them", async () => {
    const { s, b } = await setupB();
    await s.proposeUpdate(STAFF, { onboardingId: b.onboardingId, subjectTable: "investor_onboardings", field: "requested_amount_cents", proposed: 1, source: "document" });
    const id = tables["investor_record_suggestions"]![0]!.id;
    for (const action of ["accept", "reject", "review_later"] as const) await expect(s.resolveSuggestion(MGR_A, { id, action })).rejects.toThrow(/Forbidden/);
    await expect(s.proposeUpdate(MGR_A, { onboardingId: b.onboardingId, subjectTable: "persons", field: "phone", proposed: "1", source: "document" })).rejects.toThrow(/Forbidden/);
    expect(tables["investor_record_suggestions"]![0]!.status).toBeUndefined();
  });
  it("a person in both funds: manager of A sees only the Fund A relationship and cannot traverse to B", async () => {
    const s = await srv();
    const a = await s.createInvestor(STAFF, jane({ investment: { amountCents: 10_000_000 } }));
    const b = await s.createInvestor(STAFF, jane({ offeringId: FUND_B, personId: a.personId, investment: { amountCents: 77_700_000 } }));
    expect(b.personId).toBe(a.personId);
    const list = await s.fundInvestorRecords(MGR_A, FUND_A);
    expect(list.items.map((i: any) => i.onboardingId)).toEqual([a.onboardingId]);
    const detail = await s.investorRecordDetail(MGR_A, a.onboardingId);
    const blob = JSON.stringify([list, detail]);
    expect(blob).not.toContain(b.onboardingId);
    expect(blob).not.toContain(FUND_B);
    expect(blob).not.toContain("77700000");
    // Shared Person identity does not unlock the other Fund's investment.
    await expect(s.investorRecordDetail(MGR_A, b.onboardingId)).rejects.toThrow(/Forbidden/);
    await expect(s.updateInvestorRecord(MGR_A, { onboardingId: b.onboardingId, investment: { amountCents: 1 } })).rejects.toThrow(/Forbidden/);
  });
});

describe("roster presentation", () => {
  it("returns only the recorded investment date for both staff and managers", async () => {
    const s = await srv();
    const created = await s.createInvestor(STAFF, jane());
    const record = tables["investor_onboardings"]!.find((r: any) => r.id === created.onboardingId)!;
    record.investment_date = "2025-06-12";
    record.created_at = "2026-12-23";
    for (const viewer of [STAFF, MGR_A]) {
      expect((await s.fundInvestorRecords(viewer, FUND_A)).items[0]?.investmentDate).toBe("2025-06-12");
    }
    record.investment_date = null;
    expect((await s.fundInvestorRecords(MGR_A, FUND_A)).items[0]?.investmentDate).toBeNull();
  });
  it("keeps conflict notices staff-only without changing the retained suggestions", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["investor_record_suggestions"] = [{ id: "conflict-1", onboarding_id: r.onboardingId, source: "document", status: "open" }];
    const staff = await s.fundInvestorRecords(STAFF, FUND_A);
    expect(staff.items[0].recordStatus).toBe("conflict_detected");
    expect(staff.items[0].recordStatusLabel).toBe("Conflict detected");
    const manager = await s.fundInvestorRecords(MGR_A, FUND_A);
    expect(manager.items[0].recordStatus).not.toBe("conflict_detected");
    expect(JSON.stringify(manager)).not.toContain("Conflict detected");
    expect(tables["investor_record_suggestions"]).toEqual([{ id: "conflict-1", onboarding_id: r.onboardingId, source: "document", status: "open" }]);
  });
  it("Prepared vs Claimed is derived from sign-in, not from who typed the data", async () => {
    const { claimState } = await import("@/lib/investor-record-model");
    expect(claimState({ hasAccount: false, entrySource: "fund_manager" })).toBe("prepared");
    expect(claimState({ hasAccount: true, entrySource: "fund_manager" })).toBe("claimed");
    expect(claimState({ hasAccount: true, entrySource: "investor" })).toBe("investor_started");
  });
  it("list rows carry claim state; prepared records grant no account", async () => {
    const s = await srv();
    await s.createInvestor(MGR_A, jane());
    const [row] = (await s.fundInvestorRecords(MGR_A, FUND_A)).items as any[];
    expect(row.claimState).toBe("prepared");
    expect(row.hasAccount).toBe(false);
    expect(row.investorConfirmed).toBe(false);
  });
  it("manager contact edit mode stays direct after funding while a login email stays reviewed", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    expect((await s.investorRecordDetail(MGR_A, r.onboardingId)).contactEditMode).toBe("direct");
    Object.assign(tables["persons"]![0]!, { user_id: JANE, entry_source: "investor" });
    const claimed = await s.investorRecordDetail(MGR_A, r.onboardingId);
    expect(claimed.contactEditMode).toBe("direct");
    expect(claimed.contactEmailMode).toBe("suggest");
    tables["investor_onboardings"][0].funded_amount_cents = 1;
    const funded = await s.investorRecordDetail(MGR_A, r.onboardingId);
    expect(funded.contactEditMode).toBe("direct");
    expect(funded.contactEmailMode).toBe("suggest");
    expect((await s.investorRecordDetail(STAFF, r.onboardingId)).contactEditMode).toBe("direct");
  });
  it("returns the test label so the shared roster can keep test investments out of Active", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["investor_onboardings"]![0]!.is_test_investor = true;
    const list = await s.fundInvestorRecords(MGR_A, FUND_A);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]!.onboardingId).toBe(r.onboardingId);
    expect(list.items[0]!.isTestInvestor).toBe(true);
  });
  it("summary counts only this fund's investments; invitations separate; readiness distinct from record status", async () => {
    const { fundInvestorsSummary, rosterReadiness } = await import("@/lib/investor-record-model");
    const rd = [
      { onboardingId: "a", closeReady: true, readiness: { items: [{ key: "funding", status: "complete" }] } },
      { onboardingId: "b", closeReady: false, readiness: { items: [{ key: "sign", status: "needs_fund_manager" }] } },
      { onboardingId: "c", closeReady: false, readiness: { items: [] } },
      { onboardingId: "other-fund", closeReady: true, readiness: { items: [] } },
    ];
    expect(fundInvestorsSummary(["a", "b", "c"], rd, 2)).toMatchObject({ total: 3, invited: 2, onboarding: 2, needsAttention: 1, ready: 1, funded: 1 });
    expect(rosterReadiness(undefined)).toBe("unknown");
    expect(rosterReadiness(rd[1])).toBe("needs_attention");
  });
});

vi.mock("@/lib/irs-forms.server", () => ({ encryptTin: async () => ({ ciphertext: "c", iv: "i", keyVersion: 1 }) }));

describe("manager-entered tax ID, owners and signers", () => {
  it("a manager saves a tax ID before signing; only the last four are kept readable", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, taxId: "123456789" });
    const pr = tables["investment_profiles"][0];
    expect(pr.tax_id_last4).toBe("6789");
    const log = tables["investor_record_changes"].find((c) => c.field === "tax_id");
    expect(JSON.stringify(log)).not.toContain("123456789");
  });
  it("after an investor signs, a manager can add a missing tax ID even after funding", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    tables["investor_onboardings"][0].funded_amount_cents = 1;
    await s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, taxId: "123456789" });
    expect(tables["investment_profiles"][0].tax_id_last4).toBe("6789");
  });
  it("after an investor signs, a manager can't replace a tax ID already on file", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    await s.updateInvestorRecord(STAFF, { onboardingId: r.onboardingId, taxId: "123456789" });
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    await expect(s.updateInvestorRecord(MGR_A, { onboardingId: r.onboardingId, taxId: "987654321" })).rejects.toThrow(/already on file/);
    expect(tables["investment_profiles"][0].tax_id_last4).toBe("6789");
  });
  it("a manager edits and removes an owner before signing; the person is never deleted", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    const profileId = tables["investment_profiles"][0].id;
    tables["investment_profile_relationships"] = [{ id: "rel-1", profile_id: profileId, person_id: "p-x", role: "beneficial_owner", ownership_percent: 10, is_authorized_signer: false, status: "active" }];
    await s.editRelatedParty(MGR_A, { onboardingId: r.onboardingId, update: { relationshipId: "rel-1", role: "control_person", ownershipPercent: 30, isSigner: true } });
    expect(tables["investment_profile_relationships"][0]).toMatchObject({ role: "control_person", ownership_percent: 30, is_authorized_signer: true });
    await s.editRelatedParty(MGR_A, { onboardingId: r.onboardingId, removeId: "rel-1" });
    expect(tables["investment_profile_relationships"][0].status).toBe("removed");
    expect(tables["investor_record_changes"].some((c) => c.field === "status" && c.actor_user_id === MGR_A)).toBe(true);
  });
  it("after an investor signs, a manager can't change owners or signers", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    await expect(s.editRelatedParty(MGR_A, { onboardingId: r.onboardingId, removeId: "rel-1" })).rejects.toThrow(/Forbidden/);
  });
  it("ownership must be between 0 and 100%", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["investment_profile_relationships"] = [{ id: "rel-1", profile_id: tables["investment_profiles"][0].id, role: "owner", status: "active" }];
    await expect(s.editRelatedParty(MGR_A, { onboardingId: r.onboardingId, update: { relationshipId: "rel-1", role: "owner", ownershipPercent: 140 } })).rejects.toThrow(/between 0 and 100/);
  });
  it("refuses adding a second active related person with the same email on the same investment", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    const profileId = tables["investment_profiles"][0].id;
    tables["persons"].push({ id: "p-dup", legal_first_name: "Sydney", legal_last_name: "Ross", email: "sydney@example.com" });
    tables["investment_profile_relationships"] = [{ id: "rel-1", profile_id: profileId, person_id: "p-dup", role: "control_person", status: "active" }];
    await expect(s.editRelatedParty(STAFF, {
      onboardingId: r.onboardingId,
      add: { firstName: "Sydney", lastName: "Ross", email: "SYDNEY@example.com", role: "control_person" },
    })).rejects.toThrow(/already listed on this investment/);
    await s.editRelatedParty(STAFF, { onboardingId: r.onboardingId, removeId: "rel-1" });
    await expect(s.editRelatedParty(STAFF, {
      onboardingId: r.onboardingId,
      add: { firstName: "Sydney", lastName: "Ross", email: "SYDNEY@example.com", role: "control_person" },
    })).resolves.toMatchObject({ ok: true });
  });
  it("saves distribution bank details from Details before the investor signs in", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    tables["fund_managers"] = [{ user_id: MGR_A, offering_id: FUND_A }];
    await expect(s.addDistributionDestination(MGR_A, { onboardingId: r.onboardingId, destination: { method: "wire", beneficiaryName: "Jane Smith", bankName: "Fictional Bank", accountNumber: "1234567890", routingNumber: "123456789" } })).resolves.toEqual({ ok: true });
    expect(tables["investor_payment_instructions"][0]).toMatchObject({ investor_user_id: null, offering_id: FUND_A, investment_profile_id: tables["investment_profiles"][0].id, status: "pending_verification", verification_status: "unverified", created_by: MGR_A });
    expect(tables["distribution_payments"] ?? []).toEqual([]);
  });
  it("refuses Details bank entry by a manager of another fund", async () => {
    const s = await srv();
    const r = await s.createInvestor(STAFF, jane());
    await expect(s.addDistributionDestination("other-manager", { onboardingId: r.onboardingId, destination: { method: "wire" } })).rejects.toThrow(/Forbidden/);
    expect(tables["investor_payment_instructions"] ?? []).toEqual([]);
  });
});

/* ---------------- paperwork contact & legal-name catch ---------------- */

describe("profileNameMismatch", () => {
  it("flags a spouse's profile: Kimberly added under a Joe Girardi profile", () => {
    expect(profileNameMismatch({ firstName: "Kimberly", lastName: "Girardi", profileType: "individual", profileLegalName: "Joe Girardi" })).toBe(true);
  });
  it("accepts the investor's own name and prefix short forms", () => {
    expect(profileNameMismatch({ firstName: "Kimberly", lastName: "Girardi", profileType: "individual", profileLegalName: "Kimberly Girardi" })).toBe(false);
    expect(profileNameMismatch({ firstName: "Kim", lastName: "Girardi", profileType: "individual", profileLegalName: "Kimberly Girardi" })).toBe(false);
  });
  it("never flags entity, trust or IRA profiles, which legitimately carry another name", () => {
    expect(profileNameMismatch({ firstName: "Kimberly", lastName: "Girardi", profileType: "entity", profileLegalName: "Girardi Family LLC" })).toBe(false);
    expect(profileNameMismatch({ firstName: "Kimberly", lastName: "Girardi", profileType: "trust", profileLegalName: "Girardi Living Trust" })).toBe(false);
  });
  it("stays quiet when the profile has no legal name or the person has no name", () => {
    expect(profileNameMismatch({ firstName: "Kimberly", lastName: "Girardi", profileType: "individual", profileLegalName: null })).toBe(false);
    expect(profileNameMismatch({ firstName: null, lastName: null, profileType: "individual", profileLegalName: "Joe Girardi" })).toBe(false);
  });
});

describe("validPaperworkContact", () => {
  it("requires a name, a valid email and a known relationship", () => {
    expect(validPaperworkContact({ firstName: "Dante", lastName: "Girardi", email: "dantegirardi28@gmail.com", relationship: "spouse" })).toEqual([]);
    expect(validPaperworkContact({ firstName: "", lastName: "Girardi", email: "d@example.com", relationship: "spouse" })[0]).toMatch(/first and last name/);
    expect(validPaperworkContact({ firstName: "Dante", lastName: "Girardi", email: "not-an-email", relationship: "spouse" })[0]).toMatch(/valid email/);
    expect(validPaperworkContact({ firstName: "Dante", lastName: "Girardi", email: "d@example.com", relationship: "boss" })[0]).toMatch(/relationship/);
  });
  it("treats an absent contact as nothing to validate", () => {
    expect(validPaperworkContact(null)).toEqual([]);
    expect(validPaperworkContact(undefined)).toEqual([]);
  });
});

describe("paperwork contact role labels", () => {
  it("renders the contact's relationship and never leaks into owner roles", () => {
    expect(isPaperworkContactRole("paperwork_contact:spouse")).toBe(true);
    expect(isPaperworkContactRole("beneficial_owner")).toBe(false);
    expect(relatedRoleLabel("paperwork_contact:spouse")).toBe("Paperwork contact · Spouse");
    expect(relatedRoleLabel("paperwork_contact")).toBe("Paperwork contact");
    expect(relatedRoleLabel("beneficial_owner")).toBe("Beneficial owner");
  });
});

describe("investor without an email, details filled in by a helper", () => {
  const noEmail = (over: Record<string, unknown> = {}) => jane({ person: { firstName: "Jane", lastName: "Smith", addressLine1: "1 Main St" }, withoutEmail: true, ...over });
  const HELPER = "helper-user";
  const withHelper = (onboardingId: string) => {
    tables.onboarding_participants = [{ id: "pp-1", onboarding_id: onboardingId, offering_id: FUND_A, role: "preparer", status: "active", email: "helper@example.com", user_id: HELPER }];
    authUsers[HELPER] = { email: "helper@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" };
  };

  it("fund managers may save only individuals without an email; Harmonious any record", () => {
    expect(canSaveWithoutEmail(false, "individual")).toBe(true);
    expect(canSaveWithoutEmail(false, "entity")).toBe(false);
    expect(canSaveWithoutEmail(false, "trust")).toBe(false);
    expect(canSaveWithoutEmail(true, "entity")).toBe(true);
  });
  it("a fund manager saves an individual with no email, names a helper, and nothing is sent to the investor", async () => {
    const r = await (await srv()).createInvestorAndInvite(MGR_A, noEmail({ helper: { fullName: "Pat Assistant", email: "helper@example.com" } }));
    expect(tables.investor_onboardings).toHaveLength(1);
    expect(tables.persons[0].email ?? null).toBeNull();
    expect(r.emailSent).toBeNull();
    expect(createPersonalLink).not.toHaveBeenCalled();
    expect(sendPersonalLink).not.toHaveBeenCalled();
    expect(assignParticipantMock).toHaveBeenCalledExactlyOnceWith(MGR_A, { onboardingId: r.onboardingId, role: "preparer", fullName: "Pat Assistant", email: "helper@example.com" });
    expect(r.helperInvited).toBe(true);
  });
  it("a fund manager still needs an email for a business investor", async () => {
    await expect((await srv()).createInvestorAndInvite(MGR_A, noEmail({ profile: { type: "entity", legalName: "Acme LLC" } }))).rejects.toThrow(/valid email/);
  });
  it("the helper adds the investor's own email and the investor's invitation goes out right away", async () => {
    const s = await srv();
    const r = await s.createInvestor(MGR_A, noEmail());
    withHelper(r.onboardingId);
    const out = await s.updateInvestorRecord(HELPER, { onboardingId: r.onboardingId, preparerId: "pp-1", person: { email: "Jane@Example.com" } });
    expect(tables.persons[0].email).toBe("jane@example.com");
    expect(inviteForAddedEmail).toHaveBeenCalledExactlyOnceWith(r.onboardingId, HELPER, "preparer");
    expect(out.invitationSent).toBe(true);
    expect(tables.investor_record_changes.some((c) => c.field === "email" && c.source === "preparer" && c.actor_user_id === HELPER)).toBe(true);
  });
  it("a helper cannot enter their own email as the investor's", async () => {
    const s = await srv();
    const r = await s.createInvestor(MGR_A, noEmail());
    withHelper(r.onboardingId);
    await expect(s.updateInvestorRecord(HELPER, { onboardingId: r.onboardingId, preparerId: "pp-1", person: { email: "helper@example.com" } })).rejects.toThrow(/helper's own email/);
    expect(tables.persons[0].email ?? null).toBeNull();
    expect(inviteForAddedEmail).not.toHaveBeenCalled();
  });
  it("a helper cannot change an email already on file", async () => {
    const s = await srv();
    const r = await s.createInvestor(MGR_A, jane());
    withHelper(r.onboardingId);
    await expect(s.updateInvestorRecord(HELPER, { onboardingId: r.onboardingId, preparerId: "pp-1", person: { email: "other@example.com" } })).rejects.toThrow(/already on file/);
    expect(tables.persons[0].email).toBe("jane@example.com");
  });
  it("a helper can add only a missing tax ID after signing and funding, not replace it", async () => {
    const s = await srv();
    const r = await s.createInvestor(MGR_A, noEmail());
    withHelper(r.onboardingId);
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    tables["investor_onboardings"][0].funded_amount_cents = 1;
    await s.updateInvestorRecord(HELPER, { onboardingId: r.onboardingId, preparerId: "pp-1", taxId: "123456789" });
    expect(tables["investment_profiles"][0].tax_id_last4).toBe("6789");
    await expect(s.updateInvestorRecord(HELPER, { onboardingId: r.onboardingId, preparerId: "pp-1", taxId: "987654321" })).rejects.toThrow(/already on file/);
    expect(tables["investment_profiles"][0].tax_id_last4).toBe("6789");
  });
  it("a helper cannot use the missing-tax-ID exception to change other details after signing", async () => {
    const s = await srv();
    const r = await s.createInvestor(MGR_A, noEmail());
    withHelper(r.onboardingId);
    tables["fund_file_signatures"] = [{ onboarding_id: r.onboardingId, signer_role: "investor", status: "signed" }];
    await expect(s.updateInvestorRecord(HELPER, { onboardingId: r.onboardingId, preparerId: "pp-1", person: { lastName: "Changed" }, taxId: "123456789" })).rejects.toThrow(/preparer/);
    expect(tables.persons[0].legal_last_name).toBe("Smith");
    expect(tables["investment_profiles"][0].tax_id_last4 ?? null).toBeNull();
  });
  it("the fund manager's team adding the first email also sends the invitation; a Harmonious edit does not", async () => {
    const s = await srv();
    const a = await s.createInvestor(MGR_A, noEmail());
    await s.updateInvestorRecord(MGR_A, { onboardingId: a.onboardingId, person: { email: "jane@example.com" } });
    expect(inviteForAddedEmail).toHaveBeenCalledExactlyOnceWith(a.onboardingId, MGR_A, "manager");
    inviteForAddedEmail.mockClear();
    const b = await s.createInvestor(STAFF, jane({ offeringId: FUND_B, person: { firstName: "Sam", lastName: "Lee" }, withoutEmail: true }));
    await s.updateInvestorRecord(STAFF, { onboardingId: b.onboardingId, person: { email: "sam@example.com" } });
    expect(inviteForAddedEmail).not.toHaveBeenCalled();
  });
  it("helper email rule: blank is ignored, invalid refused, unchanged allowed", () => {
    expect(helperEmailBlocker({ next: "", current: null, hasAccount: false, helperEmails: [] })).toBeNull();
    expect(helperEmailBlocker({ next: "not-an-email", current: null, hasAccount: false, helperEmails: [] })).toMatch(/valid email/);
    expect(helperEmailBlocker({ next: "a@b.co", current: "A@b.co", hasAccount: true, helperEmails: [] })).toBeNull();
    expect(helperEmailBlocker({ next: "new@b.co", current: null, hasAccount: true, helperEmails: [] })).toMatch(/already on file/);
  });
});
