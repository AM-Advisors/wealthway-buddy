import { describe, expect, it } from "vitest";
import { fmtDate } from "@/components/fund-tabs/shared";
describe("fund date display", () => {
  it("shows a date-only value as the same calendar day in any time zone", () => {
    expect(fmtDate("2026-06-01")).toBe("Jun 1, 2026");
  });
});
