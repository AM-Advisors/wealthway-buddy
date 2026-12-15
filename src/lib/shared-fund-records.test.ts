import { describe, expect, it } from "vitest";
import { auditorFundFileVisible, auditorOfferingVersionVisible } from "./shared-fund-records";

describe("auditor fund document visibility", () => {
  it("shows ordinary fund-level documents", () => {
    expect(auditorFundFileVisible({ category: "fund_document", title: "Operating Agreement", file_name: "oa.pdf" }, false)).toBe(true);
    expect(auditorFundFileVisible({ category: "uploaded", title: "Annual report", file_name: "annual.pdf" }, false)).toBe(true);
  });

  it("never includes identity or tax records", () => {
    expect(auditorFundFileVisible({ category: "signed_w9", title: "Fund W-9", file_name: "w9.pdf" }, true)).toBe(false);
    expect(auditorFundFileVisible({ category: "uploaded", title: "Responsible party SS-4", file_name: "ss4.pdf" }, true)).toBe(false);
    expect(auditorFundFileVisible({ category: "uploaded", title: "KYC evidence", file_name: "identity.pdf" }, true)).toBe(false);
  });

  it("requires the separate banking permission for bank or wire documents", () => {
    const file = { category: "uploaded", title: "Wire instructions", file_name: "bank-account.pdf" };
    expect(auditorFundFileVisible(file, false)).toBe(false);
    expect(auditorFundFileVisible(file, true)).toBe(true);
  });

  it("excludes every personalized investor version", () => {
    expect(auditorOfferingVersionVisible({ rollout_scope: "single", target_onboarding_id: null })).toBe(false);
    expect(auditorOfferingVersionVisible({ rollout_scope: "new_only", target_onboarding_id: "investment-1" })).toBe(false);
    expect(auditorOfferingVersionVisible({ rollout_scope: "new_only", target_onboarding_id: null })).toBe(true);
    expect(auditorOfferingVersionVisible({ rollout_scope: "all", target_onboarding_id: null })).toBe(true);
  });
});
