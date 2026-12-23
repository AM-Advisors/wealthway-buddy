const block = (message: string) => { const error = new Error(message); error.name = "QaBlockedError"; return error; };

export const QA_ASSET_ID = "qa000000-0000-4000-8000-000000000010";
export const QA_ASSET_DOCUMENT_ID = "qa000000-0000-4000-8000-000000000011";
export const QA_ASSET_READER_FNS = ["assetDetailFn", "readAssetDocumentFn"] as const;

export function createQaAssetReader() {
  return { reads: 0 };
}
export type QaAssetReader = ReturnType<typeof createQaAssetReader>;

export function handleQaAssetReaderCall(fnName: string, data: any, fundId: string, state: QaAssetReader): unknown {
  if (data?.fundId !== fundId) throw block("Only the fictional asset is available.");
  if (fnName === "assetDetailFn") {
    if (data.assetId !== QA_ASSET_ID) throw block("Only the fictional asset is available.");
    return {
      access: { write: false, staff: false, editBlocked: "Fictional read-only check." },
      asset: { id: QA_ASSET_ID, assetName: "Invented Robotics Holdings", issuerName: "Example Robotics Co.", assetClass: "private_equity", instrument: "Preferred shares", acquisitionDate: "2026-01-15", quantity: 10000, ownershipPct: 4.2, costBasisCents: 10000000, status: "active", note: null },
      latest: { valueCents: 12500000, date: "2026-09-30" },
      documents: [{ id: QA_ASSET_DOCUMENT_ID, kind: "valuation_report", title: "Fictional third-quarter valuation", documentDate: "2026-09-30", periodLabel: "Q3 2026", fileName: "fictional-valuation.pdf", version: 1, addedAt: "2026-10-02T12:00:00Z", addedBy: "Fund team", status: "active", withdrawnReason: null, supportsValues: 1 }],
      values: [{ id: "qa-value-1", version: 1, status: "effective", date: "2026-09-30", valueCents: 12500000, method: "third_party", enteredBy: "Harmonious", note: "Fictional recorded value", documents: [] }],
      history: [],
    };
  }
  if (fnName === "readAssetDocumentFn") {
    if (data.documentId !== QA_ASSET_DOCUMENT_ID) throw block("Only the fictional asset document is available.");
    state.reads += 1;
    return {
      documentType: "Independent valuation report",
      summary: "This fictional report values Example Robotics Co. preferred shares as of September 30, 2026. It gives a per-share value and the total value of the fund's holding.",
      keyDetails: [{ label: "Holding", value: "10,000 preferred shares", source: "p. 2" }],
      amounts: [{ label: "Value per share", value: "USD 12.50 per share", source: "p. 4" }, { label: "Total holding value", value: "USD 125,000", source: "p. 4" }],
      importantDates: [{ label: "Value date", value: "September 30, 2026", source: "p. 1" }],
      reviewPoints: [{ text: "Confirm that the preferred-share class matches the asset record.", source: "p. 2" }],
      truncated: false,
    };
  }
  throw block("This fictional asset action is not modeled.");
}
