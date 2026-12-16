import { describe, expect, it } from "vitest";
import { checkClassSplit, feeClassParts, shareAcrossParts, splitInSync, splitLabel } from "./class-split";
import { buildFundCapTable } from "./fund-cap-table";
import { resolveEconomics } from "./investor-economics-model";

const roas = [
  {
    key: "series_a_1",
    name: "Series A-1",
    minInvestmentCents: 5_000_000,
    maxInvestmentCents: 10_000_000,
  },
  {
    key: "series_a_2",
    name: "Series A-2",
    minInvestmentCents: 10_000_000,
    maxInvestmentCents: 20_000_000,
  },
  { key: "series_b", name: "Series B", minInvestmentCents: 25_000_000, maxInvestmentCents: null },
];
const mark = [
  { classKey: "series_a_1", amountCents: 5_000_000 },
  { classKey: "series_b", amountCents: 5_000_000 },
];
const check = (
  parts = mark,
  investmentCents: number | null = 10_000_000,
  hasMultipleClasses = true,
) => checkClassSplit({ hasMultipleClasses, classes: roas, investmentCents, parts });

describe("one investment in two classes", () => {
  it("accepts two classes that add up to the investment", () => expect(check().ok).toBe(true));
  it("judges each part against its own class range, not the total", () =>
    expect(check()).toEqual({ ok: true, outsideRange: ["Series B"] }));
  it("refuses when the parts do not add up to the investment amount", () => {
    const r = check(mark, 5_000_000);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("$100,000");
  });
  it("needs at least two classes", () => expect(check([mark[0]!]).ok).toBe(false));
  it("refuses the same class twice", () => expect(check([mark[0]!, mark[0]!]).ok).toBe(false));
  it("refuses a class the fund does not have", () =>
    expect(check([mark[0]!, { classKey: "series_z", amountCents: 5_000_000 }]).ok).toBe(false));
  it("refuses zero or negative amounts", () =>
    expect(check([mark[0]!, { classKey: "series_b", amountCents: 0 }], 5_000_000).ok).toBe(false));
  it("refuses a fund without multiple classes", () =>
    expect(check(mark, 10_000_000, false).ok).toBe(false));
  it("flags a split that no longer matches a changed investment amount", () => {
    expect(splitInSync(mark, 10_000_000)).toBe(true);
    expect(splitInSync(mark, 12_000_000)).toBe(false);
  });
  it("labels each class with its amount", () =>
    expect(splitLabel(mark, (k) => roas.find((c) => c.key === k)?.name ?? k)).toBe(
      "Series A-1 $50,000 · Series B $50,000",
    ));
  it("shares money received without losing a cent", () => {
    const thirds = [
      { classKey: "a", amountCents: 1 },
      { classKey: "b", amountCents: 1 },
      { classKey: "c", amountCents: 1 },
    ];
    const shares = shareAcrossParts(10_000, thirds);
    expect(shares.reduce((s, x) => s + x, 0)).toBe(10_000);
  });
});

describe("cap table with a two-class investor", () => {
  const terms = { managementFeePercent: null, carryPercent: null, preferredReturnPercent: null };
  const inv = {
    id: "mark",
    investorName: "Investor (fictional)",
    profileName: null,
    classKey: null,
    stage: "funded",
    fundingStatus: "funded",
    commitmentCents: 10_000_000,
    acceptedCents: null,
    fundedCents: 10_000_000,
    units: null,
    removed: false,
  };
  it("shows one line per class and counts the investor once", () => {
    const t = buildFundCapTable([{ ...inv, classParts: mark }], {}, terms, []);
    expect(t.rows.map((r) => [r.classKey, r.commitmentCountedCents, r.fundedCountedCents])).toEqual(
      [
        ["series_a_1", 5_000_000, 5_000_000],
        ["series_b", 5_000_000, 5_000_000],
      ],
    );
    expect(t.totals).toEqual({ investors: 1, commitCents: 10_000_000, fundedCents: 10_000_000 });
    expect(t.classes.map((c) => c.commitCents)).toEqual([5_000_000, 5_000_000]);
  });
  it("keeps one line marked for review when the parts no longer add up", () => {
    const t = buildFundCapTable(
      [{ ...inv, commitmentCents: 12_000_000, classParts: mark }],
      {},
      terms,
      [],
    );
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0]?.classKey).toBe("Split needs review");
    expect(t.totals.commitCents).toBe(12_000_000);
  });
});

describe("fees for a two-class investor", () => {
  const classes = [
    { key: "a", name: "A", fee: 2, carry: 20 },
    { key: "b", name: "B", fee: 0, carry: 20 },
  ];
  const row = (classKeys: string[]) =>
    resolveEconomics(
      { fee: 1, carry: 10 },
      classes,
      [{ id: "i", investor: "I", classKey: null, classKeys, stage: "funded" }],
      [],
    )[0]!;
  it("never shows one fee when the classes charge different fees", () => {
    const r = row(["a", "b"]);
    expect(r.fee).toBeNull();
    expect(r.carry).toBe(20);
    expect(r.className).toBe("A + B");
  });
});

describe("class parts for fees", () => {
  const ids = new Map([["series_a_1", ["a1-v1", "a1-v2"]]]);
  it("keeps each class's amount and every record of that class", () => {
    expect(feeClassParts(mark, 10_000_000, ids)).toEqual({
      ok: true,
      parts: [
        { classKey: "series_a_1", amountCents: 5_000_000, classIds: ["a1-v1", "a1-v2"] },
        { classKey: "series_b", amountCents: 5_000_000, classIds: [] },
      ],
    });
  });
  it("refuses a division that no longer adds up, and leaves undivided investments alone", () => {
    expect(feeClassParts(mark, 12_000_000, ids).ok).toBe(false);
    expect(feeClassParts([], 12_000_000, ids)).toEqual({ ok: true, parts: [] });
  });
});

describe("fee view for a divided investor", () => {
  const classes = [
    { key: "series_a_1", name: "Series A-1", fee: 2, carry: 0, pref: 16 },
    { key: "series_b", name: "Series B", fee: 2, carry: 0, pref: 0 },
  ];
  const investor = { id: "i", investor: "Mark", classKey: null, parts: mark, amountCents: 10_000_000, stage: "closed" };
  it("shows one line per class with its amount and its own preferred return", () => {
    const rows = resolveEconomics({ fee: 1, carry: 10, pref: 8 }, classes, [investor], []);
    expect(rows.map((r) => [r.onboardingId, r.className, r.amountCents, r.fee, r.carry, r.pref])).toEqual([
      ["i", "Series A-1", 5_000_000, 2, 0, 16],
      ["i", "Series B", 5_000_000, 2, 0, 0],
    ]);
  });
  it("applies an active side letter to both class lines", () => {
    const rows = resolveEconomics({ fee: 1, carry: 10 }, classes, [investor], [{ id: "l", onboardingId: "i", status: "active", fee: 0, carry: null }]);
    expect(rows.map((r) => [r.fee, r.carry, r.source])).toEqual([[0, 0, "Side letter"], [0, 0, "Side letter"]]);
  });
});
