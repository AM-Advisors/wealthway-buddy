import { describe, expect, it, vi } from "vitest";
import { countSentCloseRequests } from "./staff-directory.server";

function database(statuses: string[], error: unknown = null) {
  const neq = vi.fn(async (column: string, excluded: string) => {
    expect(column).toBe("status");
    return { count: statuses.filter((status) => status !== excluded).length, error };
  });
  const select = vi.fn(() => ({ neq }));
  const from = vi.fn(() => ({ select }));
  return { from, select, neq };
}

describe("dashboard close requests match the sent-request list", () => {
  it("counts zero when the only two requests are unsubmitted drafts", async () => {
    expect(await countSentCloseRequests(database(["draft", "draft"]))).toBe(0);
  });

  it("counts submitted requests and review history but not drafts", async () => {
    const statuses = ["draft", "submitted", "in_review", "approved", "rejected", "completed"];
    expect(await countSentCloseRequests(database(statuses))).toBe(5);
  });

  it("counts zero when no requests exist", async () => {
    expect(await countSentCloseRequests(database([]))).toBe(0);
  });

  it("uses an exact database count rather than a capped row list", async () => {
    const db = database(Array.from({ length: 1200 }, () => "submitted"));
    expect(await countSentCloseRequests(db)).toBe(1200);
    expect(db.from).toHaveBeenCalledWith("fund_close_requests");
    expect(db.select).toHaveBeenCalledWith("id", { count: "exact", head: true });
    expect(db.neq).toHaveBeenCalledWith("status", "draft");
  });

  it("reports a failed count instead of falsely displaying zero", async () => {
    await expect(countSentCloseRequests(database([], { message: "private provider error" })))
      .rejects.toThrow("Unable to load the close request count.");
  });
});