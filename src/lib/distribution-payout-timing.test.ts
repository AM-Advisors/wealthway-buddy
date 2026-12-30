import { describe, expect, it } from "vitest";
import {
  investorDateOptions,
  payoutDateChoiceError,
  investorTimingLabel,
  normalizePayoutDates,
  payoutGroups,
  payoutDateGroups,
  payoutTimingError,
  payoutTimingLockedReason,
  payoutTimingSummary,
  payoutTimingValues,
  addPayoutDate,
  teamDateOptions,
  payoutGroupError,
  payoutGroupLabel,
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
  it("set dates: with no choice, ready investors go on the next date and later dates stay listed", () => {
    const g = payoutGroups({
      timing: "set_dates",
      dates: ["2027-01-31", "2027-01-15"],
      today: "2027-01-10",
      approved: true,
      lines,
    });
    expect(g.map((x) => [x.key, x.lineIds])).toEqual([
      ["date:2027-01-15:default_ready", ["a"]],
      ["date:2027-01-31:empty", []],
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
      ["date:2027-01-31:default_ready", ["a"]],
      ["waiting", ["b"]],
      ["paid", ["c"]],
    ]);
  });
  it("set dates: an investor's chosen date is honored, ready or not", () => {
    const chosen = [
      { ...lines[0]!, choice: "2027-01-31" },
      { ...lines[1]!, choice: "2027-01-15" },
    ];
    const g = payoutGroups({
      timing: "set_dates",
      dates: ["2027-01-15", "2027-01-31"],
      today: "2027-01-10",
      approved: true,
      lines: chosen,
    });
    expect(g.map((x) => [x.key, x.lineIds])).toEqual([
      ["date:2027-01-15:chosen_waiting", ["b"]],
      ["date:2027-01-31:chosen_ready", ["a"]],
    ]);
  });
  it("set dates: a chosen date that passed moves the investor to the next date", () => {
    const g = payoutGroups({
      timing: "set_dates",
      dates: ["2027-01-15", "2027-01-31"],
      today: "2027-01-20",
      approved: true,
      lines: [{ ...lines[1]!, choice: "2027-01-15" }],
    });
    expect(g.map((x) => [x.key, x.lineIds])).toEqual([["date:2027-01-31:moved", ["b"]]]);
  });
  it("set dates: a chosen date the fund removed needs a new date", () => {
    const g = payoutGroups({
      timing: "set_dates",
      dates: ["2027-01-31"],
      today: "2027-01-10",
      approved: true,
      lines: [{ ...lines[0]!, choice: "2027-01-15" }],
    });
    expect(g.map((x) => [x.key, x.lineIds])).toEqual([
      ["date:2027-01-31:empty", []],
      ["needs_new_date", ["a"]],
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

describe("investor date choice", () => {
  const base = {
    timing: "set_dates",
    dates: ["2027-01-15", "2027-01-31"],
    investorsChoose: true,
    byInvestor: true,
    today: "2027-01-10",
    paid: false,
  };
  it("accepts one of the fund's upcoming dates", () => {
    expect(payoutDateChoiceError({ ...base, date: "2027-01-31" })).toBeNull();
  });
  it("refuses a date the fund did not set, or one that passed", () => {
    expect(payoutDateChoiceError({ ...base, date: "2027-01-20" })).toMatch(/one of the fund/);
    expect(payoutDateChoiceError({ ...base, today: "2027-01-20", date: "2027-01-15" })).toMatch(
      /passed/,
    );
  });
  it("lets an investor change only until the day before", () => {
    expect(payoutDateChoiceError({ ...base, today: "2027-01-15", date: "2027-01-15" })).toMatch(
      /later date/,
    );
    expect(
      payoutDateChoiceError({
        ...base,
        today: "2027-01-15",
        currentChoice: "2027-01-15",
        date: "2027-01-31",
      }),
    ).toMatch(/today/);
    expect(
      payoutDateChoiceError({
        ...base,
        today: "2027-01-14",
        currentChoice: "2027-01-15",
        date: "2027-01-31",
      }),
    ).toBeNull();
  });
  it("refuses investors when the fund keeps the choice, but not the fund team", () => {
    expect(payoutDateChoiceError({ ...base, investorsChoose: false, date: "2027-01-31" })).toMatch(
      /Your fund sets/,
    );
    expect(
      payoutDateChoiceError({
        ...base,
        investorsChoose: false,
        byInvestor: false,
        date: "2027-01-31",
      }),
    ).toBeNull();
  });
  it("refuses once paid, and when the distribution has no set dates", () => {
    expect(payoutDateChoiceError({ ...base, paid: true, date: "2027-01-31" })).toMatch(
      /already recorded/,
    );
    expect(payoutDateChoiceError({ ...base, timing: "as_ready", date: "2027-01-31" })).toMatch(
      /not paid on set dates/,
    );
  });
  it("offers investors only dates from tomorrow on", () => {
    expect(investorDateOptions({ ...base, today: "2027-01-15" })).toEqual(["2027-01-31"]);
    expect(investorDateOptions({ ...base, investorsChoose: false })).toEqual([]);
  });
  it("tells the investor their date, or to choose again", () => {
    expect(
      investorTimingLabel({
        timing: "set_dates",
        dates: base.dates,
        today: "2027-01-10",
        choice: "2027-01-31",
      }),
    ).toBe("Your payment date: Jan 31, 2027");
    expect(
      investorTimingLabel({
        timing: "set_dates",
        dates: ["2027-01-31"],
        today: "2027-01-10",
        choice: "2027-01-15",
      }),
    ).toMatch(/Choose a new payment date/);
  });
});

describe("teamDateOptions and addPayoutDate", () => {
  it("gives fund managers and Harmonious today and future set dates for unpaid lines only", () => {
    expect(teamDateOptions({ timing: "set_dates", dates: ["2026-12-28", "2026-12-29", "2027-01-05"], today: "2026-12-29", paid: false })).toEqual(["2026-12-29", "2027-01-05"]);
    expect(teamDateOptions({ timing: "set_dates", dates: ["2026-12-29", "2027-01-05"], today: "2026-12-29", paid: true })).toEqual([]);
    expect(teamDateOptions({ timing: "as_ready", dates: ["2027-01-05"], today: "2026-12-29", paid: false })).toEqual([]);
  });
  it("adds a valid new date in sorted order and rejects duplicates or invalid dates", () => {
    expect(addPayoutDate(["2027-01-15", "2026-12-30"], "2027-01-05")).toEqual({ dates: ["2026-12-30", "2027-01-05", "2027-01-15"], error: null });
    expect(addPayoutDate(["2026-12-30"], "2026-12-30").error).toMatch(/already/);
    expect(addPayoutDate(["2026-12-30"], "not-a-date").error).toMatch(/valid date/);
  });
});

describe("team payment groups", () => {
  const picked = [
    { id: "n1", netCents: 100_00, bankReady: true, paid: false, group: "now" },
    { id: "n2", netCents: 50_00, bankReady: false, paid: false, group: "now" },
    { id: "d1", netCents: 200_00, bankReady: true, paid: false, choice: "2027-01-05" },
    { id: "r1", netCents: 300_00, bankReady: true, paid: false },
    { id: "p1", netCents: 400_00, bankReady: true, paid: true, group: "now" },
  ];
  it("puts investors marked pay now first, apart from everyone else", () => {
    const g = payoutGroups({ timing: "as_ready", today: "2026-12-30", approved: true, lines: picked });
    expect(g[0]).toMatchObject({ key: "now:ready", heading: "Paying now", lineIds: ["n1"], totalCents: 100_00 });
    expect(g[1]).toMatchObject({ key: "now:waiting", lineIds: ["n2"] });
    expect(g.find((x) => x.key === "ready")?.lineIds).toEqual(["r1"]);
  });
  it("groups a team-set date even when the distribution is not paid on set dates", () => {
    const g = payoutGroups({ timing: "as_ready", today: "2026-12-30", approved: true, lines: picked });
    expect(g.find((x) => x.date === "2027-01-05")).toMatchObject({ lineIds: ["d1"], totalCents: 200_00 });
  });
  it("a paid investor stays in Paid, never in a group", () => {
    const g = payoutGroups({ timing: "as_ready", today: "2026-12-30", approved: true, lines: picked });
    expect(g.filter((x) => x.lineIds.includes("p1")).map((x) => x.key)).toEqual(["paid"]);
  });
  it("each investor appears in exactly one group", () => {
    for (const timing of ["as_ready", "set_dates", "other", null]) {
      const g = payoutGroups({ timing, dates: ["2027-01-05"], today: "2026-12-30", approved: true, lines: picked });
      const ids = g.flatMap((x) => x.lineIds).sort();
      expect(ids).toEqual(["d1", "n1", "n2", "p1", "r1"]);
    }
  });
  it("refuses a past date and an empty selection", () => {
    expect(payoutGroupError({ action: "date", date: "2026-12-29", today: "2026-12-30", count: 2 })).toMatch(/passed/);
    expect(payoutGroupError({ action: "now", today: "2026-12-30", count: 0 })).toMatch(/Tick/);
    expect(payoutGroupError({ action: "date", date: "2027-01-05", today: "2026-12-30", count: 1 })).toBeNull();
    expect(payoutGroupError({ action: "now", today: "2026-12-30", count: 3 })).toBeNull();
  });
  it("combines each date's ready and waiting investors for one wire download", () => {
    const groups = payoutDateGroups({
      timing: "as_ready", today: "2026-12-30", approved: true,
      lines: [
        { id: "ready", netCents: 100_00, bankReady: true, paid: false, choice: "2027-01-05" },
        { id: "waiting", netCents: 200_00, bankReady: false, paid: false, choice: "2027-01-05" },
        { id: "later", netCents: 400_00, bankReady: true, paid: false, choice: "2027-01-06" },
        { id: "paid", netCents: 800_00, bankReady: true, paid: true, choice: "2027-01-05" },
        { id: "now", netCents: 1_600_00, bankReady: true, paid: false, group: "now", choice: "2027-01-05" },
      ],
    });
    expect(groups).toEqual([
      { date: "2027-01-05", lineIds: ["ready", "waiting"], totalCents: 300_00 },
      { date: "2027-01-06", lineIds: ["later"], totalCents: 400_00 },
    ]);
  });
  it("uses the next set date for ready investors who have not chosen one", () => {
    const groups = payoutDateGroups({
      timing: "set_dates", dates: ["2027-01-05", "2027-01-06"], today: "2027-01-01", approved: true,
      lines: [
        { id: "default", netCents: 100_00, bankReady: true, paid: false },
        { id: "chosen", netCents: 200_00, bankReady: true, paid: false, choice: "2027-01-06" },
        { id: "waiting", netCents: 400_00, bankReady: false, paid: false },
      ],
    });
    expect(groups).toEqual([
      { date: "2027-01-05", lineIds: ["default"], totalCents: 100_00 },
      { date: "2027-01-06", lineIds: ["chosen"], totalCents: 200_00 },
    ]);
  });
  it("labels the investor's row", () => {
    expect(payoutGroupLabel({ group: "now", choice: null })).toBe("Paying now");
    expect(payoutGroupLabel({ choice: "2027-01-05" })).toBe("Pay on Jan 5, 2027");
    expect(payoutGroupLabel({})).toBeNull();
  });
});
