import { describe, expect, it } from "vitest";
import { testApplicationIds } from "./test-investor-visibility.server";

describe("exact-investment test visibility", () => {
  it("reads every page and hides only linked test applications", async () => {
    const filters: unknown[][] = [];
    const offsets: number[] = [];
    const pages = [[{ application_id: "test-app" }, { application_id: null }], [{ application_id: "another-test" }], []];
    const query = {
      select: () => query,
      eq: (...args: unknown[]) => { filters.push(args); return query; },
      order: () => query,
      range: async (start: number) => { offsets.push(start); return { data: pages.shift(), error: null }; },
    };
    const hidden = await testApplicationIds({ from: () => query }, "fund-a");
    expect([...hidden]).toEqual(["test-app", "another-test"]);
    expect(hidden.has("same-person-real-app")).toBe(false);
    expect(filters).toContainEqual(["offering_id", "fund-a"]);
    expect(filters).toContainEqual(["is_test_investor", true]);
    expect(offsets).toEqual([0, 2, 3]);
  });
  it("refuses a partial result when the visibility read fails", async () => {
    const query = {
      select: () => query, eq: () => query, order: () => query,
      range: async () => ({ data: null, error: new Error("unavailable") }),
    };
    await expect(testApplicationIds({ from: () => query }, "fund-a")).rejects.toThrow("Test investor visibility could not be checked");
  });
});