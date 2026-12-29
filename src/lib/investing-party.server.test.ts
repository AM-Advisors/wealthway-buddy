import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>, role: "staff" as "staff" | "manager" | "investor", ownInvestment: false, signed: false, exclusive: true,
  reconcile: vi.fn(), sendEmail: vi.fn(), sendKyc: vi.fn(), addRelated: vi.fn(), queue: vi.fn(), assign: vi.fn(), seq: 0,
}));
const PROFILE = "10000000-0000-4000-8000-000000000001";
const ONBOARDING = "20000000-0000-4000-8000-000000000001";
const FUND = "30000000-0000-4000-8000-000000000001";

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from(table: string) {
    let rows = [...(state.tables[table] ?? [])];
    let op: "read" | "update" | "insert" = "read"; let patch: any = null; let max = Infinity;
    const run = () => {
      if (op === "insert") {
        const added = (Array.isArray(patch) ? patch : [patch]).map((p) => ({ id: `50000000-0000-4000-8000-${String(++state.seq).padStart(12, "0")}`, created_at: new Date(Date.UTC(2026, 11, 29, 0, 0, state.seq)).toISOString(), signed_at: null, withdrawn_at: null, ...p }));
        (state.tables[table] ??= []).push(...added);
        return { data: added, error: null };
      }
      if (op === "update") rows.forEach((r) => Object.assign(r, patch));
      // Reads return copies, as a database does, so a later update never rewrites what was read.
      return { data: rows.slice(0, max).map((r) => ({ ...r })), error: null };
    };
    const q: any = {
      select: () => q,
      eq: (k: string, v: any) => { rows = rows.filter((r) => r[k] === v); return q; },
      neq: (k: string, v: any) => { rows = rows.filter((r) => r[k] !== v); return q; },
      in: (k: string, vs: any[]) => { rows = rows.filter((r) => vs.includes(r[k])); return q; },
      is: (k: string, v: any) => { rows = rows.filter((r) => (r[k] ?? null) === v); return q; },
      not: (k: string) => { rows = rows.filter((r) => (r[k] ?? null) !== null); return q; },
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
  assertOnboardingAccess: async (userId: string, id: string) => {
    if (id !== ONBOARDING) throw new Error("this investment is not yours.");
    return { role: state.role, actor: { userId, isStaff: state.role === "staff" }, row: { id: ONBOARDING, offering_id: FUND, investment_profile_id: PROFILE, person_id: "p1", investor_user_id: state.ownInvestment ? userId : "investor-user" } };
  },
  investorDeskActor: async (userId: string, fundId: string) => { if (fundId !== FUND || state.role === "investor") throw new Error("you do not manage that fund."); return { userId, isStaff: state.role === "staff" }; },
  reconcileAfter: state.reconcile,
}));
vi.mock("@/lib/manager-edit-window.server", () => ({ investorEditWindow: async () => !state.signed, exclusiveRecord: async () => state.exclusive }));
vi.mock("@/lib/email-templates/send-email", () => ({ sendTemplateEmail: state.sendEmail }));
vi.mock("@/lib/entity-check.server", () => ({ queueCompanyLookup: state.queue }));
vi.mock("@/lib/onboarding-participants.server", () => ({ assignParticipant: state.assign }));
vi.mock("@/lib/app-origins", () => ({ appUrl: (_s: string, path: string) => `https://app.example.test${path}` }));
vi.mock("@/lib/person-kyc-link.server", () => ({ sendPersonKycLink: state.sendKyc }));
vi.mock("@/lib/related-person.server", () => ({ addRelatedPerson: state.addRelated }));

import { addJointOwner, confirmInvestingType, coupleConsentView, investingPartyCard, requestCoupleConsent, saveCoupleChoice, saveTrustAnswers, signCoupleConsent, typeReviewList, withdrawCoupleConsent } from "./investing-party.server";

const profile = () => state.tables["investment_profiles"]![0]!;
const tokenFromEmail = () => String(state.sendEmail.mock.calls.at(-1)?.[2]?.templateData?.portalUrl ?? "").split("/").pop() ?? "";

beforeEach(() => {
  state.role = "staff"; state.ownInvestment = false; state.signed = false; state.exclusive = true; state.seq = 0;
  state.reconcile.mockReset(); state.queue.mockReset(); state.assign.mockReset(); state.sendEmail.mockReset(); state.sendEmail.mockResolvedValue({ sent: true });
  state.sendKyc.mockReset(); state.sendKyc.mockResolvedValue({ id: "kyc1", emailed: true, url: "https://id.example.test" });
  state.addRelated.mockReset();
  state.addRelated.mockImplementation(async (input: any) => {
    const person = { id: `p-new-${++state.seq}`, legal_first_name: input.firstName, legal_last_name: input.lastName, email: input.email, kyc_status: "not_started", merged_into_person_id: null };
    state.tables["persons"]!.push(person);
    const rel = { id: `rel-new-${state.seq}`, profile_id: input.profileId, person_id: person.id, role: input.role, status: "active", persons: person };
    state.tables["investment_profile_relationships"]!.push(rel);
    return { relationshipId: rel.id, underReview: false };
  });
  state.tables = {
    investment_profiles: [{ id: PROFILE, profile_type: "other_entity", legal_name: "Stacy & Vincent Example", display_label: "Stacy & Vincent Example", status: "active", tax_id_type: null, tax_id_last4: null, details: {}, person_id: "p1", couple_mode: null, responsible_person_id: null, trust_registered: null, type_confirmed_at: null, needs_type_confirmation: false }],
    investor_onboardings: [{ id: ONBOARDING, offering_id: FUND, investment_profile_id: PROFILE, investor_user_id: "investor-user", removed_at: null, merged_into_onboarding_id: null }],
    investment_profile_relationships: [{ id: "rel1", profile_id: PROFILE, role: "joint_owner", status: "active", persons: { id: "p2", legal_first_name: "Vincent", legal_last_name: "Example", email: "vincent@example.test", kyc_status: "not_started", merged_into_person_id: null } }],
    persons: [{ id: "p1", legal_first_name: "Stacy", legal_last_name: "Example", email: "stacy@example.test" }, { id: "p2", legal_first_name: "Vincent", legal_last_name: "Example", email: "vincent@example.test" }],
    offerings: [{ id: FUND, name: "Example Fund" }],
    joint_account_consents: [], investor_record_changes: [], investor_onboarding_events: [],
  };
});

describe("confirming an investor's type", () => {
  it("is never the investor's own decision", async () => {
    state.role = "investor";
    await expect(confirmInvestingType("u", { onboardingId: ONBOARDING, type: "joint" })).rejects.toThrow(/Ask the fund or Harmonious/);
    state.role = "manager"; state.ownInvestment = true;
    await expect(confirmInvestingType("u", { onboardingId: ONBOARDING, type: "joint" })).rejects.toThrow(/own investment/);
    expect(profile().profile_type).toBe("other_entity");
  });
  it("never records Other entity and is refused for another fund's investor", async () => {
    await expect(confirmInvestingType("u", { onboardingId: ONBOARDING, type: "other_entity" })).rejects.toThrow(/Choose/);
    await expect(confirmInvestingType("u", { onboardingId: "20000000-0000-4000-8000-000000000009", type: "joint" })).rejects.toThrow(/not yours/);
  });
  it("retypes one investor, logs it and refreshes their steps", async () => {
    const r = await confirmInvestingType("u", { onboardingId: ONBOARDING, type: "joint", coupleMode: "one_acts" });
    expect(r).toMatchObject({ changed: true, profileType: "joint" });
    expect(profile()).toMatchObject({ profile_type: "joint", couple_mode: "one_acts", needs_type_confirmation: false, type_confirmed_by: "u" });
    expect(state.tables["investor_record_changes"]!.some((c) => c.field === "profile_type" && c.old_value === "other_entity" && c.new_value === "joint")).toBe(true);
    expect(state.tables["investor_onboarding_events"]!.at(-1)?.event).toBe("investing_type_confirmed");
    expect(state.reconcile).toHaveBeenCalledWith([ONBOARDING], expect.anything());
  });
  it("needs a reason once papers are signed, and a manager cannot retype an investor shared with another fund", async () => {
    state.signed = true;
    await expect(confirmInvestingType("u", { onboardingId: ONBOARDING, type: "joint" })).rejects.toThrow(/Add a short reason/);
    await confirmInvestingType("u", { onboardingId: ONBOARDING, type: "joint", reason: "Signed papers name both spouses" });
    expect(profile().profile_type).toBe("joint");
    state.role = "manager"; state.exclusive = false;
    await expect(confirmInvestingType("m", { onboardingId: ONBOARDING, type: "trust", reason: "x y z" })).rejects.toThrow(/another fund/);
  });
  it("refuses a locked record", async () => {
    profile().status = "locked";
    await expect(confirmInvestingType("u", { onboardingId: ONBOARDING, type: "joint" })).rejects.toThrow(/locked/);
  });
});

describe("the list of investors to confirm", () => {
  it("is for Harmonious and the fund's managers, and changes nothing", async () => {
    const list = await typeReviewList("u", FUND);
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).toMatchObject({ name: "Stacy & Vincent Example", suggested: "couple" });
    expect(profile().profile_type).toBe("other_entity");
    state.role = "investor";
    await expect(typeReviewList("u", FUND)).rejects.toThrow(/do not manage/);
  });
  it("drops an investor once a person confirmed the type", async () => {
    await confirmInvestingType("u", { onboardingId: ONBOARDING, type: "joint" });
    expect((await typeReviewList("u", FUND)).items).toHaveLength(0);
  });
});

describe("couples", () => {
  beforeEach(() => { profile().profile_type = "joint"; });
  it("lets the investor choose until signing starts", async () => {
    state.role = "investor";
    await saveCoupleChoice("investor-user", { onboardingId: ONBOARDING, choice: "one_acts" });
    expect(profile()).toMatchObject({ profile_type: "joint", couple_mode: "one_acts", responsible_person_id: "p1" });
    state.signed = true;
    await expect(saveCoupleChoice("investor-user", { onboardingId: ONBOARDING, choice: "both" })).rejects.toThrow(/Signing has started/);
  });
  it("records one person only as an individual and takes the other person off, keeping the row", async () => {
    await saveCoupleChoice("u", { onboardingId: ONBOARDING, choice: "individual" });
    expect(profile().profile_type).toBe("individual");
    expect(state.tables["investment_profile_relationships"]![0]).toMatchObject({ id: "rel1", status: "removed" });
  });
  it("is refused for a company", async () => {
    profile().profile_type = "llc";
    await expect(saveCoupleChoice("u", { onboardingId: ONBOARDING, choice: "both" })).rejects.toThrow(/held by a couple/);
  });
  it("only asks for a consent when one acts for both, and sends it at most once a day", async () => {
    await expect(requestCoupleConsent("u", { onboardingId: ONBOARDING })).rejects.toThrow(/only needed/);
    await saveCoupleChoice("u", { onboardingId: ONBOARDING, choice: "one_acts" });
    const r = await requestCoupleConsent("u", { onboardingId: ONBOARDING });
    expect(r.sentTo).toBe("vincent@example.test");
    expect(state.sendEmail).toHaveBeenCalledTimes(1);
    expect(state.tables["joint_account_consents"]![0]!.consent_text).toMatch(/Stacy Example may act for both of us/);
    await expect(requestCoupleConsent("u", { onboardingId: ONBOARDING })).rejects.toThrow(/last day/);
  });
  it("stores only a hash of the link, shows only the wording, and signs once", async () => {
    await saveCoupleChoice("u", { onboardingId: ONBOARDING, choice: "one_acts" });
    await requestCoupleConsent("u", { onboardingId: ONBOARDING });
    const token = tokenFromEmail();
    expect(token).toHaveLength(43);
    expect(JSON.stringify(state.tables["joint_account_consents"])).not.toContain(token);
    const view = await coupleConsentView(token);
    expect(view.state).toBe("open");
    expect(JSON.stringify(view)).not.toContain("vincent@example.test");
    expect((await coupleConsentView("x".repeat(43))).state).toBe("not_found");
    await expect(signCoupleConsent({ token, typedName: "Someone Else", ip: null })).rejects.toThrow(/full legal name/);
    expect((await signCoupleConsent({ token, typedName: "Vincent Example", ip: "203.0.113.5" })).already).toBe(false);
    expect((await signCoupleConsent({ token, typedName: "Vincent Example", ip: null })).already).toBe(true);
    expect(state.tables["joint_account_consents"]![0]).toMatchObject({ typed_name: "Vincent Example", signed_ip: "203.0.113.5" });
    expect(state.reconcile).toHaveBeenCalled();
    expect((await coupleConsentView(token)).state).toBe("signed");
    // View access only: the other person becomes a point of contact, once, after signing.
    expect(state.assign).toHaveBeenCalledTimes(1);
    expect(state.assign).toHaveBeenCalledWith("u", expect.objectContaining({ role: "contact", email: "vincent@example.test", onboardingId: ONBOARDING }));
    const card: any = await investingPartyCard("u", ONBOARDING);
    expect(card.couple.consent.status).toBe("signed");
  });
  it("lets only a reviewer record a withdrawn consent, with a reason, and never after signing", async () => {
    await saveCoupleChoice("u", { onboardingId: ONBOARDING, choice: "one_acts" });
    await requestCoupleConsent("u", { onboardingId: ONBOARDING });
    await signCoupleConsent({ token: tokenFromEmail(), typedName: "Vincent Example", ip: null });
    state.role = "investor";
    await expect(withdrawCoupleConsent("investor-user", { onboardingId: ONBOARDING, reason: "changed mind" })).rejects.toThrow(/Ask the fund/);
    state.role = "manager"; state.signed = true;
    await expect(withdrawCoupleConsent("m", { onboardingId: ONBOARDING, reason: "changed mind" })).rejects.toThrow(/already signed/);
    state.signed = false;
    await withdrawCoupleConsent("m", { onboardingId: ONBOARDING, reason: "changed mind" });
    expect(state.tables["joint_account_consents"]![0]!.withdrawn_at).toBeTruthy();
    expect(state.tables["joint_account_consents"]![0]!.typed_name).toBe("Vincent Example");
  });
  it("lets an investor add a missing joint owner even after papers are signed, emails an identity check for both, and blocks extra post-signing adds", async () => {
    state.role = "investor"; state.signed = true;
    state.tables["investment_profile_relationships"] = [];
    const cardBefore: any = await investingPartyCard("investor-user", ONBOARDING);
    expect(cardBefore.couple.canAddOther).toBe(true);
    await expect(addJointOwner("investor-user", { onboardingId: ONBOARDING, firstName: "Stacy", lastName: "Example", email: "stacy@example.test" })).rejects.toThrow(/not your own/);
    const added = await addJointOwner("investor-user", { onboardingId: ONBOARDING, firstName: "Vincent", lastName: "Example", email: "vincent@example.test" });
    expect(added).toMatchObject({ ok: true, mode: "both", emailed: true });
    expect(state.sendKyc).toHaveBeenCalledTimes(1);
    expect(state.reconcile).toHaveBeenCalledWith([ONBOARDING], expect.objectContaining({ trigger: "joint_owner_added" }));
    const cardAfter: any = await investingPartyCard("investor-user", ONBOARDING);
    expect(cardAfter.couple.others).toHaveLength(1);
    expect(cardAfter.couple.canAddOther).toBe(false);
    await expect(addJointOwner("investor-user", { onboardingId: ONBOARDING, firstName: "Third", lastName: "Person", email: "third@example.test" })).rejects.toThrow(/Signing has started/);
  });
  it("skips the identity-check email when one person acts for both", async () => {
    state.role = "investor";
    state.tables["investment_profile_relationships"] = [];
    await saveCoupleChoice("investor-user", { onboardingId: ONBOARDING, choice: "one_acts" });
    const added = await addJointOwner("investor-user", { onboardingId: ONBOARDING, firstName: "Vincent", lastName: "Example", email: "vincent@example.test" });
    expect(added).toMatchObject({ ok: true, mode: "one_acts", emailed: false });
    expect(state.sendKyc).not.toHaveBeenCalled();
  });
});

describe("trusts", () => {
  beforeEach(() => { Object.assign(profile(), { profile_type: "trust", legal_name: "Example Family Trust" }); });
  it("records a trustee's Social Security number path with no registry lookup", async () => {
    state.role = "investor";
    await saveTrustAnswers("investor-user", { onboardingId: ONBOARDING, taxIdType: "ssn" });
    expect(profile().tax_id_type).toBe("ssn");
    expect(state.queue).not.toHaveBeenCalled();
    expect(((await investingPartyCard("investor-user", ONBOARDING)) as any).trust.path).toBe("ssn");
  });
  it("looks a trust up only once it says it is registered, and needs the state", async () => {
    await saveTrustAnswers("u", { onboardingId: ONBOARDING, taxIdType: "ein" });
    expect(state.queue).not.toHaveBeenCalled();
    await saveTrustAnswers("u", { onboardingId: ONBOARDING, registered: false });
    expect(profile().trust_registered).toBe(false);
    expect(state.queue).not.toHaveBeenCalled();
    await expect(saveTrustAnswers("u", { onboardingId: ONBOARDING, registered: true })).rejects.toThrow(/Choose the state/);
    await saveTrustAnswers("u", { onboardingId: ONBOARDING, registered: true, state: "Delaware", registrationNumber: "445566" });
    expect(profile()).toMatchObject({ trust_registered: true, details: { jurisdiction: "DE", registration_number: "445566" } });
    expect(state.queue).toHaveBeenCalledTimes(1);
  });
  it("never re-labels a saved tax number", async () => {
    Object.assign(profile(), { tax_id_type: "ein", tax_id_last4: "1234" });
    await expect(saveTrustAnswers("u", { onboardingId: ONBOARDING, taxIdType: "ssn", reason: "correction" })).rejects.toThrow(/already saved/);
    expect(profile().tax_id_type).toBe("ein");
  });
  it("is refused for a company and for the investor once signing starts", async () => {
    state.role = "investor"; state.signed = true;
    await expect(saveTrustAnswers("investor-user", { onboardingId: ONBOARDING, taxIdType: "ssn" })).rejects.toThrow(/Signing has started/);
    profile().profile_type = "llc";
    await expect(saveTrustAnswers("investor-user", { onboardingId: ONBOARDING, taxIdType: "ssn" })).rejects.toThrow(/for trusts/);
  });
});
