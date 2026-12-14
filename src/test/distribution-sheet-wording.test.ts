import { describe, it, expect, vi } from "vitest";
vi.mock("@/assets/logo-navy.png.asset.json", () => ({ default: { url: "data:," } }));
import { buildDistributionSheetPdf } from "@/components/distribution-sheet-pdf";

const batch = { id: "b1", title: "Rumpl Sale", kind: "cash", paymentDate: null, cashCents: 6581590, status: "draft", harmoniousFeeCents: 0, custodianCostCents: 0, preparedAt: "2026-12-10", actualSentDates: [] as string[] };
const rows = [{ investor: "A", ownershipPct: 100, cashCents: 6581590, withholdingCents: 0, netCents: 6581590, paidInCents: 37500000, priorDistributionsCents: 0 }];
const extra = { fundName: "Trail Post", carry: { pct: 20, returnOfCapitalFirst: true }, approvals: [] };
async function text(b: typeof batch) {
  const { blob } = await buildDistributionSheetPdf(b, rows, { hasCash: true, hasShares: false }, [], extra);
  return Buffer.from(await blob.arrayBuffer()).toString("latin1");
}
describe("distribution sheet wording", () => {
  it("draft reads as proposed with no payout date", async () => {
    const t = await text(batch);
    expect(t).toContain("Proposed distribution to investors");
    expect(t).toContain("To be confirmed with fund manager");
    expect(t).toContain("Not recorded");
    expect(t).toContain("If paid as proposed");
    expect(t).not.toContain("December 10, 2026, ");
  });
  it("paid distribution keeps actual dates and paid wording", async () => {
    const t = await text({ ...batch, status: "completed", actualSentDates: ["2026-12-20"] });
    expect(t).toContain("Distributed to investors");
    expect(t).toContain("December 20, 2026");
    expect(t).not.toContain("If paid as proposed");
  });
});
