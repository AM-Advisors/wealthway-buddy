import { describe, expect, it, vi } from "vitest";

const drawn = vi.hoisted(() => [] as string[]);
const wrapped = vi.hoisted(() => [] as { text: string; width: number }[]);
const constructions = vi.hoisted(() => [] as { orientation?: string }[]);
const placements = vi.hoisted(() => [] as { text: string; page: number }[]);

vi.mock("jspdf", () => {
  class FakeDoc {
    page = 1;
    constructor(options: { orientation?: string }) { constructions.push(options); }
    internal = { pageSize: { getWidth: () => 792, getHeight: () => 612 } };
    setFont() {}
    setFontSize() {}
    setTextColor() {}
    setDrawColor() {}
    setLineWidth() {}
    setFillColor() {}
    rect() {}
    roundedRect() {}
    line() {}
    addImage() {}
    addPage() { this.page++; }
    getImageProperties() { return { width: 200, height: 80 }; }
    splitTextToSize(t: string, width: number) { wrapped.push({ text: String(t), width }); return [String(t)]; }
    text(t: unknown) {
      const text = Array.isArray(t) ? t.join(" ") : String(t);
      drawn.push(text); placements.push({ text, page: this.page });
    }
    setGState() {}
    output() { return new Blob([""]); }
  }
  return { jsPDF: FakeDoc };
});

import { buildDistributionSheetPdf } from "@/components/distribution-sheet-pdf";

const batch = {
  id: "b1", title: "Rumpl Sale", kind: "cash", paymentDate: "2026-11-13",
  cashCents: 6581590, status: "draft", harmoniousFeeCents: 200000, custodianCostCents: 0,
};

const rows = [{ investor: "Hippo", ownershipPct: 29.3, cashCents: 1930599, withholdingCents: 0, netCents: 1930599, paidInCents: 10245000 }];

describe("distribution sheet PDF", () => {
  it("keeps eleven investors and totals together after the summary pages", async () => {
    placements.length = 0;
    const roster = Array.from({ length: 11 }, (_, i) => ({ ...rows[0]!, investor: `Fictional investor ${i + 1}` }));
    await buildDistributionSheetPdf(batch, roster, { hasCash: true, hasShares: false });
    const investorPages = roster.map((r) => placements.find((p) => p.text === r.investor)?.page);
    expect(investorPages.every((p) => p != null)).toBe(true);
    expect(new Set(investorPages).size).toBe(1);
    expect(investorPages[0]).toBeGreaterThan(1);
    expect(placements.find((p) => p.text === "Totals")?.page).toBe(investorPages[0]);
  });
  it("keeps planned, prepared and actual distribution dates separate", async () => {
    drawn.length = 0;
    await buildDistributionSheetPdf(
      { ...batch, preparedAt: "2026-12-10", paymentDate: "2026-12-15", actualSentDates: ["2026-12-16"] } as never,
      rows as never, { hasCash: true, hasShares: false }, [],
    );
    const text = drawn.join("\n");
    expect(text).toContain("PLANNED DISTRIBUTION");
    expect(text).toContain("December 15, 2026");
    expect(text).toContain("Prepared date");
    expect(text).toContain("December 10, 2026");
    expect(text).toContain("Actual distribution date(s)");
    expect(text).toContain("December 16, 2026");
  });

  it("does not turn a prepared or planned date into an actual payment", async () => {
    drawn.length = 0;
    await buildDistributionSheetPdf(
      { ...batch, preparedAt: "2026-12-10", actualSentDates: [] } as never,
      rows as never, { hasCash: true, hasShares: false }, [],
    );
    const text = drawn.join("\n");
    expect(text).toContain("Actual distribution date(s)\nNot recorded");
    expect(text).toContain("Prepared date\nDecember 10, 2026");
  });

  it("gives the widest investor table a landscape page and a full name column", async () => {
    wrapped.length = 0;
    constructions.length = 0;
    const longName = "An investor with a long legal name";
    await buildDistributionSheetPdf(
      { ...batch, saleShareCount: 168845 } as never,
      [{ ...rows[0]!, investor: longName }] as never,
      { hasCash: true, hasShares: true },
      [],
    );
    expect(constructions[0]?.orientation).toBe("landscape");
    expect(wrapped.find((entry) => entry.text === longName)?.width).toBeGreaterThanOrEqual(110);
    expect(wrapped.find((entry) => entry.text === "Gain / (unreturned)")?.width).toBeGreaterThan(0);
  });

  it("prints preparation and approval dates without internal names", async () => {
    drawn.length = 0;
    await buildDistributionSheetPdf(
      batch as never,
      rows as never,
      { hasCash: true, hasShares: false },
      [],
      {
        fundName: "Trail Post Ventures RB LP",
        carry: null,
        approvals: [
          { step: "Prepared", by: null, at: "2026-11-13" },
          { step: "Fund manager approved", by: null, at: "2026-11-14" },
        ],
      },
    );

    const text = drawn.join("\n");
    expect(text).toContain("November 13, 2026");
    expect(text).not.toContain("Recorded");
    expect(text).toContain("November 14, 2026");
  });
});
