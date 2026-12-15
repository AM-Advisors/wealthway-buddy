import { beforeEach, describe, expect, it, vi } from "vitest";

const REQUEST_ID = "123e4567-e89b-42d3-a456-426614174000";
const ONBOARDING_ID = "123e4567-e89b-42d3-a456-426614174001";
const STAFF = "authorized-staff";
const applyInvestor = vi.fn(async () => ({ changed: 1 }));
const recordSelfApproval = vi.fn(async () => true);
let requestStatus = "pending";
let requestNote: string | null = null;
let lockRows: Record<string, unknown>[] = [];

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const chain: any = {
        select: () => chain,
        insert: () => chain,
        single: async () => ({ data: { id: REQUEST_ID }, error: null }),
        eq: () => chain,
        in: () => chain,
        not: () => chain,
        maybeSingle: async () => ({
          data: table === "locked_edit_requests" ? {
            id: REQUEST_ID,
            action: "investor",
            resource_key: `investor:${ONBOARDING_ID}`,
            payload: { onboardingId: ONBOARDING_ID, investment: { amountCents: 5_000_000 } },
            requested_by: STAFF,
            status: requestStatus,
          } : null,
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
        then: (resolve: (value: { data: unknown[]; error: null }) => unknown) => resolve({ data: [], error: null }),
      };
      return chain;
    },
  },
}));
vi.mock("@/lib/fund-tabs.server", () => ({ isStaff: async (userId: string) => userId === STAFF }));
vi.mock("@/lib/self-approval.server", () => ({ selfApprove: recordSelfApproval, isSuperAdmin: async () => false }));
vi.mock("@/lib/investor-record.server", () => ({ updateInvestorRecord: applyInvestor }));

describe("locked edit approval", () => {
  beforeEach(() => {
    requestStatus = "pending";
    requestNote = null;
    lockRows = [];
    applyInvestor.mockClear();
    recordSelfApproval.mockClear();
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

  it("still holds other investor changes, and amount changes from people outside Harmonious", async () => {
    const { lockedSave, PendingApproval } = await import("@/lib/record-locks.server");
    const apply = vi.fn(async () => ({ changed: 1 }));
    await expect(lockedSave("investor", { userId: STAFF, supabase: {} }, { onboardingId: ONBOARDING_ID, investment: { commitmentCents: 1 }, person: { email: "new@example.com" } }, apply)).rejects.toBeInstanceOf(PendingApproval);
    await expect(lockedSave("investor", { userId: "fund-manager", supabase: {} }, { onboardingId: ONBOARDING_ID, investment: { commitmentCents: 1 } }, apply)).rejects.toBeInstanceOf(PendingApproval);
    expect(apply).not.toHaveBeenCalled();
  });
});
