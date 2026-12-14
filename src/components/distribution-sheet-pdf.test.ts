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
  it("prints the prepared date instead of a person's name, and still prints approver names", async () => {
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
          { step: "Fund manager approved", by: "Nick Manager", at: "2026-11-14" },
        ],
      },
    );

    const text = drawn.join("\n");
    expect(text).toContain("November 13, 2026");
    expect(text).not.toContain("Recorded");
    expect(text).toContain("Nick Manager");
  });
});
