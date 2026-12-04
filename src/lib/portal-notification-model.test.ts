import { describe, expect, it } from "vitest";

import {
  coveredInvestmentIds,
  notificationList,
  outstandingAttentionItems,
  outstandingInvestmentTasks,
  portalNotificationReadsEnabled,
} from "@/lib/portal-notification-model";

describe("portal notification failure containment", () => {
  it("waits for protected reads on a new unverified manager", () => {
    expect(portalNotificationReadsEnabled({ state: "start", open: false, limited: false })).toBe(false);
  });

  it("loads for staff and fully verified managers or investors", () => {
    expect(portalNotificationReadsEnabled({ state: "approved", open: true, limited: false })).toBe(true);
    expect(portalNotificationReadsEnabled({ state: "staff", open: true, limited: false })).toBe(true);
  });

  it("allows the existing limited-review access without weakening verification", () => {
    expect(portalNotificationReadsEnabled({ state: "review", open: false, limited: true })).toBe(true);
  });

  it("fails closed while account status is unavailable", () => {
    expect(portalNotificationReadsEnabled(undefined)).toBe(false);
    expect(portalNotificationReadsEnabled({ message: "Forbidden" })).toBe(false);
  });

  it("turns an error object into no notifications instead of calling filter on it", () => {
    expect(notificationList({ message: "Forbidden" })).toEqual([]);
    expect(notificationList(null)).toEqual([]);
    expect(notificationList([{ id: "n1", read_at: null }])).toHaveLength(1);
  });

  it("contains malformed investment, attention and assignment response shapes", () => {
    const covered = coveredInvestmentIds({ message: "Forbidden" });
    expect(outstandingAttentionItems({ message: "Forbidden" }, covered)).toEqual([]);
    expect(outstandingInvestmentTasks({ message: "Forbidden" })).toEqual([]);
  });

  it("keeps valid work while removing investments already covered by Home", () => {
    const covered = coveredInvestmentIds([{ id: "investment-1" }]);
    const needs = outstandingAttentionItems({ groups: { needs_you: [
      { id: "a", sourceTable: "investor_onboardings", sourceId: "investment-1" },
      { id: "b", sourceTable: "staff_tasks", sourceId: "task-1" },
    ] } }, covered);
    expect(needs.map((item) => item.id)).toEqual(["b"]);

    const tasks = outstandingInvestmentTasks([{ id: "investment-1", fundName: "Example Fund", outstandingTasks: [{ key: "tax", actionable: true }] }]);
    expect(tasks[0]).toMatchObject({ id: "investment-1:tax", fundName: "Example Fund", href: "/investment/investment-1", actionable: true });
  });
});
