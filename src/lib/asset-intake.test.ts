import { describe, expect, it } from "vitest";
import { assetBankTotals, assetIdForLabel, blankIntake, intakeAsset, intakeDifferences, intakeFieldValue, mergeIntake, normalizeAssetIntake, possibleDuplicates } from "@/lib/asset-intake";

const reading = (over: Record<string, unknown> = {}) => normalizeAssetIntake({
  assetName: { value: "Recuro Health Series B", source: "p. 1" },
  issuerName: { value: "Recuro Health, Inc.", source: "p. 1" },
  assetClass: { value: "private_preferred", source: "p. 2" },
  instrument: { value: "Series B Preferred Stock", source: "p. 2" },
  acquisitionDate: { value: "2024-06-07", source: "p. 14" },
  cost: { value: "$300,000.00", source: "p. 3" },
  quantity: { value: null, source: null },
  ownershipPct: { value: null, source: null },
  documentKind: "purchase_agreement",
  reviewPoints: [],
  ...over,
});

describe("asset intake reading", () => {
  it("keeps stated answers with their page and leaves unstated ones out", () => {
    const r = reading();
    expect(r.values.cost).toBe("300000");
    expect(r.sources.cost).toBe("p. 3");
    expect(r.values.quantity).toBeUndefined();
    expect(r.documentKind).toBe("purchase_agreement");
  });
  it("drops answers that are not in an acceptable form instead of guessing", () => {
    expect(intakeFieldValue("assetClass", "venture equity")).toBeNull();
    expect(intakeFieldValue("acquisitionDate", "June 7, 2024")).toBeNull();
    expect(intakeFieldValue("cost", "-5")).toBeNull();
    expect(intakeFieldValue("ownershipPct", "140")).toBeNull();
    expect(intakeFieldValue("issuerName", "N/A")).toBeNull();
  });
  it("hides tax ID shaped numbers", () => {
    expect(intakeFieldValue("issuerName", "Acme Inc 12-3456789")).toBe("Acme Inc [number hidden]");
  });
  it("fills only blank answers", () => {
    const form = { ...blankIntake(), assetName: "My own name" };
    const merged = mergeIntake(form, {}, reading());
    expect(merged.form.assetName).toBe("My own name");
    expect(merged.form.issuerName).toBe("Recuro Health, Inc.");
    expect(merged.filled).not.toContain("assetName");
    expect(merged.sources.assetName).toBeUndefined();
  });
});

describe("asset intake saving rules", () => {
  it("requires name, issuer, type and cost", () => {
    const out = intakeAsset(blankIntake());
    expect(out).toEqual({ ok: false, missing: ["Asset name", "Company / issuer", "Type", "Cost"] });
  });
  it("turns a reviewed form into the asset to save", () => {
    const out = intakeAsset(mergeIntake(blankIntake(), {}, reading()).form);
    expect(out.ok && out.asset.costCents).toBe(30000000);
    expect(out.ok && out.asset.quantity).toBeNull();
  });
  it("warns when the fund already has the same company", () => {
    const assets = [{ id: "a", assetName: "Recuro Health, Inc", issuerName: "Recuro Health, Inc" }, { id: "b", assetName: "VANNADIUM INC", issuerName: "Vannadium SPV" }];
    expect(possibleDuplicates({ assetName: "Recuro Health Series B", issuerName: "Recuro Health, Inc." }, assets).map((a) => a.id)).toEqual(["a"]);
    expect(possibleDuplicates({ assetName: "New Co", issuerName: "New Co LLC" }, assets)).toEqual([]);
  });
  it("lists only real differences against a recorded asset", () => {
    const recorded = { ...blankIntake(), assetName: "Recuro Health Series B", issuerName: "RECURO HEALTH INC", assetClass: "private_common", cost: "300000", acquisitionDate: "2024-06-07" };
    expect(intakeDifferences(recorded, reading()).map((d) => d.field)).toEqual(["assetClass", "instrument"]);
  });
});

describe("bank lines connected to assets", () => {
  const assets = [{ id: "a", assetName: "Recuro Health, Inc", issuerName: null }, { id: "b", assetName: "Twin", issuerName: null }, { id: "c", assetName: "twin", issuerName: null }];
  it("connects a typed name only to exactly one asset", () => {
    expect(assetIdForLabel(" recuro health, inc ", assets)).toBe("a");
    expect(assetIdForLabel("Twin", assets)).toBeNull();
    expect(assetIdForLabel("Recuro", assets)).toBeNull();
    expect(assetIdForLabel(null, assets)).toBeNull();
  });
  it("totals money paid and received separately", () => {
    expect(assetBankTotals([{ amountCents: -30000000, direction: "out" }, { amountCents: 500000, direction: "in" }])).toEqual({ paidCents: 30000000, receivedCents: 500000, count: 2 });
  });
});
