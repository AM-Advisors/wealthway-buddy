import { describe, expect, it } from "vitest";
import { alertTitle } from "@/lib/approval-alerts.server";
describe("approval alerts", () => {
  it("labels approvals and reviews", () => {
    expect(alertTitle({ title: "Fund launch", requiredAction: "approve" })).toBe("Approval needed: Fund launch");
    expect(alertTitle({ title: "KYC", requiredAction: "review" })).toBe("Review needed: KYC");
  });
});

import { bundleTitle, groupAlerts } from "./approval-alerts.server";
describe("bundled approval alerts", () => {
  it("groups by fund and tallies kinds of work", () => {
    const items = [
      ...Array.from({ length: 11 }, (_, n) => ({ id: `r${n}`, fundId: "f1", title: "Bank line to reconcile", requiredAction: "review" })),
      ...Array.from({ length: 20 }, (_, n) => ({ id: `e${n}`, fundId: "f1", title: "Accounting exception", requiredAction: "review" })),
      { id: "x", fundId: "f2", title: "Document", requiredAction: "approve" },
    ];
    const groups = groupAlerts(items);
    expect(groups.map((g) => g.length)).toEqual([31, 1]);
    expect(bundleTitle(groups[0]!)).toBe("Review needed: 31 items\n• 11 × Bank line to reconcile\n• 20 × Accounting exception");
    expect(bundleTitle(groups[1]!)).toBe("Approval needed: Document");
  });
});
