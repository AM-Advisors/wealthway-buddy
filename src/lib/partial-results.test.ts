import { describe, expect, it } from "vitest";
import { partialResultsMessage } from "./partial-results";

describe("partialResultsMessage", () => {
  it("says nothing when the list is complete", () => {
    expect(partialResultsMessage({ partial: false, total: 10, shown: 10 })).toBeNull();
  });

  it("a full list explains the limit and never says to try again", () => {
    const m = partialResultsMessage({ partial: true, failedSources: 0, truncatedSources: 0, total: 412, shown: 300, noun: "approvals" });
    expect(m?.kind).toBe("volume");
    expect(m?.text).toBe("Showing the 300 longest-waiting of 412 approvals. The rest appear here as these are cleared. This list is not complete, so don't treat it as all clear.");
    expect(m?.text).not.toMatch(/try again/i);
  });

  it("says at least when a source also hit its read limit", () => {
    const m = partialResultsMessage({ partial: true, failedSources: 0, truncatedSources: 2, total: 412, shown: 300, noun: "approvals" });
    expect(m?.text).toContain("of at least 412 approvals");
    expect(m?.text).not.toMatch(/try again/i);
  });

  it("a read limit alone is volume, not a failure", () => {
    const m = partialResultsMessage({ partial: true, failedSources: 0, truncatedSources: 1 });
    expect(m).toEqual({ kind: "volume", text: "More items are waiting than this list can show at once. This list is not complete, so don't treat it as all clear." });
  });

  it("a failed source still says to try again and names the area", () => {
    const m = partialResultsMessage({ partial: true, failedAreas: ["capital"], failedSources: 1, truncatedSources: 0, total: 20, shown: 20 });
    expect(m).toEqual({ kind: "failed", text: "Some work could not be loaded (couldn't load: capital). This list is not complete, so don't treat it as all clear. Try again shortly." });
  });

  it("a failure on a full list reports both", () => {
    const m = partialResultsMessage({ partial: true, failedSources: 1, truncatedSources: 0, total: 412, shown: 300, noun: "approvals" });
    expect(m?.kind).toBe("failed");
    expect(m?.text).toContain("Showing the 300 longest-waiting of 412 approvals.");
    expect(m?.text).toMatch(/Try again shortly\.$/);
  });

  it("a list that reports no reason keeps the cautious failure wording", () => {
    expect(partialResultsMessage({ partial: true })?.kind).toBe("failed");
  });
});
