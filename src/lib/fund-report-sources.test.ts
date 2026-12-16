import { describe, expect, it } from "vitest";
import { reportSources } from "./fund-report-model";

const books = {
  cash: 166_200_00,
  investments_fv: 450_000_00,
  investments_cost: 400_000_00,
  liabilities: 2_000_00,
  contributions: 100_000_00,
  distributions: 20_000_00,
  income: 1_200_00,
  management_fee: 10_000_00,
  fund_expenses: 0,
};

describe("report figures come from the books", () => {
  it("uses the books when nothing is typed and labels each figure From the books", () => {
    const r = reportSources({}, books, {});
    expect(r.inputs["cash"]).toBe(166_200_00);
    expect(r.sources["cash"]).toEqual({
      source: "books",
      booksCents: 166_200_00,
      valueCents: 166_200_00,
      note: null,
    });
    expect(r.sources["receivables"]).toBeUndefined();
  });
  it("refuses a changed figure without a note", () => {
    expect(() => reportSources({ cash: 170_000_00 }, books, {})).toThrow(
      /Cash differs from the books/,
    );
    expect(() => reportSources({ cash: 170_000_00 }, books, { cash: "ok" })).toThrow();
  });
  it("keeps the books figure, the adjusted figure and the note together", () => {
    const r = reportSources({ cash: 170_000_00 }, books, {
      cash: "Deposit in transit on the last day",
    });
    expect(r.sources["cash"]).toEqual({
      source: "adjusted",
      booksCents: 166_200_00,
      valueCents: 170_000_00,
      note: "Deposit in transit on the last day",
    });
  });
  it("ignores a note when the figure matches the books", () => {
    expect(
      reportSources({ cash: 166_200_00 }, books, { cash: "No change really" }).sources["cash"]
        ?.source,
    ).toBe("books");
  });
  it("labels receivables and other assets as entered", () => {
    const r = reportSources({ receivables: 5_000_00 }, books, {});
    expect(r.sources["receivables"]).toEqual({
      source: "entered",
      booksCents: null,
      valueCents: 5_000_00,
      note: null,
    });
    expect(r.inputs["other_assets"]).toBeUndefined();
  });
});
