import { describe, expect, it } from "vitest";
import { filingTargetFor, isCloseSheetName } from "./fund-doc-extract-model";

describe("close sheets from the Setup AI reader", () => {
  it("files a close sheet under Close", () => {
    expect(filingTargetFor("close_sheet")).toMatchObject({ kind: "close", tab: "closes" });
  });
  it("recognizes files named as close sheets", () => {
    expect(isCloseSheetName("Allegis Close Sheet.xlsx")).toBe(true);
    expect(isCloseSheetName("closing_sheet_q4.pdf")).toBe(true);
    expect(isCloseSheetName("Operating Agreement.pdf")).toBe(false);
  });
});
