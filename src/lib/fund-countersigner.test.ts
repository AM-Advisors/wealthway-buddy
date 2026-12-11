import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ db: null as any, isSigner: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => mocks.db.from(table),
    auth: { admin: { getUserById: (userId: string) => mocks.db.auth.admin.getUserById(userId) } },
  },
}));
vi.mock("@/lib/fund-signatories.server", () => ({ isFundSignerUser: mocks.isSigner }));

import {
  isCurrentFundCountersigner,
  primaryFundCountersigner,
  resolveDocumentFundCountersigner,
} from "./fund-countersigner.server";

function fakeDb(tables: Record<string, any[]>) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      const q: any = {
        select: () => q,
        eq: (column: string, value: unknown) => { rows = rows.filter((row) => row[column] === value); return q; },
        is: (column: string, value: unknown) => { rows = rows.filter((row) => (row[column] ?? null) === value); return q; },
        limit: () => q,
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      };
      return q;
    },
    auth: { admin: { getUserById: async (userId: string) => ({ data: { user: tables["auth.users"]?.find((user) => user.id === userId) ?? null } }) } },
  };
}

const primaryRows = () => ({
  fund_signatories: [{ offering_id: "fund", person_id: "primary-person", status: "active", is_primary: true }],
  persons: [{ id: "primary-person", user_id: null, email: "Dylan@example.com", legal_first_name: "Dylan", legal_last_name: "Delaney", merged_into_person_id: null }],
});

beforeEach(() => {
  mocks.isSigner.mockReset();
  mocks.db = fakeDb(primaryRows());
});

describe("fund countersigner resolution", () => {
  it("uses the active primary Person without requiring a login", async () => {
    await expect(primaryFundCountersigner("fund")).resolves.toMatchObject({
      userId: null,
      personId: "primary-person",
      email: "dylan@example.com",
      name: "Dylan Delaney",
      primaryFallback: true,
    });
    await expect(resolveDocumentFundCountersigner("fund", null)).resolves.toMatchObject({ userId: null, primaryFallback: true });
  });

  it("keeps an explicitly chosen authorized countersigner", async () => {
    mocks.isSigner.mockResolvedValue(true);
    mocks.db = fakeDb({
      ...primaryRows(),
      profiles: [{ user_id: "chosen-user", legal_name: "Chosen Signer", email: "chosen@example.com" }],
      "auth.users": [{ id: "chosen-user", email: "chosen@example.com" }],
    });
    await expect(resolveDocumentFundCountersigner("fund", "chosen-user")).resolves.toMatchObject({
      userId: "chosen-user",
      email: "chosen@example.com",
      name: "Chosen Signer",
      primaryFallback: false,
    });
  });

  it("does not silently replace an invalid explicit choice with the primary", async () => {
    mocks.isSigner.mockResolvedValue(false);
    await expect(resolveDocumentFundCountersigner("fund", "removed-user")).resolves.toBeNull();
  });

  it("rechecks the primary Person and exact email before an email-only reminder", async () => {
    await expect(isCurrentFundCountersigner("fund", { userId: null, email: "DYLAN@example.com" })).resolves.toBe(true);
    await expect(isCurrentFundCountersigner("fund", { userId: null, email: "someone-else@example.com" })).resolves.toBe(false);
  });

  it("requires an active primary assignment", async () => {
    mocks.db = fakeDb({ fund_signatories: [], persons: [] });
    await expect(primaryFundCountersigner("fund")).resolves.toBeNull();
  });
});
