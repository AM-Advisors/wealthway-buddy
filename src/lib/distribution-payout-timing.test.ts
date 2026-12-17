import { describe, expect, it } from "vitest";
import {
  investorTimingLabel,
  normalizePayoutDates,
  payoutGroups,
  payoutTimingError,
  payoutTimingLockedReason,
  payoutTimingSummary,
  payoutTimingValues,
} from "./distribution-payout-timing";

const lines = [
  { id: "a", netCents: 100_00, bankReady: true, paid: false },
  { id: "b", netCents: 200_00, bankReady: false, paid: false },
  { id: "c", netCents: 300_00, bankReady: true, paid: true },
  { id: "z", netCents: 0, bankReady: false, paid: false },
];

describe("payout timing choice", () => {
  it("requires one of the three choices", () => {
    expect(payoutTimingError({ timing: null })).toMatch(/Choose/);
    expect(payoutTimingError({ timing: "weekly" })).toMatch(/Choose/);
    expect(payoutTimingError({ timing: "as_ready" })).toBeNull();
  });
  it("set dates needs at least one real date", () => {
    expect(payoutTimingError({ timing: "set_dates", dates: [] })).toMatch(/at least one/);
    expect(payoutTimingError({ timing: "set_dates", dates: ["2027-02-30x"] })).toMatch(
      /valid date/,
    );
    expect(
      payoutTimingError({ timing: "set_dates", dates: ["2027-01-31", "2027-01-15"] }),
    ).toBeNull();
  });
  it("other needs a written instruction", () => {
    expect(payoutTimingError({ timing: "other", note: "  " })).toMatch(/Describe/);
    expect(payoutTimingError({ timing: "other", note: "Hold until escrow release" })).toBeNull();
  });
  it("stores dates sorted once each, and only what the choice uses", () => {
    expect(normalizePayoutDates(["2027-01-31", "2027-01-15", "2027-01-31", "bad"])).toEqual([
      "2027-01-15",
      "2027-01-31",
    ]);
    expect(
      payoutTimingValues({ timing: "set_dates", dates: ["2027-01-31", "2027-01-15"], note: "x" }),
    ).toEqual({
      timing: "set_dates",
      dates: ["2027-01-15", "2027-01-31"],
      note: null,
      plannedDate: "2027-01-15",
    });
    expect(payoutTimingValues({ timing: "as_ready", dates: ["2027-01-15"] }).dates).toEqual([]);
  });
});

describe("payout groups", () => {
  it("as ready: confirmed investors can be paid now, others wait", () => {
    const g = payoutGroups({ timing: "as_ready", today: "2027-01-10", approved: true, lines });
    expect(g.map((x) => [x.key, x.lineIds, x.totalCents])).toEqual([
      ["ready", ["a"], 100_00],
      ["waiting", ["b"], 200_00],
      ["paid", ["c"], 300_00],
    ]);
    expect(g[0]!.label).toBe("Ready to pay now");
  });
  it("never says ready to pay before approval", () => {
    const g = payoutGroups({ timing: "as_ready", today: "2027-01-10", approved: false, lines });
    expect(g[0]!.label).toBe("Bank details confirmed, waiting on approval");
  });
  it("set dates: ready investors go on the next date, later dates stay listed", () => {
    const g = payoutGroups({
      timing: "set_dates",
      dates: ["2027-01-31", "2027-01-15"],
      today: "2027-01-10",
      approved: true,
      lines,
    });
    expect(g.map((x) => [x.key, x.lineIds])).toEqual([
      ["date:2027-01-15", ["a"]],
      ["date:2027-01-31", []],
      ["waiting", ["b"]],
      ["paid", ["c"]],
    ]);
  });
  it("set dates: an investor not ready by a date moves to the next one", () => {
    const g = payoutGroups({
      timing: "set_dates",
      dates: ["2027-01-15", "2027-01-31"],
      today: "2027-01-20",
      approved: true,
      lines,
    });
    expect(g.map((x) => [x.key, x.lineIds])).toEqual([
      ["date:2027-01-31", ["a"]],
      ["waiting", ["b"]],
      ["paid", ["c"]],
    ]);
  });
  it("set dates: after the last date, ready investors are flagged", () => {
    const g = payoutGroups({
      timing: "set_dates",
      dates: ["2027-01-15"],
      today: "2027-02-01",
      approved: true,
      lines,
    });
    expect(g[0]).toMatchObject({ key: "ready_overdue", lineIds: ["a"] });
  });
  it("leaves out investors owed no cash", () => {
    const all = payoutGroups({
      timing: "other",
      today: "2027-01-10",
      approved: true,
      lines,
    }).flatMap((x) => x.lineIds);
    expect(all).not.toContain("z");
  });
});

describe("payout timing wording", () => {
  it("summarizes for the fund team", () => {
    expect(payoutTimingSummary({ timing: null, plannedDate: null })).toBe("Timing not chosen");
    expect(payoutTimingSummary({ timing: "set_dates", dates: ["2027-01-31", "2027-01-15"] })).toBe(
      "Jan 15, 2027, Jan 31, 2027",
    );
    expect(payoutTimingSummary({ timing: "other", note: "Hold until escrow release" })).toBe(
      "Hold until escrow release",
    );
  });
  it("never shows investors the manager's written instruction", () => {
    expect(investorTimingLabel({ timing: "other", today: "2027-01-10" })).toBe(
      "Timing to be confirmed by your fund",
    );
    expect(investorTimingLabel({ timing: "as_ready", today: "2027-01-10" })).toBe(
      "Paid once your bank details are confirmed",
    );
    expect(
      investorTimingLabel({
        timing: "set_dates",
        dates: ["2027-01-15", "2027-01-31"],
        today: "2027-01-20",
      }),
    ).toBe("Planned for Jan 31, 2027");
  });
  it("locks once every payment is recorded or the distribution is inactive", () => {
    expect(payoutTimingLockedReason("approved")).toBeNull();
    expect(payoutTimingLockedReason("completed")).toMatch(/no longer change/);
    expect(payoutTimingLockedReason("cancelled")).toMatch(/no longer active/);
  });
});
