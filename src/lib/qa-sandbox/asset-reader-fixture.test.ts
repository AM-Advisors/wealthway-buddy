import { describe, expect, it } from "vitest";
import { QA_FUND_ID } from "./fictional-data";
import { createQaAssetReader, handleQaAssetReaderCall, QA_ASSET_DOCUMENT_ID, QA_ASSET_ID } from "./asset-reader-fixture";

describe("fictional asset AI reader", () => {
  it("keeps the reading tied to the exact fictional fund, asset and document", () => {
    const state = createQaAssetReader();
    const detail: any = handleQaAssetReaderCall("assetDetailFn", { fundId: QA_FUND_ID, assetId: QA_ASSET_ID }, QA_FUND_ID, state);
    expect(detail.documents[0].id).toBe(QA_ASSET_DOCUMENT_ID);
    const reading: any = handleQaAssetReaderCall("readAssetDocumentFn", { fundId: QA_FUND_ID, documentId: QA_ASSET_DOCUMENT_ID }, QA_FUND_ID, state);
    expect(reading.amounts[0].value).toBe("USD 12.50 per share");
    expect(reading.amounts[0].source).toBe("p. 4");
    expect(state.reads).toBe(1);
    expect(() => handleQaAssetReaderCall("readAssetDocumentFn", { fundId: QA_FUND_ID, documentId: "another-document" }, QA_FUND_ID, state)).toThrow("Only the fictional asset document");
  });
});
