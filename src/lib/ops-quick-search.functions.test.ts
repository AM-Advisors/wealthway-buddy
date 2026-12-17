import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  role: "operations",
  calls: [] as { table: string; method: string; args: unknown[] }[],
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const rows: Record<string, unknown>[] =
        table === "user_roles"
          ? [{ role: state.role }]
          : table === "persons"
            ? [
                {
                  id: "person",
                  user_id: null,
                  legal_first_name: "Casey",
                  legal_last_name: "Example",
                },
              ]
            : table === "profiles"
              ? [{ user_id: "manager-user", legal_name: "Casey Manager" }]
              : table === "fund_team_members"
                ? [
                    {
                      id: "manager-team",
                      user_id: null,
                      full_name: "Casey GP",
                      offering_id: "fund",
                      team_role: "gp",
                    },
                  ]
                : table === "client_contacts"
                  ? [
                      {
                        id: "contact",
                        user_id: null,
                        full_name: "Casey Contact",
                        client_id: "client",
                      },
                    ]
                  : [];
      const query = {
        select: (...args: unknown[]) => record("select", args),
        eq: (...args: unknown[]) => record("eq", args),
        is: (...args: unknown[]) => record("is", args),
        or: (...args: unknown[]) => record("or", args),
        order: (...args: unknown[]) => record("order", args),
        limit: (...args: unknown[]) => record("limit", args),
        ilike: (...args: unknown[]) => record("ilike", args),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: rows, error: null }).then(resolve),
      };
      function record(method: string, args: unknown[]) {
        state.calls.push({ table, method, args });
        return query;
      }
      return query;
    },
  },
}));

import { searchRecords } from "./ops-quick-search.server";
const search = (input: { data: { q: string }; context: { userId: string } }) =>
  searchRecords(input.context.userId, input.data.q);

describe("people quick search handler", () => {
  beforeEach(() => {
    state.role = "operations";
    state.calls = [];
  });
  it("searches all recorded person sources and opens managers before sign-in", async () => {
    const result = await search({ data: { q: "Casey" }, context: { userId: "viewer" } });
    expect(result.people.map((p) => p.name)).toEqual([
      "Casey Example",
      "Casey Manager",
      "Casey GP",
      "Casey Contact",
    ]);
    expect(result.people.find((p) => p.name === "Casey GP")?.url).toBe(
      "/ops/fund-manager/fund?who=t%3Amanager-team",
    );
    expect(result.people.find((p) => p.name === "Casey Manager")?.url).toBe(
      "/ops/people/manager-user",
    );
    expect(state.calls).toContainEqual({
      table: "fund_team_members",
      method: "is",
      args: ["removed_at", null],
    });
    expect(state.calls).toContainEqual({
      table: "client_contacts",
      method: "is",
      args: ["deactivated_at", null],
    });
  });
  it("refuses nonstaff callers before searching private records", async () => {
    state.role = "fund_manager";
    await expect(search({ data: { q: "Casey" }, context: { userId: "viewer" } })).rejects.toThrow(
      "Staff only",
    );
    expect(state.calls.every((call) => call.table === "user_roles")).toBe(true);
  });
  it("does not query all people for punctuation-only input", async () => {
    expect((await search({ data: { q: "...___" }, context: { userId: "viewer" } })).people).toEqual(
      [],
    );
    expect(state.calls.every((call) => call.table === "user_roles")).toBe(true);
  });
});
