import { assetDocumentTitle, normalizeAssetDocumentLink, type AssetDocumentKind } from "@/lib/asset-documents";

const block = (message: string) => { const error = new Error(message); error.name = "QaBlockedError"; return error; };

export const QA_ASSET_ID = "qa000000-0000-4000-8000-000000000010";
export const QA_ASSET_DOCUMENT_ID = "qa000000-0000-4000-8000-000000000011";
export const QA_ASSET_READER_FNS = [
  "assetDetailFn",
  "readAssetDocumentFn",
  "uploadAssetDocumentFn",
  "addAssetDocumentLinkFn",
  "openAssetDocumentLinkFn",
  "withdrawAssetDocumentLinkFn",
] as const;

type QaDocument = {
  id: string;
  sourceType: "file" | "link";
  kind: string;
  title: string;
  documentDate: string | null;
  periodLabel: string | null;
  fileName: string | null;
  version: number;
  addedAt: string;
  addedBy: string;
  status: "active" | "replaced" | "withdrawn";
  withdrawnReason: string | null;
  supportsValues: number;
  url?: string;
};

const firstDocument: QaDocument = {
  id: QA_ASSET_DOCUMENT_ID,
  sourceType: "file",
  kind: "valuation_report",
  title: "Fictional third-quarter valuation",
  documentDate: "2026-09-30",
  periodLabel: "Q3 2026",
  fileName: "fictional-valuation.pdf",
  version: 1,
  addedAt: "2026-10-02T12:00:00Z",
  addedBy: "Fund team",
  status: "active",
  withdrawnReason: null,
  supportsValues: 1,
};

export function createQaAssetReader() {
  return {
    reads: 0,
    documents: [{ ...firstDocument }] as QaDocument[],
    history: [] as { id: string; at: string; what: string; detail: string; reason: string | null; who: string }[],
  };
}
export type QaAssetReader = ReturnType<typeof createQaAssetReader>;

function record(state: QaAssetReader, what: string, detail: string, reason: string | null = null) {
  state.history.unshift({
    id: `qa-history-${state.history.length + 1}`,
    at: "2026-10-03T12:00:00Z",
    what,
    detail,
    reason,
    who: "Fund team",
  });
}

export function handleQaAssetReaderCall(fnName: string, data: any, fundId: string, state: QaAssetReader): unknown {
  if (data?.fundId !== fundId) throw block("Only the fictional asset is available.");
  if (fnName === "assetDetailFn") {
    if (data.assetId !== QA_ASSET_ID) throw block("Only the fictional asset is available.");
    return {
      access: { write: true, staff: false, editBlocked: null },
      asset: { id: QA_ASSET_ID, assetName: "Invented Robotics Holdings", issuerName: "Example Robotics Co.", assetClass: "private_equity", instrument: "Preferred shares", acquisitionDate: "2026-01-15", quantity: 10000, ownershipPct: 4.2, costBasisCents: 10000000, status: "active", note: null },
      latest: { valueCents: 12500000, date: "2026-09-30" },
      documents: state.documents.map(({ url: _url, ...doc }) => doc),
      values: [{ id: "qa-value-1", version: 1, status: "effective", date: "2026-09-30", valueCents: 12500000, method: "third_party", enteredBy: "Harmonious", note: "Fictional recorded value", documents: [] }],
      history: state.history,
    };
  }
  if (fnName === "uploadAssetDocumentFn") {
    if (data.assetId !== QA_ASSET_ID) throw block("Only the fictional asset is available.");
    const id = `qa-upload-${state.documents.length + 1}`;
    const kind = String(data.kind) as AssetDocumentKind;
    const title = assetDocumentTitle(kind, data.title);
    state.documents.unshift({
      ...firstDocument,
      id,
      kind,
      title,
      documentDate: data.documentDate ?? null,
      periodLabel: data.periodLabel ?? null,
      fileName: String(data.fileName),
      version: 1,
      supportsValues: 0,
    });
    record(state, "Document added", title);
    return { id };
  }
  if (fnName === "addAssetDocumentLinkFn") {
    if (data.assetId !== QA_ASSET_ID) throw block("Only the fictional asset is available.");
    const url = normalizeAssetDocumentLink(String(data.url));
    const previous = data.replacesId
      ? state.documents.find((doc) => doc.id === data.replacesId && doc.sourceType === "link")
      : null;
    if (data.replacesId && !previous) throw new Error("The shared link being replaced isn't on this asset.");
    if (previous && previous.status !== "active") throw new Error("This shared link was already replaced or withdrawn.");
    const kind = (previous?.kind ?? String(data.kind)) as AssetDocumentKind;
    const title = assetDocumentTitle(kind, data.title ?? previous?.title ?? null);
    const id = `qa-link-${state.documents.length + 1}`;
    const version = previous ? previous.version + 1 : 1;
    if (previous) previous.status = "replaced";
    state.documents.unshift({
      id,
      sourceType: "link",
      kind,
      title,
      documentDate: data.documentDate ?? previous?.documentDate ?? null,
      periodLabel: data.periodLabel ?? previous?.periodLabel ?? null,
      fileName: null,
      version,
      addedAt: "2026-10-03T12:00:00Z",
      addedBy: "Fund team",
      status: "active",
      withdrawnReason: null,
      supportsValues: 0,
      url,
    });
    record(state, previous ? "Shared document link replaced" : "Shared document link added", title);
    return { id };
  }
  if (fnName === "openAssetDocumentLinkFn") {
    const doc = state.documents.find((item) => item.id === data.documentId && item.sourceType === "link");
    if (!doc?.url) throw block("Only a fictional shared link is available.");
    record(state, "Shared document link opened", doc.title);
    return { url: doc.url };
  }
  if (fnName === "withdrawAssetDocumentLinkFn") {
    const doc = state.documents.find((item) => item.id === data.documentId && item.sourceType === "link");
    if (!doc) throw block("Only a fictional shared link is available.");
    if (doc.status !== "active") throw new Error("This shared link was already replaced or withdrawn.");
    doc.status = "withdrawn";
    doc.withdrawnReason = String(data.reason);
    record(state, "Shared document link withdrawn", doc.title, doc.withdrawnReason);
    return { ok: true };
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
