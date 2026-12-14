import { describe, expect, it, vi } from "vitest";

const drawn = vi.hoisted(() => [] as string[]);

vi.mock("jspdf", () => {
  class FakeDoc {
    internal = { pageSize: { getWidth: () => 612, getHeight: () => 792 } };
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
    addPage() {}
    getImageProperties() { return { width: 200, height: 80 }; }
    splitTextToSize(t: string) { return [String(t)]; }
    text(t: unknown) { drawn.push(Array.isArray(t) ? t.join(" ") : String(t)); }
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
