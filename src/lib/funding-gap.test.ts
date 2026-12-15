import { describe, expect, it } from "vitest";
import { fundingGap } from "./funding-gap";

describe("funding gap", () => {
  it("names money received above the commitment instead of calling it unreconciled", () => {
    expect(fundingGap(26_000_000, 12_000_000)).toEqual({ kind: "over", cents: 14_000_000, label: "$140,000 more than the commitment" });
  });
  it("names what is still to come, an exact match and nothing received", () => {
    expect(fundingGap(8_000_000, 12_000_000).label).toBe("$40,000 still to come");
    expect(fundingGap(12_000_000, 12_000_000).kind).toBe("exact");
    expect(fundingGap(0, 12_000_000).kind).toBe("none");
  });
});
