import { describe, expect, it } from "vitest";
import { bookEntryLink, bookSourceLabel, booksSectionFromHash, fundWorkspaceOf, linesWaitingForBooks, relatedFromTag } from "./books-links";

const names = (id: string) => (id === "inv-1" ? "Example Investor One" : null);

describe("books entries connected to bank lines and statements", () => {
  it("names the one Related to choice saved on the bank line", () => {
    expect(relatedFromTag({ onboarding_id: "inv-1" }, names)).toEqual({ relatedTo: "Example Investor One", relatedKind: "investor" });
    expect(relatedFromTag({ vendor_name: " Fictional Bank " }, names)).toEqual({ relatedTo: "Fictional Bank", relatedKind: "vendor" });
    expect(relatedFromTag({ asset_label: "Example Holdings" }, names)).toEqual({ relatedTo: "Example Holdings", relatedKind: "asset" });
  });
  it("treats an older vendor copy in the asset label as the vendor", () => {
    expect(relatedFromTag({ vendor_name: "Example Legal", asset_label: "Example Legal" }, names)).toEqual({ relatedTo: "Example Legal", relatedKind: "vendor" });
  });
  it("guesses nothing when a line has no choice or several", () => {
    expect(relatedFromTag(null, names).relatedTo).toBeNull();
    expect(relatedFromTag({ vendor_name: "Legacy Vendor", asset_label: "Example Holdings" }, names).relatedTo).toBeNull();
  });
  it("says where each entry came from", () => {
    const fromStatement = bookEntryLink("tx-1", { vendor_name: "Fictional Bank" }, { id: "st-1", fileName: "January.pdf" }, names);
    expect(fromStatement).toMatchObject({ statementId: "st-1", statementName: "January.pdf", relatedTo: "Fictional Bank" });
    expect(bookSourceLabel("tx-1", fromStatement)).toBe("Statement review: January.pdf");
    expect(bookSourceLabel("tx-2", bookEntryLink("tx-2", null, null, names))).toBe("Bank activity");
    expect(bookSourceLabel(null, null)).toBe("Entered in Bookkeeping");
  });
  it("counts bank lines with no category as waiting for the books", () => {
    expect(linesWaitingForBooks([{ books: { category: "Bank fee" } }, { books: null }, {}])).toBe(2);
  });
  it("opens the asked-for books section and keeps links on the same side", () => {
    expect(booksSectionFromHash("#general-ledger")).toBe("ledger");
    expect(booksSectionFromHash("bookkeeping")).toBe("bookkeeping");
    expect(booksSectionFromHash("#fund-payments")).toBeNull();
    expect(fundWorkspaceOf("/ops/fund/abc")).toBe("ops");
    expect(fundWorkspaceOf("/client/funds/abc")).toBe("client");
    expect(fundWorkspaceOf("/shared-funds")).toBeNull();
    expect(fundWorkspaceOf("/qa-sandbox")).toBeNull();
  });
});
