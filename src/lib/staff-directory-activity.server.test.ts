import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ inserts: 0, rows: [] as Record<string, unknown>[] }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      expect(table).toBe("staff_activity_events");
      return {
        insert: async (rows: Record<string, unknown> | Record<string, unknown>[]) => {
          state.inserts += 1;
          state.rows.push(...(Array.isArray(rows) ? rows : [rows]));
          return { error: null };
        },
      };
    },
  },
}));

import { logActivities, logActivity } from "./staff-directory.server";

describe("grouped activity evidence", () => {
  beforeEach(() => {
    state.inserts = 0;
    state.rows = [];
  });

  it("writes a browser batch in one insert using only the verified user id", async () => {
    await logActivities("verified-user", [
      { kind: "page", path: "/ops/funds", label: "Funds" },
      { kind: "click", path: "/ops/funds", label: "Open fund" },
    ]);
    expect(state.inserts).toBe(1);
    expect(state.rows).toEqual([
      { user_id: "verified-user", kind: "page", path: "/ops/funds", label: "Funds" },
      { user_id: "verified-user", kind: "click", path: "/ops/funds", label: "Open fund" },
    ]);
  });

  it("keeps the single-event writer compatible", async () => {
    await logActivity("verified-user", "action", "/ops/tasks", "Complete task");
    expect(state.inserts).toBe(1);
    expect(state.rows[0]).toMatchObject({
      user_id: "verified-user",
      kind: "action",
      label: "Complete task",
    });
  });

  it("does not open a database connection for an empty batch", async () => {
    await logActivities("verified-user", []);
    expect(state.inserts).toBe(0);
  });
});
