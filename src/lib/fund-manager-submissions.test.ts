import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ saveFundSetupFields: vi.fn(), saveTargetAsset: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/fund-setup-canonical.server", () => ({ saveFundSetupFields: mocks.saveFundSetupFields }));
vi.mock("@/lib/fund-setup.server", () => ({ setupActor: vi.fn(), forbid: (message: string) => { throw new Error(message); }, saveTargetAsset: mocks.saveTargetAsset }));

import { applySection } from "./fund-manager-submissions.server";

describe("fund Details fiscal year", () => {
  beforeEach(() => {
    mocks.saveFundSetupFields.mockReset();
    mocks.saveTargetAsset.mockReset();
    mocks.from.mockReset();
  });

  it("saves the fiscal year end through the shared manager and Harmonious setup path", async () => {
    await applySection({} as any, "user-1", {
      offering_id: "fund-1",
      section: "fund_details",
      payload: { fiscalYearEnd: "06-30" },
    });

    expect(mocks.saveFundSetupFields).toHaveBeenCalledWith("user-1", {
      offeringId: "fund-1",
      fields: {},
      setupFields: { fiscalYearEnd: "06-30" },
    });
  });

  it("keeps the existing fund term mapping when both details are answered", async () => {
    await applySection({} as any, "user-1", {
      offering_id: "fund-1",
      section: "fund_details",
      payload: { fiscalYearEnd: "12-31", fundTermYears: "7" },
    });

    expect(mocks.saveFundSetupFields).toHaveBeenCalledWith("user-1", {
      offeringId: "fund-1",
      fields: {},
      setupFields: { fiscalYearEnd: "12-31", fundTermMonths: 84 },
    });
  });
});

function queryResult(data: unknown) {
  const q: any = {};
  for (const method of ["select", "eq", "order", "limit"]) q[method] = vi.fn(() => q);
  q.maybeSingle = vi.fn(async () => ({ data }));
  return q;
}

describe("fund Details target asset", () => {
  it("saves the planned asset and purchase terms through the existing target-asset record", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "fund_setups") return queryResult({ id: "setup-1" });
      if (table === "fund_target_assets") return queryResult(null);
      throw new Error(`Unexpected table ${table}`);
    });

    await applySection({} as any, "user-1", {
      offering_id: "fund-1",
      section: "fund_details",
      payload: { targetAssetName: "Acme", targetAssetPurchaseAmount: "1000000", targetAssetPurchaseTerms: "$10M preferred" },
    });

    expect(mocks.saveTargetAsset).toHaveBeenCalledWith("user-1", expect.objectContaining({
      setupId: "setup-1",
      assetName: "Acme",
      purchaseAmountCents: 100000000,
      investmentTerms: { summary: "$10M preferred" },
    }));
  });

  it("preserves unshown terms and requires an asset name for a new planned asset", async () => {
    mocks.from.mockImplementation((table: string) => {
      if (table === "fund_setups") return queryResult({ id: "setup-1" });
      if (table === "fund_target_assets") return queryResult({ id: "asset-1", asset_name: "Acme", investment_terms: { existing: "kept" }, purchase_amount_cents: 500 });
      throw new Error(`Unexpected table ${table}`);
    });

    await applySection({} as any, "user-1", {
      offering_id: "fund-1",
      section: "fund_details",
      payload: { targetAssetPurchaseTerms: "Updated terms" },
    });
    expect(mocks.saveTargetAsset).toHaveBeenCalledWith("user-1", expect.objectContaining({
      id: "asset-1",
      assetName: "Acme",
      purchaseAmountCents: 500,
      investmentTerms: { existing: "kept", summary: "Updated terms" },
    }));
  });
});
