import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  offering: { principal_address: "123 Main St, Suite 4, Austin, TX 78701", registered_agent: "Example Agent LLC" },
  save: vi.fn(), log: vi.fn(),
}));
vi.mock("@lovable.dev/ai-gateway", () => ({ generateResponse: vi.fn(), GatewayError: class extends Error {}, PaymentRequiredError: class extends Error {}, RateLimitError: class extends Error {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from: (table: string) => {
    const query = {
      select: () => query, eq: () => query, order: () => query,
      maybeSingle: async () => ({ data: table === "offerings" ? fixture.offering : null }),
      insert: fixture.log,
    };
    return query;
  },
} }));
vi.mock("@/lib/fund-setup.server", () => ({ setupActor: async () => ({ isStaff: true }), syncFundFacts: vi.fn() }));
vi.mock("@/lib/fund-access.server", () => ({ fundAccessDb: async () => ({}), fundAccessAllows: async () => true }));
vi.mock("@/lib/fund-manager-submissions.server", () => ({ applySection: fixture.save }));
vi.mock("@/lib/fund-setup-canonical.server", () => ({}));
vi.mock("@/lib/fund-setup-extras.server", () => ({ autoCompleteAfterSave: vi.fn() }));

import { applyFundSetupSuggestion, fundSetupAiCurrentValues } from "@/lib/fund-doc-extract.server";

describe("authorized setup comparison and approval", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reads the form address and masked tax/wire facts without saving suggestions", async () => {
    const rpc = vi.fn((name: string) => ({ maybeSingle: async () => ({ data: name === "get_offering_entity_details"
      ? { ein: "12-3456789" } : { details: { bank_name: "Example Bank", account_name: "Example Fund", bank_address: "456 Bank St", beneficiary_address: "123 Main St", account_number: "123456789012", routing_number: "021000021" } } }) }));
    const result = await fundSetupAiCurrentValues("staff", "fund", { rpc });
    expect(result.values).toMatchObject({ addressLine1: "123 Main St", addressLine2: "Suite 4", addressCity: "Austin", addressState: "TX", addressZip: "78701", registeredAgent: "Example Agent LLC", einNumber: "•••• 6789", bankAccountNumber: "•••• 9012", bankRoutingNumber: "•••• 0021", bankAddress: "456 Bank St", beneficiaryAddress: "123 Main St" });
    expect(rpc).toHaveBeenCalledWith("get_offering_entity_details", { p_offering_id: "fund" });
    expect(fixture.save).not.toHaveBeenCalled();
    expect(fixture.log).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain("123456789012");
  });

  it("sends only the explicitly approved address component through the existing merge", async () => {
    await applyFundSetupSuggestion("staff", { offeringId: "fund", field: "addressCity", action: "approve", value: "Dallas", expectedCurrent: "Austin", sources: [{ fileName: "Fund.pdf", page: 2 }] }, {});
    expect(fixture.save).toHaveBeenCalledExactlyOnceWith({}, "staff", { offering_id: "fund", section: "fund_details", payload: { addressCity: "Dallas" } });
  });

  it("denying an extracted address never saves it", async () => {
    await applyFundSetupSuggestion("staff", { offeringId: "fund", field: "addressCity", action: "deny", value: null, expectedCurrent: "Austin", sources: [{ fileName: "Fund.pdf", page: 2 }] }, {});
    expect(fixture.save).not.toHaveBeenCalled();
  });

  it("rejects an approval when the current address component has changed", async () => {
    await expect(applyFundSetupSuggestion("staff", { offeringId: "fund", field: "addressCity", action: "approve", value: "Dallas", expectedCurrent: "Houston", sources: [] }, {})).rejects.toThrow("changed by someone else");
    expect(fixture.save).not.toHaveBeenCalled();
  });

  it("does not describe unreadable current secure facts as missing", async () => {
    const rpc = () => ({ maybeSingle: async () => ({ error: { message: "denied" }, data: null }) });
    await expect(fundSetupAiCurrentValues("staff", "fund", { rpc })).rejects.toThrow("couldn't be loaded");
    expect(fixture.save).not.toHaveBeenCalled();
  });
});