import { describe, expect, it } from "vitest";
import { assetUploadName } from "./asset-upload-name";

describe("asset upload naming", () => {
  it("keeps the original filename including extension", () => {
    expect(assetUploadName("Signed agreement.v2.pdf", "purchase_agreement", "original", "Ignored")).toBe("Signed agreement.v2.pdf");
  });
  it("uses the edited name without changing the source filename", () => {
    const source = "original.pdf";
    expect(assetUploadName(source, "purchase_agreement", "edited", "  Executed purchase  ")).toBe("Executed purchase");
    expect(source).toBe("original.pdf");
  });
  it("uses the selected document type and follows type changes", () => {
    expect(assetUploadName("source.pdf", "purchase_agreement", "type", "Ignored")).toBe("Purchase agreement");
    expect(assetUploadName("source.pdf", "pitch_deck", "type", "Ignored")).toBe("Pitch deck");
  });
  it("keeps independent names for files in a batch", () => {
    expect([assetUploadName("one.pdf", "pitch_deck", "original", ""), assetUploadName("two.pdf", "pitch_deck", "edited", "Presentation")]).toEqual(["one.pdf", "Presentation"]);
  });
  it("does not silently substitute a blank edited name", () => {
    expect(assetUploadName("source.pdf", "other", "edited", "  ")).toBe("");
  });
});