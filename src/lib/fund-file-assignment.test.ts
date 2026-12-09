import { describe, expect, it } from "vitest";
import { assignmentDocumentDate, suggestedInvestorForDocumentNames, suggestedInvestorForFile } from "./fund-file-assignment";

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

  it("uses a unique exact printed-name match from the document", () => {
    expect(suggestedInvestorForDocumentNames([
      { name: "Brett Richards" },
      { name: "Example Fund Manager" },
    ], investors)).toBe("one");
  });

  it("does not guess from ambiguous printed names", () => {
    expect(suggestedInvestorForDocumentNames([
      { name: "Brett Richards" },
      { name: "Brett Richardson" },
    ], investors)).toBeNull();
  });
});

describe("document signing date", () => {
  it("accepts a real date read from the document", () => {
    expect(assignmentDocumentDate("2026-08-26", "2026-12-09")).toBe("2026-08-26");
  });

  it("rejects impossible, malformed and future dates", () => {
    expect(assignmentDocumentDate("2026-02-30", "2026-12-09")).toBeNull();
    expect(assignmentDocumentDate("08/26/2026", "2026-12-09")).toBeNull();
    expect(assignmentDocumentDate("2027-01-01", "2026-12-09")).toBeNull();
  });
});
