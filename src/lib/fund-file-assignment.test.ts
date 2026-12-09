import { describe, expect, it } from "vitest";
import { suggestedInvestorForFile } from "./fund-file-assignment";

const investors = [
  { id: "one", name: "Brett Richards", profileName: null },
  { id: "two", name: "Casey Jordan", profileName: "Jordan Family Trust" },
  { id: "three", name: "Brett Richardson", profileName: null },
];

describe("fund file investor suggestion", () => {
  it("suggests the only investor whose whole name appears in the filename", () => {
    expect(suggestedInvestorForFile("Subscription Agreement - Brett Richards.pdf", investors)).toBe(
      "one",
    );
  });

  it("matches the investing party name as well as the contact name", () => {
    expect(suggestedInvestorForFile("Signed Jordan Family Trust package.pdf", investors)).toBe(
      "two",
    );
  });

  it("does not guess when more than one investor matches", () => {
    expect(
      suggestedInvestorForFile("Brett Richards and Brett Richardson signatures.pdf", investors),
    ).toBeNull();
  });

  it("does not guess from a partial or placeholder name", () => {
    expect(suggestedInvestorForFile("Brett Rich signed.pdf", investors)).toBeNull();
    expect(
      suggestedInvestorForFile("Unnamed Investor subscription.pdf", [
        { id: "four", name: "Unnamed investor" },
      ]),
    ).toBeNull();
  });
});
