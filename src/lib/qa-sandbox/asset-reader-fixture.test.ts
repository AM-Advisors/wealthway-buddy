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

  it("adds, opens, replaces and withdraws fictional shared links without exposing their URL in the list", () => {
    const state = createQaAssetReader();
    const added: any = handleQaAssetReaderCall("addAssetDocumentLinkFn", {
      fundId: QA_FUND_ID,
      assetId: QA_ASSET_ID,
      kind: "due_diligence",
      title: "Fictional diligence report",
      documentDate: null,
      periodLabel: null,
      url: "https://docs.example.test/shared/report",
      replacesId: null,
    }, QA_FUND_ID, state);
    const detail: any = handleQaAssetReaderCall("assetDetailFn", { fundId: QA_FUND_ID, assetId: QA_ASSET_ID }, QA_FUND_ID, state);
    const link = detail.documents.find((doc: any) => doc.id === added.id);
    expect(link).toMatchObject({ sourceType: "link", title: "Fictional diligence report", status: "active" });
    expect(link.url).toBeUndefined();
    expect(link.fileName).toBeNull();
    expect(handleQaAssetReaderCall("openAssetDocumentLinkFn", { fundId: QA_FUND_ID, documentId: added.id }, QA_FUND_ID, state)).toEqual({ url: "https://docs.example.test/shared/report" });

    const replacement: any = handleQaAssetReaderCall("addAssetDocumentLinkFn", {
      fundId: QA_FUND_ID,
      assetId: QA_ASSET_ID,
      kind: "due_diligence",
      title: "Fictional updated diligence report",
      documentDate: null,
      periodLabel: null,
      url: "https://docs.example.test/shared/report-v2",
      replacesId: added.id,
    }, QA_FUND_ID, state);
    expect(state.documents.find((doc) => doc.id === added.id)?.status).toBe("replaced");
    expect(state.documents.find((doc) => doc.id === replacement.id)?.version).toBe(2);
    expect(handleQaAssetReaderCall("withdrawAssetDocumentLinkFn", { fundId: QA_FUND_ID, documentId: replacement.id, reason: "Filed for this check" }, QA_FUND_ID, state)).toEqual({ ok: true });
    expect(state.documents.find((doc) => doc.id === replacement.id)?.status).toBe("withdrawn");
  });
});
