import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ saveFundSetupFields: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("@/lib/fund-setup-canonical.server", () => ({ saveFundSetupFields: mocks.saveFundSetupFields }));

import { applySection } from "./fund-manager-submissions.server";

describe("fund Details fiscal year", () => {
  beforeEach(() => mocks.saveFundSetupFields.mockReset());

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
