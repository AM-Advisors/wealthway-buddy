import { describe, expect, it } from "vitest";
import { amlFromResponse, automaticEntityPatch, iso2 } from "./prior-verification.server";

describe("prior verification reruns", () => {
  it("a screening hit does not override provider approval", () => {
    expect(amlFromResponse({ aml: { status: "Approved", total_hits: 1 } })).toBe("approved");
  });
  it("provider screening review holds even without a hit", () => {
    expect(amlFromResponse({ aml: { status: "In Review", total_hits: 0 } })).toBe("review");
  });
  it("clean approved screening is approved", () => {
    expect(amlFromResponse({ aml: { status: "Approved", total_hits: 0 } })).toBe("approved");
  });
  it("country names map to two-letter codes for screening", () => {
    expect(iso2("United States")).toBe("US");
    expect(iso2("tw")).toBe("TW");
    expect(iso2("Narnia")).toBeNull();
  });
  it("a clean automatic screening submits the business for review instead of approving it", () => {
    expect(automaticEntityPatch(null, "approved", "2026-11-30T18:00:00Z")).toMatchObject({ kyb_status: "review", entity_aml_status: "approved" });
  });
  it("an automatic screening hit also requires review and never approves the business", () => {
    expect(automaticEntityPatch({ kyb_status: "not_started" }, "review", "2026-11-30T18:00:00Z")).toMatchObject({ kyb_status: "review", entity_aml_status: "review" });
  });
  it("rerunning screening never reopens an already approved business", () => {
    expect(automaticEntityPatch({ kyb_status: "approved" }, "approved", "2026-11-30T18:00:00Z")).not.toHaveProperty("kyb_status");
  });
});
