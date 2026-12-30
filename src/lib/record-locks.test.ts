import { beforeEach, describe, expect, it, vi } from "vitest";

const REQUEST_ID = "123e4567-e89b-42d3-a456-426614174000";
const ONBOARDING_ID = "123e4567-e89b-42d3-a456-426614174001";
const STAFF = "authorized-staff";
const applyInvestor = vi.fn(async () => ({ changed: 1 }));
const recordSelfApproval = vi.fn(async () => true);
let requestStatus = "pending";
let requestNote: string | null = null;
let lockRows: Record<string, unknown>[] = [];
let listRows: Record<string, unknown>[] = [];
let roleReadFailed = false;
let onboardingRow: Record<string, unknown> | null = null;
let personUserId: string | null = null;
let editWindowOpen = false;
let exclusiveRecord = true;
let profileTaxIdLast4: string | null = null;
const requestInsert = vi.fn();
const requestExclusion = vi.fn();

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      let excluded = "";
      let start = 0;
      const chain: any = {
        select: () => chain,
        insert: (value: unknown) => {
          if (table === "locked_edit_requests") requestInsert(value);
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        range: (from: number) => { start = from; return chain; },
        single: async () => ({ data: { id: REQUEST_ID }, error: null }),
        eq: () => chain,
        in: () => chain,
        not: (_column: string, _operator: string, value: string) => {
          if (table === "locked_edit_requests") { excluded = value; requestExclusion(value); }
          return chain;
        },
        maybeSingle: async () => ({
          data: table === "locked_edit_requests" ? {
            id: REQUEST_ID,
            action: "investor",
            resource_key: `investor:${ONBOARDING_ID}`,
            payload: { onboardingId: ONBOARDING_ID, investment: { amountCents: 5_000_000 } },
            requested_by: STAFF,
            status: requestStatus,
          } : table === "investor_onboardings" ? onboardingRow : table === "investment_profiles" ? { id: "profile-1", tax_id_last4: profileTaxIdLast4 } : table === "persons" ? { user_id: personUserId } : null,
          error: null,
        }),
        update: (value: Record<string, unknown>) => {
          if (table === "locked_edit_requests") {
            requestStatus = String(value["status"] ?? requestStatus);
            requestNote = typeof value["note"] === "string" ? value["note"] : null;
          }
          return chain;
        },
        upsert: async (value: Record<string, unknown>) => {
          if (table === "record_locks") lockRows.push(value);
          return { error: null };
        },
        then: (resolve: (value: { data: unknown[]; error: unknown }) => unknown) => resolve({
          data: table === "user_roles" ? (start === 0 ? [{ id: "role-1", user_id: STAFF }] : [])
            : table === "locked_edit_requests" ? listRows.filter((row) => !excluded.includes(String(row["requested_by"]))) : [],
          error: table === "user_roles" && roleReadFailed ? { message: "Unavailable" } : null,
        }),
      };
      return chain;
    },
  },
}));
vi.mock("@/lib/fund-tabs.server", () => ({ isStaff: async (userId: string) => userId === STAFF }));
vi.mock("@/lib/self-approval.server", () => ({ selfApprove: recordSelfApproval, isSuperAdmin: async () => false }));
vi.mock("@/lib/investor-record.server", () => ({ updateInvestorRecord: applyInvestor }));
vi.mock("@/lib/manager-edit-window.server", () => ({
  investorEditWindow: async () => editWindowOpen,
  exclusiveRecord: async () => exclusiveRecord,
}));

describe("locked edit approval", () => {
  beforeEach(() => {
    requestStatus = "pending";
    requestNote = null;
    lockRows = [];
    applyInvestor.mockClear();
    recordSelfApproval.mockClear();
    requestInsert.mockClear();
    requestExclusion.mockClear();
    listRows = [];
    roleReadFailed = false;
    onboardingRow = null;
    personUserId = null;
    editWindowOpen = false;
    exclusiveRecord = true;
    profileTaxIdLast4 = null;
  });

  it("lets an authorized preparer explicitly approve their own change and records the separate approval", async () => {
    const { decideLockedEdit } = await import("@/lib/record-locks.server");
    const result = await decideLockedEdit(
      { userId: STAFF, supabase: {} },
      { requestId: REQUEST_ID, decision: "approve", note: "Reviewed against the two recorded wires" },
    );

    expect(result).toEqual({ ok: true });
    expect(recordSelfApproval).toHaveBeenCalledExactlyOnceWith(STAFF, "locked_edit", [REQUEST_ID]);
    expect(applyInvestor).toHaveBeenCalledExactlyOnceWith(STAFF, {
      onboardingId: ONBOARDING_ID,
      investment: { amountCents: 5_000_000 },
      reason: "Approved locked edit",
    });
    expect(requestStatus).toBe("approved");
    expect(requestNote).toBe("Reviewed against the two recorded wires");
    expect(lockRows).toEqual([{ resource_key: `investor:${ONBOARDING_ID}`, locked_by: STAFF }]);
  });

  it("lets Harmonious staff save investment amounts directly after signing, without a locked request", async () => {
    const { lockedSave } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => ({ changed: 1 }));
    const payload = { onboardingId: ONBOARDING_ID, investment: { commitmentCents: 110_000_000 }, reason: "Capital call 2 raised commitment" };
    await expect(lockedSave("investor", { userId: STAFF, supabase: {} }, payload, apply)).resolves.toEqual({ changed: 1 });
    expect(apply).toHaveBeenCalledOnce();
  });

  it("lets authorized staff save contact and profile edits without queuing another approval", async () => {
    const { lockedSave } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => ({ changed: 1 }));
    await expect(lockedSave("investor", { userId: STAFF, supabase: {} }, { onboardingId: ONBOARDING_ID, person: { phone: "5551234567" }, profile: { city: "Rylane" } }, apply)).resolves.toEqual({ changed: 1 });
    expect(apply).toHaveBeenCalledOnce();
    expect(requestInsert).not.toHaveBeenCalled();
    expect(recordSelfApproval).not.toHaveBeenCalled();
  });

  it("does not bypass canonical save authorization or turn failed saves into approval requests", async () => {
    const { lockedSave } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => { throw new Error("Not authorized for this record"); });
    await expect(lockedSave("client", { userId: STAFF, supabase: {} }, { clientId: REQUEST_ID }, apply)).rejects.toThrow("Not authorized for this record");
    expect(requestInsert).not.toHaveBeenCalled();
  });

  it.each(["client", "ein"])("lets staff save %s edits through the existing save and history engine", async (action) => {
    const { lockedSave } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => ({ saved: true }));
    await expect(lockedSave(action, { userId: STAFF, supabase: {} }, { clientId: REQUEST_ID, offeringId: REQUEST_ID }, apply)).resolves.toEqual({ saved: true });
    expect(apply).toHaveBeenCalledOnce();
    expect(requestInsert).not.toHaveBeenCalled();
  });

  it("lets an exact-fund manager save an exclusive contact-only correction after the edit window", async () => {
    const { lockedSave } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => ({ changed: 4 }));
    onboardingRow = { id: ONBOARDING_ID, person_id: "person-1", investment_profile_id: "profile-1", removed_at: null };
    await expect(lockedSave("investor", { userId: "fund-manager", supabase: {} }, {
      onboardingId: ONBOARDING_ID,
      person: { email: "new@example.com", phone: "+13125550100", addressLine1: "20 New Road" },
      profile: { city: "Chicago" },
    }, apply)).resolves.toEqual({ changed: 4 });
    expect(apply).toHaveBeenCalledOnce();
    expect(requestInsert).not.toHaveBeenCalled();
  });

  it("lets an exact-fund manager add a missing tax ID after the edit window without a locked request", async () => {
    const { lockedSave } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => ({ changed: 1 }));
    onboardingRow = { id: ONBOARDING_ID, investment_profile_id: "profile-1", removed_at: null };
    await expect(lockedSave("investor", { userId: "fund-manager", supabase: {} }, { onboardingId: ONBOARDING_ID, taxId: "123456789" }, apply)).resolves.toEqual({ changed: 1 });
    expect(apply).toHaveBeenCalledOnce();
    expect(requestInsert).not.toHaveBeenCalled();
  });

  it("keeps tax ID replacements and mixed edits in the locked approval path", async () => {
    const { lockedSave, PendingApproval } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => ({ changed: 1 }));
    onboardingRow = { id: ONBOARDING_ID, investment_profile_id: "profile-1", removed_at: null };
    profileTaxIdLast4 = "6789";
    await expect(lockedSave("investor", { userId: "fund-manager", supabase: {} }, { onboardingId: ONBOARDING_ID, taxId: "987654321" }, apply)).rejects.toBeInstanceOf(PendingApproval);
    profileTaxIdLast4 = null;
    await expect(lockedSave("investor", { userId: "fund-manager", supabase: {} }, { onboardingId: ONBOARDING_ID, taxId: "123456789", person: { phone: "+13125550100" } }, apply)).rejects.toBeInstanceOf(PendingApproval);
    expect(apply).not.toHaveBeenCalled();
  });

  it("keeps a signed-in email and shared contacts in the locked approval path", async () => {
    const { lockedSave, PendingApproval } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => ({ changed: 1 }));
    onboardingRow = { id: ONBOARDING_ID, person_id: "person-1", investment_profile_id: "profile-1", removed_at: null };
    personUserId = "investor-login";
    await expect(lockedSave("investor", { userId: "fund-manager", supabase: {} }, { onboardingId: ONBOARDING_ID, person: { email: "new@example.com" } }, apply)).rejects.toBeInstanceOf(PendingApproval);
    personUserId = null;
    exclusiveRecord = false;
    await expect(lockedSave("investor", { userId: "fund-manager", supabase: {} }, { onboardingId: ONBOARDING_ID, person: { phone: "+13125550100" } }, apply)).rejects.toBeInstanceOf(PendingApproval);
    expect(apply).not.toHaveBeenCalled();
  });

  it("still holds protected edits and amount changes from people outside Harmonious", async () => {
    const { lockedSave, PendingApproval } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => ({ changed: 1 }));
    await expect(lockedSave("investor", { userId: "fund-manager", supabase: {} }, { onboardingId: ONBOARDING_ID, investment: { commitmentCents: 1 }, person: { email: "new@example.com" } }, apply)).rejects.toBeInstanceOf(PendingApproval);
    await expect(lockedSave("investor", { userId: "fund-manager", supabase: {} }, { onboardingId: ONBOARDING_ID, investment: { commitmentCents: 1 } }, apply)).rejects.toBeInstanceOf(PendingApproval);
    expect(apply).not.toHaveBeenCalled();
  });

  it("lists non-staff requests only, without applying old staff requests", async () => {
    const { listLockedEdits } = await import("@/lib/record-locks.server");
    listRows = [
      { id: "staff-request", requested_by: STAFF, action: "investor", payload: {} },
      { id: "manager-request", requested_by: "fund-manager", action: "investor", payload: {} },
    ];
    const rows = await listLockedEdits(STAFF);
    expect(rows.map((row) => row.id)).toEqual(["manager-request"]);
    expect(requestExclusion).toHaveBeenCalledWith(`(${STAFF})`);
    expect(applyInvestor).not.toHaveBeenCalled();
    expect(requestStatus).toBe("pending");
  });

  it("refuses to list requests when staff classification cannot be checked", async () => {
    const { listLockedEdits } = await import("@/lib/record-locks.server");
    roleReadFailed = true;
    await expect(listLockedEdits(STAFF)).rejects.toThrow("Unable to check requesters");
  });

  it("does not give non-staff access to the approval list", async () => {
    const { listLockedEdits } = await import("@/lib/record-locks.server");
    await expect(listLockedEdits("fund-manager")).rejects.toThrow("Only Harmonious staff");
  });
});
