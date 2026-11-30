/**
 * The one reader for business and trust documents. Both places they are kept
 * (profile Documents uploads and the business verification page's uploads) are
 * projected onto the same canonical kinds, so the investor checklist, the fund's
 * Investors list and the verification page count the same files.
 * Collection only: a document never approves a business check.
 */
import type { ProfileDocumentEvidence } from "./profile-document-requirements";

export type BusinessDocKind = "entity_formation" | "operating_agreement" | "ownership_list";

/** Canonical kind for a recorded document kind, or null when it is not a business/trust document. */
export function businessDocKind(docKind: string | null | undefined, profileType?: string | null): BusinessDocKind | null {
  const k = String(docKind ?? "").toLowerCase();
  if (!k || /subscription|accreditation|identification|proof_of_address|tax_form/.test(k)) return null;
  if (/ownership|owners/.test(k)) return "ownership_list";
  if (/operating_agreement|trust|partnership|bylaws/.test(k)) return "operating_agreement";
  if (/formation|articles|certificate/.test(k)) return profileType === "trust" ? "operating_agreement" : "entity_formation";
  return null;
}

export type BusinessDocSourceRow = { doc_kind?: string | null; review_status?: string | null; file_name?: string | null };
export type VerificationUpload = { name?: string | null; path?: string | null };

/** Business-page uploads are unclassified formation papers; for a trust they are the trust agreement. */
export function verificationUploadKind(profileType?: string | null): BusinessDocKind {
  return profileType === "trust" ? "operating_agreement" : "entity_formation";
}

/** Combined evidence: profile documents (rejected ones dropped) plus verification-page uploads waiting for review. */
export function businessDocumentEvidence(profileDocs: BusinessDocSourceRow[], verificationUploads: VerificationUpload[] | null | undefined, profileType?: string | null): ProfileDocumentEvidence[] {
  const out: ProfileDocumentEvidence[] = [];
  for (const r of profileDocs) {
    const kind = businessDocKind(r.doc_kind, profileType);
    if (kind && r.review_status !== "rejected") out.push({ kind, status: String(r.review_status ?? "pending") });
  }
  for (const u of verificationUploads ?? []) if (u?.path) out.push({ kind: verificationUploadKind(profileType), status: "pending" });
  // Accepted copies first so a later duplicate never hides an accepted one.
  return out.sort((a, b) => Number(b.status === "accepted") - Number(a.status === "accepted"));
}

/** Non-business evidence passes through unchanged; business kinds come from the combined reader. */
export function withBusinessDocuments(evidence: ProfileDocumentEvidence[], business: ProfileDocumentEvidence[]): ProfileDocumentEvidence[] {
  const biz = new Set<string>(["entity_formation", "operating_agreement", "ownership_list"]);
  return [...business, ...evidence.filter((e) => !biz.has(e.kind))];
}
