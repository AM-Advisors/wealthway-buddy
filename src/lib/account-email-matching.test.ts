import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ email: "investor_name@example.test", verified: true, invites: [] as Record<string, unknown>[], writes: [] as string[], patterns: [] as string[], reads: [] as string[], claims: 0 }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  auth: { admin: { getUserById: async () => ({ data: { user: { email: fixture.email, email_confirmed_at: fixture.verified ? "2026-12-28" : null } } }) } },
  from: (table: string) => {
    let rows = table === "fund_invitations" ? fixture.invites : [];
    const chain: any = {
      select: () => { fixture.reads.push(table); return chain; }, eq: () => chain, is: () => chain, in: () => chain,
      ilike: (_column: string, pattern: string) => { fixture.patterns.push(pattern); return chain; },
      update: () => { fixture.writes.push(table); rows = []; return chain; },
      upsert: () => { fixture.writes.push(table); return chain; },
      then: (resolve: (value: unknown) => unknown) => resolve({ data: rows, error: null }),
    };
    return chain;
  },
} }));
vi.mock("@/lib/investor-record.server", () => ({ claimPreparedRecords: async () => { fixture.claims++; return { claimed: false }; } }));
import { connectAccount } from "./account-connect.server";

beforeEach(() => { fixture.email = "investor_name@example.test"; fixture.verified = true; fixture.invites = []; fixture.writes = []; fixture.patterns = []; fixture.reads = []; fixture.claims = 0; });
describe("account recovery uses exact verified invitation emails", () => {
  it("refuses a wildcard lookalike even if a data reader returns it", async () => {
    fixture.invites = [{ id: "wrong", email: "investorXname@example.test", invite_role: "fund_manager", offering_id: "other-fund" }];
    expect((await connectAccount("synthetic-login")).invitationsAccepted).toBe(0);
    expect(fixture.patterns).toEqual(["investor\\_name@example.test"]);
    expect(fixture.writes).toEqual([]);
  });
  it("retains exact case-insensitive invitation recognition", async () => {
    fixture.invites = [{ id: "right", email: "INVESTOR_NAME@example.test", invite_role: "fund_manager", offering_id: "synthetic-fund" }];
    expect((await connectAccount("synthetic-login")).invitationsAccepted).toBe(1);
    expect(fixture.writes).toEqual(["fund_managers", "user_roles", "fund_invitations"]);
  });
  it("invitations-only mode accepts manager invitations without reading investor records", async () => {
    fixture.invites = [{ id: "manager", email: "investor_name@example.test", invite_role: "fund_manager", offering_id: "synthetic-fund" }];
    expect((await connectAccount("synthetic-login", { investorRecords: false })).invitationsAccepted).toBe(1);
    expect(fixture.reads).toEqual(["fund_invitations"]);
    expect(fixture.claims).toBe(0);
  });
  it("never reads or claims invitations before email ownership is confirmed", async () => {
    fixture.verified = false;
    expect((await connectAccount("synthetic-login")).invitationsAccepted).toBe(0);
    expect(fixture.patterns).toEqual([]); expect(fixture.writes).toEqual([]);
  });
});