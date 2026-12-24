// Pure rules for the documents kept on one fund asset. No I/O; shared by the server and the screens.

export const ASSET_DOCUMENT_GROUPS = [
  {
    label: "Purchase and ownership",
    kinds: [
      "purchase_agreement",
      "ownership_confirmation",
      "certificate",
      "cap_table",
      "waterfall_capitalization",
    ],
  },
  {
    label: "Offering and diligence",
    kinds: ["pitch_deck", "ppm", "due_diligence", "board_materials"],
  },
  { label: "Financial and tax", kinds: ["portfolio_company_financials", "tax_document"] },
  { label: "Updates and performance", kinds: ["investor_update", "performance_report"] },
  {
    label: "Valuation",
    kinds: [
      "valuation_report",
      "third_party_appraisal",
      "financing_document",
      "market_price_evidence",
      "brokerage_statement",
    ],
  },
  { label: "Other", kinds: ["other"] },
] as const;

export type AssetDocumentKind = (typeof ASSET_DOCUMENT_GROUPS)[number]["kinds"][number];

export const ASSET_DOCUMENT_KINDS = ASSET_DOCUMENT_GROUPS.flatMap((g) => [...g.kinds]) as [
  AssetDocumentKind,
  ...AssetDocumentKind[],
];

export const ASSET_DOCUMENT_LABELS: Record<AssetDocumentKind, string> = {
  purchase_agreement: "Purchase agreement",
  ownership_confirmation: "Ownership confirmation",
  certificate: "Share or membership certificate",
  cap_table: "Cap table",
  waterfall_capitalization: "Waterfall or capitalization",
  pitch_deck: "Pitch deck",
  ppm: "PPM or offering memorandum",
  due_diligence: "Due diligence",
  board_materials: "Board materials",
  portfolio_company_financials: "Financial statements",
  tax_document: "Tax documents",
  investor_update: "Investor updates",
  performance_report: "Historical performance report",
  valuation_report: "Valuation report",
  third_party_appraisal: "Third-party appraisal",
  financing_document: "Financing document",
  market_price_evidence: "Market price evidence",
  brokerage_statement: "Brokerage statement",
  other: "Other",
};

export const assetDocumentLabel = (kind: string) =>
  ASSET_DOCUMENT_LABELS[kind as AssetDocumentKind] ?? "Other";

/** The types shown on the at-a-glance checklist. A guide only: a missing type blocks nothing. */
export const ASSET_CHECKLIST_KINDS: AssetDocumentKind[] = [
  "purchase_agreement",
  "ownership_confirmation",
  "certificate",
  "pitch_deck",
  "ppm",
  "due_diligence",
  "portfolio_company_financials",
  "tax_document",
  "investor_update",
  "valuation_report",
  "performance_report",
];

/** About 20 MB once encoded for sending. */
export const MAX_ASSET_DOCUMENT_BYTES = 20 * 1024 * 1024;

export type AssetDocumentState = { supersededAt: string | null; withdrawnAt: string | null };
export type AssetDocumentStatus = "active" | "replaced" | "withdrawn";

export function assetDocumentStatus(d: AssetDocumentState): AssetDocumentStatus {
  if (d.withdrawnAt) return "withdrawn";
  if (d.supersededAt) return "replaced";
  return "active";
}

export function assetDocumentChecklist(docs: (AssetDocumentState & { kind: string })[]) {
  const onFile = new Set(
    docs.filter((d) => assetDocumentStatus(d) === "active").map((d) => d.kind),
  );
  return ASSET_CHECKLIST_KINDS.map((kind) => ({
    kind,
    label: ASSET_DOCUMENT_LABELS[kind],
    onFile: onFile.has(kind),
  }));
}

/** A title is always kept. "Other" must be described; every other type falls back to its label. */
export function assetDocumentTitle(
  kind: AssetDocumentKind,
  title: string | null | undefined,
): string {
  const clean = (title ?? "").trim();
  if (clean) return clean.slice(0, 200);
  if (kind === "other") throw new Error("Describe this document so others know what it is.");
  return ASSET_DOCUMENT_LABELS[kind];
}

/** Keep only complete secure web links. The hosting site still controls who may open the document. */
export function normalizeAssetDocumentLink(raw: string): string {
  const clean = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error("Enter a complete secure web link starting with https://.");
  }
  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error("Enter a complete secure web link starting with https://, without sign-in details.");
  }
  const normalized = parsed.toString();
  if (normalized.length > 2000) throw new Error("This link is too long. Use the shorter sharing link from the document.");
  return normalized;
}

/** Null when the document may be replaced or withdrawn; otherwise the reason it may not. */
export function assetDocumentChangeError(d: AssetDocumentState): string | null {
  const status = assetDocumentStatus(d);
  if (status === "withdrawn") return "This document was already withdrawn.";
  if (status === "replaced")
    return "This document was already replaced. Open the current version instead.";
  return null;
}

export function assetDocumentWithdrawError(
  d: AssetDocumentState,
  input: { reason: string; supportsValues: number },
): string | null {
  const blocked = assetDocumentChangeError(d);
  if (blocked) return blocked;
  if (input.supportsValues > 0)
    return "This document supports a recorded value, so it stays on file. Add a replacement instead.";
  if (input.reason.trim().length < 5) return "Say why this document is being withdrawn.";
  return null;
}

/** Values in these states have been approved at least once; the asset's facts are then relied on. */
export const APPROVED_VALUE_STATUSES = ["approved", "effective", "superseded"];

/** Harmonious may always correct an asset. A fund manager may until a value has been approved. */
export function assetEditError(input: {
  write: boolean;
  staff: boolean;
  valueStatuses: string[];
}): string | null {
  if (!input.write) return "You can view this asset but not change it.";
  if (input.staff) return null;
  if (input.valueStatuses.some((s) => APPROVED_VALUE_STATUSES.includes(s))) {
    return "A value has been approved for this asset, so Harmonious makes changes to its details.";
  }
  return null;
}

/** Managers and staff may change; an auditor with the documents permission may only read. */
export function assetAccess(input: { staff: boolean; manage: boolean; auditorDocuments: boolean }) {
  if (input.staff || input.manage) return { read: true, write: true, staff: input.staff };
  if (input.auditorDocuments) return { read: true, write: false, staff: false };
  return { read: false, write: false, staff: false };
}

/** Only current documents of this asset may support a value; each at most once. */
export function supportingDocumentsError(
  requested: string[],
  docs: (AssetDocumentState & { id: string })[],
): string | null {
  const byId = new Map(docs.map((d) => [d.id, d]));
  for (const id of new Set(requested)) {
    const doc = byId.get(id);
    if (!doc) return "One of the chosen documents is not on this asset.";
    if (assetDocumentStatus(doc) !== "active")
      return "One of the chosen documents was replaced or withdrawn. Choose the current version.";
  }
  return null;
}
