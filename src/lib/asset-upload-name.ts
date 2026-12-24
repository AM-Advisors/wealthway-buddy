import { assetDocumentLabel, type AssetDocumentKind } from "./asset-documents";

export type AssetUploadNameMode = "original" | "edited" | "type";

/** Display names never replace the original filename sent with the file. */
export function assetUploadName(fileName: string, kind: AssetDocumentKind, mode: AssetUploadNameMode, edited: string): string {
  if (mode === "edited") return edited.trim();
  if (mode === "type") return assetDocumentLabel(kind);
  return fileName;
}