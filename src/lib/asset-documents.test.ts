import { describe, expect, it } from "vitest";
import {
  ASSET_DOCUMENT_KINDS,
  ASSET_DOCUMENT_LABELS,
  assetAccess,
  assetDocumentChecklist,
  assetDocumentStatus,
  assetDocumentTitle,
  assetDocumentWithdrawError,
  assetEditError,
  normalizeAssetDocumentLink,
  supportingDocumentsError,
} from "./asset-documents";

const active = { supersededAt: null, withdrawnAt: null };
const replaced = { supersededAt: "2026-12-01T00:00:00Z", withdrawnAt: null };
const withdrawn = { supersededAt: null, withdrawnAt: "2026-12-01T00:00:00Z" };

describe("asset documents", () => {
  it("offers every requested document type with a label", () => {
    for (const kind of [
      "purchase_agreement",
      "pitch_deck",
      "portfolio_company_financials",
      "tax_document",
      "due_diligence",
      "investor_update",
      "ownership_confirmation",
      "certificate",
      "ppm",
      "valuation_report",
      "performance_report",
    ]) {
      expect(ASSET_DOCUMENT_KINDS).toContain(kind);
    }
    expect(new Set(ASSET_DOCUMENT_KINDS).size).toBe(ASSET_DOCUMENT_KINDS.length);
    expect(Object.keys(ASSET_DOCUMENT_LABELS).sort()).toEqual([...ASSET_DOCUMENT_KINDS].sort());
  });

  it("counts only current documents as on file", () => {
    const list = assetDocumentChecklist([
      { kind: "pitch_deck", ...active },
      { kind: "ppm", ...replaced },
      { kind: "tax_document", ...withdrawn },
    ]);
    const on = (kind: string) => list.find((l) => l.kind === kind)?.onFile;
    expect(on("pitch_deck")).toBe(true);
    expect(on("ppm")).toBe(false);
    expect(on("tax_document")).toBe(false);
  });

  it("requires a description for Other and falls back to the type name otherwise", () => {
    expect(() => assetDocumentTitle("other", "  ")).toThrow();
    expect(assetDocumentTitle("ppm", "")).toBe("PPM or offering memorandum");
    expect(assetDocumentTitle("other", " Side agreement ")).toBe("Side agreement");
  });

  it("keeps a document that supports a value and needs a reason to withdraw", () => {
    expect(
      assetDocumentWithdrawError(active, { reason: "Filed on the wrong asset", supportsValues: 1 }),
    ).toMatch(/supports a recorded value/);
    expect(assetDocumentWithdrawError(active, { reason: "no", supportsValues: 0 })).toMatch(/why/);
    expect(
      assetDocumentWithdrawError(active, { reason: "Filed on the wrong asset", supportsValues: 0 }),
    ).toBeNull();
    expect(
      assetDocumentWithdrawError(replaced, {
        reason: "Filed on the wrong asset",
        supportsValues: 0,
      }),
    ).toMatch(/already replaced/);
    expect(assetDocumentStatus(withdrawn)).toBe("withdrawn");
  });

  it("lets a manager edit only until a value is approved, and staff always", () => {
    expect(
      assetEditError({ write: true, staff: false, valueStatuses: ["draft", "review", "returned"] }),
    ).toBeNull();
    expect(assetEditError({ write: true, staff: false, valueStatuses: ["effective"] })).toMatch(
      /Harmonious/,
    );
    expect(
      assetEditError({ write: true, staff: true, valueStatuses: ["effective", "superseded"] }),
    ).toBeNull();
    expect(assetEditError({ write: false, staff: false, valueStatuses: [] })).toMatch(/view/);
  });

  it("gives auditors read-only access and nothing to anyone else", () => {
    expect(assetAccess({ staff: false, manage: false, auditorDocuments: true })).toEqual({
      read: true,
      write: false,
      staff: false,
    });
    expect(assetAccess({ staff: false, manage: true, auditorDocuments: false }).write).toBe(true);
    expect(assetAccess({ staff: false, manage: false, auditorDocuments: false }).read).toBe(false);
  });

  it("accepts complete secure shared links without embedded sign-in details", () => {
    expect(normalizeAssetDocumentLink(" https://docs.example.test/shared/abc ")).toBe(
      "https://docs.example.test/shared/abc",
    );
    expect(() => normalizeAssetDocumentLink("http://docs.example.test/shared/abc")).toThrow(
      /https:\/\//,
    );
    expect(() => normalizeAssetDocumentLink("javascript:alert(1)")).toThrow(/https:\/\//);
    expect(() => normalizeAssetDocumentLink("https://user:secret@example.test/doc")).toThrow(
      /sign-in details/,
    );
    expect(() => normalizeAssetDocumentLink("not a link")).toThrow(/https:\/\//);
  });

  it("accepts only current documents of the asset as support for a value", () => {
    const docs = [
      { id: "a", ...active },
      { id: "b", ...replaced },
    ];
    expect(supportingDocumentsError(["a"], docs)).toBeNull();
    expect(supportingDocumentsError(["b"], docs)).toMatch(/replaced or withdrawn/);
    expect(supportingDocumentsError(["z"], docs)).toMatch(/not on this asset/);
  });
});
