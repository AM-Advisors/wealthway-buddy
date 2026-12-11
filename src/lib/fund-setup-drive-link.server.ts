/**
 * Fund Setup AI reader: opens a pasted Google Drive/Docs link (file, Doc or folder) read-only
 * and returns the readable files so the browser runs them through the same reader and review.
 * Same authorization as the upload reader. Nothing is stored.
 */
import { SETUP_FILE_MAX_BYTES } from "@/lib/fund-doc-extract-model";
import { GOOGLE_SHEET_MIME, GOOGLE_SLIDES_MIME } from "@/lib/office-text";
import { FOLDER_MIME, GOOGLE_DOC_MIME, driveIdFromLink, driveQueryLiteral, isDriveId, pickLinkFiles, readableAs } from "@/lib/drive-picker-model";
import { FUND_DOC_MAX_FILES } from "@/lib/fund-doc-extract-model";

const GATEWAY = "https://connector-gateway.lovable.dev/google_drive/drive/v3";
type Meta = { id: string; name: string; mimeType: string; size?: string; trashed?: boolean };

function headers() {
  const lk = process.env["LOVABLE_API_KEY"], dk = process.env["GOOGLE_DRIVE_API_KEY"];
  if (!lk || !dk) throw new Error("Google Drive isn't connected for this app.");
  return { Authorization: `Bearer ${lk}`, "X-Connection-Api-Key": dk };
}
async function get(path: string) {
  const res = await fetch(`${GATEWAY}${path}`, { headers: headers() });
  if (!res.ok) {
    console.error(`Setup drive link request failed [${res.status}]: ${(await res.text().catch(() => "")).slice(0, 300)}`);
    if (res.status === 404 || res.status === 403) throw new Error("We couldn't open that link. Share it with Harmonious's Google Drive, or upload the files instead.");
    throw new Error(`Google Drive couldn't be read right now [${res.status}].`);
  }
  return res.json();
}

export async function listSetupDriveLink(userId: string, input: { offeringId: string; link: string }) {
  const { assertFundAccess } = await import("@/lib/fund-doc-extract.server");
  await assertFundAccess(userId, input.offeringId);
  const ref = driveIdFromLink(input.link);
  if (!ref) throw new Error("Paste a Google Drive, Google Docs or Drive folder link.");
  const m: Meta = await get(`/files/${encodeURIComponent(ref.id)}?supportsAllDrives=true&fields=id,name,mimeType,size,trashed`);
  if (m.trashed) throw new Error("That item is in the Drive trash.");
  let files: Meta[] = [m];
  if (m.mimeType === FOLDER_MIME) {
    const q = `'${driveQueryLiteral(m.id)}' in parents and trashed=false`;
    const d = await get(`/files?q=${encodeURIComponent(q)}&supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives&pageSize=200&orderBy=name&fields=${encodeURIComponent("files(id,name,mimeType,size)")}`);
    files = (d.files ?? []) as Meta[];
  }
  const { ok, skipped } = pickLinkFiles(files, FUND_DOC_MAX_FILES, SETUP_READ_OPTS);
  return { name: m.name, isFolder: m.mimeType === FOLDER_MIME, files: ok.map((f) => ({ id: f.id, name: f.name })), skipped };
}

const SETUP_READ_OPTS = { maxBytes: SETUP_FILE_MAX_BYTES, allowDocx: true };

export async function downloadSetupDriveFile(userId: string, input: { offeringId: string; fileId: string }) {
  const { assertFundAccess } = await import("@/lib/fund-doc-extract.server");
  await assertFundAccess(userId, input.offeringId);
  if (!isDriveId(input.fileId)) throw new Error("That file link isn't valid.");
  const m: Meta = await get(`/files/${encodeURIComponent(input.fileId)}?supportsAllDrives=true&fields=id,name,mimeType,size,trashed`);
  const r = readableAs(m.mimeType, m.size == null ? null : Number(m.size), SETUP_READ_OPTS);
  if (m.trashed || !r.ok) throw new Error(`${m.name}: ${r.ok ? "it's in the Drive trash." : r.why}`);
  const google = m.mimeType === GOOGLE_DOC_MIME || m.mimeType === GOOGLE_SHEET_MIME || m.mimeType === GOOGLE_SLIDES_MIME;
  const path = google ? `/files/${encodeURIComponent(m.id)}/export?mimeType=${encodeURIComponent(r.as)}` : `/files/${encodeURIComponent(m.id)}?alt=media&supportsAllDrives=true`;
  const res = await fetch(`${GATEWAY}${path}`, { headers: headers() });
  if (!res.ok) { console.error(`Setup drive link download failed [${res.status}]`); throw new Error(`${m.name} couldn't be downloaded from Drive.`); }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.byteLength) throw new Error(`${m.name} is empty.`);
  if (bytes.byteLength > SETUP_FILE_MAX_BYTES) throw new Error(`${m.name} is over 25 MB. Upload a smaller copy or split it.`);
  let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const ext = m.mimeType === GOOGLE_DOC_MIME ? ".pdf" : m.mimeType === GOOGLE_SHEET_MIME ? ".xlsx" : m.mimeType === GOOGLE_SLIDES_MIME ? ".pptx" : "";
  const name = ext && !m.name.toLowerCase().endsWith(ext) ? `${m.name}${ext}` : m.name;
  return { fileName: name.slice(0, 200), contentType: r.as, base64: btoa(bin) };
}
