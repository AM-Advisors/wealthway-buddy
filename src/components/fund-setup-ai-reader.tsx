import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Link2, Loader2, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { applyFundSetupSuggestionFn, logUnreadableDocumentFn, saveBankDetailsFn, createSetupDocumentFn, downloadSetupDriveFileFn, listSetupDriveLinkFn, fundSetupAiCurrentValuesFn, readFundSetupDocumentFn, uploadDocumentVersionFn, fileReaderRestrictedDocumentFn } from "@/lib/fund-setup-canonical.functions";
import { fileCloseSheetAsCloseFn } from "@/lib/fund-close-requests.functions";
import { uploadStatementFn } from "@/lib/fund-books.functions";
import { DOC_READ_ACCEPT, DOC_READ_TYPES } from "@/lib/investor-doc-extract-model";
import { DOCX_MIME } from "@/lib/drive-picker-model";
import { addFormationDocumentFn } from "@/lib/fund-formation.functions";
import { uploadComplianceFileFn } from "@/lib/fund-sec-compliance.functions";
import { OFFICE_ACCEPT, OFFICE_MIMES, legacyOfficeHint, officeTextParts, officeTypeForName } from "@/lib/office-text";
import {
  DOC_KIND_LABEL, DOC_KINDS, filingTargetFor, type FundDocKind, FUND_DOC_MAX_FILES, QUESTION_SOURCE_KINDS, GROUP_LABEL, displayFieldValue, editableFieldValue, mergeFundReadings, missingFundDetails, amountSanityFlags, combinePartReadings, SETUP_FILE_MAX_BYTES, SETUP_PART_MAX_BYTES, isCloseSheetName,
  type FieldRow, type FundDocReading, type FundFieldGroup,
} from "@/lib/fund-doc-extract-model";
import { invalidateFund } from "@/lib/fund-query-keys";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";

type FileRead = { file: File; reading: FundDocReading | null; error: string | null; added?: string; kind?: FundDocKind };
const kindOf = (f: FileRead): FundDocKind | null => f.kind ?? (isCloseSheetName(f.file.name) ? "close_sheet" : null) ?? f.reading?.documentKind ?? null;
type Decision = "approved" | "updated" | "denied";

const SETUP_ACCEPT = `${DOC_READ_ACCEPT},.docx,${DOCX_MIME},${OFFICE_ACCEPT},${OFFICE_MIMES.join(",")}`;
const typeFor = (f: File) => {
  if ((DOC_READ_TYPES as readonly string[]).includes(f.type) || f.type === DOCX_MIME || OFFICE_MIMES.includes(f.type)) return f.type;
  const n = f.name.toLowerCase();
  const office = officeTypeForName(n); if (office) return office;
  return n.endsWith(".docx") ? DOCX_MIME : n.endsWith(".pdf") ? "application/pdf" : n.endsWith(".png") ? "image/png" : /\.jpe?g$/.test(n) ? "image/jpeg" : n.endsWith(".webp") ? "image/webp" : null;
};
const toBase64 = (f: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
  r.onerror = () => reject(new Error("The file couldn't be opened."));
  r.readAsDataURL(f);
});
const bytesToBase64 = (b: Uint8Array) => { let bin = ""; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(bin); };
type Part = { contentType: string; base64: string; pageOffset: number };
/** Word files become plain text; PDFs larger than one AI part are split into page ranges. */
async function partsFor(f: File, contentType: string): Promise<Part[]> {
  if (contentType === DOCX_MIME) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() });
    if (!value.trim()) throw new Error("This Word file has no readable text.");
    return [{ contentType: "text/plain", base64: bytesToBase64(new TextEncoder().encode(value)), pageOffset: 0 }];
  }
  if (OFFICE_MIMES.includes(contentType)) {
    const texts = await officeTextParts(await f.arrayBuffer(), contentType, f.name);
    return texts.map((t) => ({ contentType: "text/plain", base64: bytesToBase64(new TextEncoder().encode(t)), pageOffset: 0 }));
  }
  if (contentType !== "application/pdf" || f.size <= SETUP_PART_MAX_BYTES) return [{ contentType, base64: await toBase64(f), pageOffset: 0 }];
  const { PDFDocument } = await import("pdf-lib");
  const src = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
  const total = src.getPageCount();
  const per = Math.max(1, Math.floor(total / Math.ceil(f.size / SETUP_PART_MAX_BYTES)));
  const parts: Part[] = [];
  for (let start = 0; start < total; start += per) {
    const out = await PDFDocument.create();
    const pages = await out.copyPages(src, Array.from({ length: Math.min(per, total - start) }, (_, i) => start + i));
    pages.forEach((p) => out.addPage(p));
    parts.push({ contentType, base64: bytesToBase64(await out.save()), pageOffset: start });
  }
  return parts;
}
/** One entry per file, with its distinct pages: "File.pdf, p. 1, 3 · Other.pdf". */
const srcText = (s: { fileName: string; page: number | null }[]) => {
  const byFile = new Map<string, Set<number>>();
  for (const x of s) { const p = byFile.get(x.fileName) ?? new Set<number>(); if (x.page) p.add(x.page); byFile.set(x.fileName, p); }
  return [...byFile].map(([f, p]) => (p.size ? `${f}, p. ${[...p].sort((a, b) => a - b).join(", ")}` : f)).join(" · ");
};

/** Read fund documents with AI and approve, deny or update each detail before anything saves. */
export function FundSetupAiReader({ offeringId }: { offeringId: string }) {
  const read = useServerFn(readFundSetupDocumentFn);
  const loadCurrent = useServerFn(fundSetupAiCurrentValuesFn);
  const createDoc = useServerFn(createSetupDocumentFn);
  const uploadVersion = useServerFn(uploadDocumentVersionFn);
  const qc = useQueryClient();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [files, setFiles] = useState<FileRead[]>([]);
  const [rows, setRows] = useState<FieldRow[]>([]);
  const [multiClass, setMultiClass] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = async (list: FileRead[]) => {
    const cur = await loadCurrent({ data: { offeringId } });
    setMultiClass(cur.hasMultipleClasses);
    const merged = mergeFundReadings(list.filter((f) => f.reading).map((f) => ({ fileName: f.file.name, reading: f.reading! })), cur.values);
    setRows(merged);
    setMissing(list.some((f) => f.reading) ? missingFundDetails(merged, cur.values) : []);
  };

  const listLink = useServerFn(listSetupDriveLinkFn);
  const downloadLink = useServerFn(downloadSetupDriveFileFn);
  const [link, setLink] = useState("");
  const [linkNote, setLinkNote] = useState<string | null>(null);

  const readLink = async () => {
    if (!link.trim()) return;
    setLinkNote(null); setProgress({ done: 0, total: 1 });
    try {
      const found = await listLink({ data: { offeringId, link: link.trim() } });
      if (!found.files.length) { setProgress(null); setLinkNote(found.skipped.length ? `Nothing readable: ${found.skipped.map((x) => `${x.name} (${x.why})`).join("; ")}` : "That folder has no files."); return; }
      setProgress({ done: 0, total: found.files.length });
      const got: File[] = []; const failed: string[] = found.skipped.map((x) => `${x.name} (${x.why})`);
      for (const f of found.files) {
        try {
          const d = await downloadLink({ data: { offeringId, fileId: f.id } });
          const bin = atob(d.base64); const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          got.push(new File([bytes], d.fileName, { type: d.contentType }));
        } catch (e) { failed.push(`${f.name} (${(e as Error).message})`); }
        setProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
      }
      if (failed.length) setLinkNote(`Not read: ${failed.join("; ")}`);
      setLink("");
      await run(got);
    } catch (e) { setProgress(null); setLinkNote((e as Error).message.replace(/^Forbidden:\s*/, "")); }
  };

  const logUnreadable = useServerFn(logUnreadableDocumentFn);
  const readOne = async (f: File, contentType: string | null): Promise<FileRead> => {
    let row: FileRead;
    if (!contentType) row = { file: f, reading: null, error: legacyOfficeHint(f.name) ?? "This file type can't be read. Use PDF, Word, Excel, PowerPoint, CSV, text, or a photo (PNG or JPG)." };
    else if (f.size > SETUP_FILE_MAX_BYTES) row = { file: f, reading: null, error: "Over 25 MB. Save a smaller copy or split it into parts." };
    else {
      try {
        const parts = await partsFor(f, contentType);
        const readings = [];
        for (const p of parts) readings.push({ reading: await read({ data: { offeringId, fileName: f.name, contentType: p.contentType, base64: p.base64 } }), pageOffset: p.pageOffset });
        row = { file: f, reading: readings.length === 1 ? readings[0]!.reading : combinePartReadings(readings), error: null };
      } catch (e) { row = { file: f, reading: null, error: (e as Error).message.replace(/^Forbidden:\s*/, "") || "This file couldn't be read. Try again." }; }
    }
    if (row.error) void logUnreadable({ data: { offeringId, fileName: f.name.slice(0, 300), size: f.size, type: (f.type || contentType || "unknown").slice(0, 200), reason: row.error.slice(0, 500) } }).catch(() => {});
    return row;
  };
  const retry = async (fr: FileRead) => {
    setBusy(fr.file.name);
    const row = await readOne(fr.file, typeFor(fr.file));
    const list = files.map((x) => (x === fr ? row : x));
    setFiles(list);
    try { await refresh(list); } catch (e) { toast.error((e as Error).message); }
    setBusy(null);
    if (row.error) toast.error(row.error); else toast.success(`${fr.file.name} was read.`);
  };
  const run = async (list: FileList | File[] | null) => {
    const all = Array.from(list ?? []);
    const picked = all.slice(0, FUND_DOC_MAX_FILES);
    if (all.length > picked.length) toast.warning(`Only the first ${FUND_DOC_MAX_FILES} files were read. ${all.length - picked.length} left out.`);
    if (!picked.length) setProgress(null);
    if (!picked.length) return;
    setProgress({ done: 0, total: picked.length });
    const out: FileRead[] = [];
    let next = 0;
    const worker = async () => {
      while (next < picked.length) {
        const f = picked[next++]!;
        const contentType = typeFor(f);
        let row: FileRead;
        row = await readOne(f, contentType);
        out.push(row);
        setProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
      }
    };
    await Promise.all([worker(), worker()]);
    const ordered = picked.map((f) => out.find((r) => r.file === f)!).filter(Boolean);
    setFiles(ordered);
    try { await refresh(ordered); } catch (e) { toast.error((e as Error).message); }
    setProgress(null);
  };

  const fileRestricted = useServerFn(fileReaderRestrictedDocumentFn);
  const fileFormation = useServerFn(addFormationDocumentFn);
  const fileCompliance = useServerFn(uploadComplianceFileFn);
  const fileClose = useServerFn(fileCloseSheetAsCloseFn);
  const fileStatement = useServerFn(uploadStatementFn);
  const safeName = (n: string) => n.replace(/[^\w.\-]+/g, "_");
  /** Files one read document where staff already keep that kind; earlier versions stay. */
  const fileIt = async (fr: FileRead, quiet = false) => {
    const kind = kindOf(fr);
    if (!kind || fr.added) return;
    const t = filingTargetFor(kind);
    setBusy(fr.file.name);
    try {
      let note = `Filed in ${t.label}.`;
      if (t.kind === "documents") {
        const doc: any = await createDoc({ data: { offeringId, category: t.category, title: t.category === "other" ? fr.file.name.replace(/\.[^.]+$/, "").slice(0, 200) : null } });
        const documentId = String(doc?.id ?? doc?.documentId ?? "");
        if (!documentId) throw new Error("The document couldn't be added.");
        const path = `${offeringId}/setup/${documentId}/${Date.now()}-${safeName(fr.file.name)}`;
        const { error } = await supabase.storage.from("offering-files").upload(path, fr.file);
        if (error) throw new Error("The file couldn't be uploaded.");
        await uploadVersion({ data: { documentId, filePath: path, fileName: fr.file.name, fileSizeBytes: fr.file.size } });
        note = QUESTION_SOURCE_KINDS.includes(kind) ? "Filed in Documents. Once approved there, draft investor questions from it under Investor questions." : "Filed in Documents. It still needs approval there.";
      } else if (t.kind === "close") {
        await fileClose({ data: { fundId: offeringId, fileName: fr.file.name.slice(0, 200), contentType: fr.file.type || "application/octet-stream", base64: await toBase64(fr.file) } });
        note = "Recorded as a draft close on the Close tab, with the sheet attached. Pick the investors there and send it when ready.";
      } else if (t.kind === "statement") {
        const r: any = await fileStatement({ data: { fundId: offeringId, fileName: fr.file.name.slice(0, 200), contentType: fr.file.type || "application/octet-stream", base64: await toBase64(fr.file) } });
        note = `Filed in Money → Bank statements with ${r?.lines ?? 0} lines to review. Nothing is posted until someone confirms each line.`;
      } else if (t.kind === "compliance") {
        await fileCompliance({ data: { fundId: offeringId, label: `${DOC_KIND_LABEL[kind]}: ${fr.file.name}`.slice(0, 120), fileName: fr.file.name.slice(0, 200), contentType: fr.file.type || "application/octet-stream", base64: await toBase64(fr.file) } });
      } else {
        const folder = t.kind === "formation" ? "certificate_of_formation" : t.docType;
        const path = `fund-setup-restricted/${offeringId}/${folder}/${Date.now()}-${safeName(fr.file.name)}`;
        const { error } = await supabase.storage.from("fund-formation").upload(path, fr.file);
        if (error) throw new Error("The file couldn't be uploaded.");
        if (t.kind === "formation") await fileFormation({ data: { offeringId, docType: "certificate_of_formation", path, title: fr.file.name.slice(0, 200) } });
        else {
          const r: any = await fileRestricted({ data: { offeringId, kind: t.docType, filePath: path } });
          if (t.docType === "wire_instructions") note = r?.attachedToVersion ? "Filed with the wire details waiting for verification." : "Filed in Money → Accounts & wires. Enter the wire details there to verify them.";
        }
      }
      setFiles((l) => l.map((x) => (x === fr ? { ...x, added: t.label } : x)));
      invalidateFund(qc, offeringId);
      if (!quiet) toast.success(note);
    } catch (e) { toast.error(`${fr.file.name}: ${(e as Error).message.replace(/^Forbidden:\s*/, "")}`); } finally { setBusy(null); }
  };
  const fileAll = async () => { for (const f of files) if (kindOf(f) && !f.added) await fileIt(f, true); toast.success("Documents filed. Check each place for any approval it still needs."); };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><Sparkles className="h-5 w-5 text-accent" /> Read fund documents with AI</CardTitle>
        <CardDescription className="text-base">
          Add the Operating Agreement, PPM, Subscription Agreement, investor questionnaires, side letters, SEC Form D filings, state notice filings, EIN letter, SS-4, wire instructions or term sheets. Nothing saves until you approve it. Fund EIN and account numbers are masked.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-md border-2 border-dashed border-border p-6 text-center hover:bg-muted/40">
          {progress ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : <FileText className="h-6 w-6 text-muted-foreground" />}
          <span className="text-base font-medium">{progress ? `Reading ${progress.done} of ${progress.total}…` : `Choose files (up to ${FUND_DOC_MAX_FILES})`}</span>
          <span className="text-sm text-muted-foreground">PDF, Word, Excel, PowerPoint, CSV, text, JPG or PNG, up to 25 MB each. Files are kept only when you file them.</span>
          <input type="file" multiple accept={SETUP_ACCEPT} className="sr-only" disabled={!!progress} onChange={(e) => { void run(e.target.files); e.target.value = ""; }} />
        </label>

        <div className="space-y-2">
          <label htmlFor="setup-drive-link" className="flex items-center gap-2 text-base font-medium"><Link2 className="h-4 w-4" /> Or paste a Google link</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input id="setup-drive-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Google Drive file, Google Doc or folder link" className="text-base" disabled={!!progress} />
            <Button onClick={() => void readLink()} disabled={!!progress || link.trim().length < 10}>Read link</Button>
          </div>
          <p className="text-sm text-muted-foreground">A folder reads up to {FUND_DOC_MAX_FILES} files. The link must be shared with Harmonious's Google Drive.</p>
          {linkNote && <p className="text-sm text-destructive">{linkNote}</p>}
        </div>

        {files.length > 0 && (
          <ul className="space-y-2">
            {files.map((f) => {
              const kind = kindOf(f);
              return (
                <li key={f.file.name} className="flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
                  <span className="font-medium">{f.file.name}</span>
                  {f.reading && kind ? (
                    <select aria-label={`Document type for ${f.file.name}`} className="rounded-md border bg-background px-2 py-1 text-sm" value={kind} disabled={!!f.added} onChange={(e) => { const k = e.target.value as FundDocKind; setFiles((l) => l.map((x) => (x === f ? { ...x, kind: k } : x))); }}>
                      {DOC_KINDS.map((k) => <option key={k} value={k}>{DOC_KIND_LABEL[k]}</option>)}
                    </select>
                  ) : <Badge variant="destructive">Not read</Badge>}
                  {f.error && <span className="text-destructive">{f.error}</span>}
                  {f.error && <Button size="sm" variant="outline" disabled={busy === f.file.name || !!progress} onClick={() => void retry(f)}>Try again</Button>}
                  {f.reading?.notes.map((n, i) => <span key={i} className="w-full text-muted-foreground">{n}</span>)}
                  {kind && (f.added ? <Badge variant="outline" className="ml-auto">Filed in {f.added}</Badge> : (
                    <Button size="sm" variant="outline" className="ml-auto" disabled={busy === f.file.name} onClick={() => void fileIt(f)}>File in {filingTargetFor(kind).label}</Button>
                  ))}
                </li>
              );
            })}
          </ul>
        )}

        {files.filter((f) => kindOf(f) && !f.added).length > 1 && (
          <Button variant="outline" disabled={!!busy || !!progress} onClick={() => void fileAll()}>File all {files.filter((f) => kindOf(f) && !f.added).length} documents</Button>
        )}

        {missing.length > 0 && (
          <div className="rounded-md border p-3 text-sm">
            <p className="font-medium">Still needed in Details ({missing.length})</p>
            <p className="text-muted-foreground">No document supplied these: {missing.join(", ")}.</p>
          </div>
        )}

        <FundFieldReview offeringId={offeringId} rows={rows} multiClass={multiClass} resetKey={files.map((f) => f.file.name).join("|")} />
      </CardContent>
    </Card>
  );
}

/** Approve, deny or update each suggested setup detail; saves only through the existing setup savers. */
export function FundFieldReview({ offeringId, rows, multiClass, resetKey }: { offeringId: string; rows: FieldRow[]; multiClass: boolean; resetKey?: string }) {
  const apply = useServerFn(applyFundSetupSuggestionFn);
  const qc = useQueryClient();
  const [decided, setDecided] = useState<Record<string, { d: Decision; value?: string }>>({});
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [seen, setSeen] = useState(resetKey);
  if (seen !== resetKey) { setSeen(resetKey); setDecided({}); }
  const decide = async (row: FieldRow, action: "approve" | "update" | "deny", value: string | null) => {
    setBusy(row.key);
    try {
      const sources = row.candidates.flatMap((c) => (value == null || c.value === value || action === "deny" ? c.sources : []));
      const first = (k: string) => rows.find((r) => r.key === k)?.candidates[0]?.value ?? null;
      const related = row.key === "signatoryName" ? { email: first("signatoryEmail"), title: first("signatoryTitle") } : row.key === "clientName" ? { email: first("clientContactEmail") } : undefined;
      await apply({ data: { offeringId, field: row.key, action, value, expectedCurrent: row.current, sources: sources.length ? sources : row.candidates.flatMap((c) => c.sources), ...(related ? { related } : {}) } });
      setDecided((d) => ({ ...d, [row.key]: { d: (action === "deny" ? "denied" : action === "update" ? "updated" : "approved") as Decision, ...(value != null ? { value } : {}) } }));
      setEditing(null);
      if (action !== "deny") { invalidateFund(qc, offeringId); toast.success(`${row.label} saved${row.group === "fees" ? " as a draft for approval" : ""}.`); }
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const saveBank = useServerFn(saveBankDetailsFn);
  const pick = (k: string) => { const r = rows.find((x) => x.key === k); return r && r.candidates.length === 1 ? r.candidates[0]!.value : null; };
  const wire = { routing: pick("bankRoutingNumber"), account: pick("bankAccountNumber"), bank: pick("bankName"), name: pick("beneficiaryName"), bankAddress: pick("bankAddress"), beneficiaryAddress: pick("beneficiaryAddress") };
  const [wireSaved, setWireSaved] = useState(false);
  const saveWire = async () => {
    if (!wire.routing || !wire.account) return;
    setBusy("wire");
    try {
      await saveBank({ data: { offeringId, details: { routing_number: wire.routing, account_number: wire.account, ...(wire.bank ? { bank_name: wire.bank } : {}), ...(wire.name ? { account_name: wire.name } : {}), ...(wire.bankAddress ? { bank_address: wire.bankAddress } : {}), ...(wire.beneficiaryAddress ? { beneficiary_address: wire.beneficiaryAddress } : {}) } } });
      setWireSaved(true); invalidateFund(qc, offeringId);
      toast.success("Wire details saved encrypted. Verify them under Money → Accounts & wires before investors see them.");
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  const groups = (Object.keys(GROUP_LABEL) as FundFieldGroup[]).map((g) => ({ g, items: rows.filter((r) => r.group === g) })).filter((x) => x.items.length);
  const flags = amountSanityFlags(rows, Object.fromEntries(rows.map((r) => [r.key, r.current])));
  const agreeing = rows.filter((r) => r.status === "suggested" && !decided[r.key] && !flags[r.key]);
  const [unchecked, setUnchecked] = useState<Record<string, boolean>>({});
  const checkedRows = agreeing.filter((r) => !unchecked[r.key]);
  const allChecked = agreeing.length > 0 && checkedRows.length === agreeing.length;
  const loadChecked = async () => { for (const r of checkedRows) await decide(r, "approve", r.candidates[0]!.value); };
  return (
    <>
      {wire.routing && wire.account && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border p-3">
          <span className="text-sm">Wire details found: routing •••• {wire.routing.slice(-4)}, account •••• {wire.account.slice(-4)}{wire.bank ? ` at ${wire.bank}` : ""}.</span>
          {wireSaved ? <Badge variant="outline">Saved, waiting for verification</Badge>
            : <Button className="ml-auto" disabled={busy === "wire"} onClick={() => void saveWire()}>Save wire details for verification</Button>}
        </div>
      )}
      {agreeing.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/40 p-3">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={allChecked} onCheckedChange={(v) => setUnchecked(v ? {} : Object.fromEntries(agreeing.map((r) => [r.key, true])))} aria-label="Select all details" />
            Select all
          </label>
          <span className="text-sm text-muted-foreground">Unchecked details are not loaded.</span>
          <Button className="ml-auto" disabled={!!busy || !checkedRows.length} onClick={() => void loadChecked()}>Load {checkedRows.length} checked detail{checkedRows.length === 1 ? "" : "s"}</Button>
        </div>
      )}
        {multiClass && rows.some((r) => r.group === "fees") && (
          <p className="rounded-md bg-muted p-3 text-sm">This fund has more than one class. Fees here save to the default terms. Set each class on Fees and terms.</p>
        )}

        {groups.map(({ g, items }) => (
          <div key={g} className="space-y-2">
            <h3 className="text-base font-semibold">{GROUP_LABEL[g]}</h3>
            <div className="divide-y rounded-md border">
              {items.map((r) => {
                const done = decided[r.key];
                const one = r.candidates[0]!;
                return (
                  <div key={r.key} className="space-y-2 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {r.status === "suggested" && !done && !flags[r.key] && <Checkbox checked={!unchecked[r.key]} onCheckedChange={(v) => setUnchecked((u) => ({ ...u, [r.key]: !v }))} aria-label={`Load ${r.label}`} />}
                      <span className="font-medium">{r.label}</span>
                      {r.status === "matches" && <Badge variant="secondary">Already matches</Badge>}
                      {r.status === "suggested" && !done && <Badge>Suggested</Badge>}
                      {r.status === "conflict" && !done && <Badge variant="destructive">Documents disagree</Badge>}
                      {r.status === "reference" && <Badge variant="outline">For reference</Badge>}
                      {flags[r.key] && !done && <Badge variant="destructive">Check this amount</Badge>}
                      {done && <Badge variant="outline">{done.d === "approved" ? "Approved" : done.d === "updated" ? "Updated" : "Denied"}</Badge>}
                    </div>
                    {flags[r.key] && !done && <p className="text-sm text-destructive">{flags[r.key]}</p>}
                    <div className="break-words text-sm text-muted-foreground">Currently in Details: {r.current ? displayFieldValue(r.kind, r.current) : "Not set yet"}</div>
                    <div className="text-sm font-medium text-muted-foreground">{r.candidates.length > 1 ? "Found in documents (pick one):" : "Found in documents:"}</div>
                    {r.candidates.map((c) => (
                      <div key={c.value} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className={done?.d === "updated" ? "line-through" : ""}>{displayFieldValue(r.kind, c.value)}</span>
                        <span className="min-w-0 break-words text-muted-foreground">from {srcText(c.sources)}</span>
                        {r.status === "conflict" && !done && <Button size="sm" disabled={busy === r.key} onClick={() => decide(r, "approve", c.value)}>Use this</Button>}
                      </div>
                    ))}
                    {done?.d === "updated" && <div className="text-sm font-medium">{displayFieldValue(r.kind, done.value ?? null)}</div>}
                    {r.status === "reference" && (
                      <p className="text-sm text-muted-foreground">
                        {r.group === "banking" ? "Use Save wire details above, then verify on Money → Accounts & wires." : r.group === "tax" ? "Check this matches the fund's legal name on the Tax step." : r.group === "questions" ? "Use this when setting up investor questions." : r.group === "sec" ? "Compare this with the fund's Compliance tab. Nothing is filed or sent." : "Set this on its own setup step."}
                      </p>
                    )}
                    {!done && (r.status === "suggested" || r.status === "conflict") && (
                      editing?.key === r.key ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <Input className="max-w-sm" value={editing.text} onChange={(e) => setEditing({ key: r.key, text: e.target.value })} aria-label={`Corrected ${r.label}`} />
                          <Button size="sm" disabled={busy === r.key || !editing.text.trim()} onClick={() => decide(r, "update", r.kind === "cents" ? editing.text.replace(/[$,\s]/g, "") : editing.text)}>Save correction</Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {r.status === "suggested" && <Button size="sm" disabled={busy === r.key} onClick={() => decide(r, "approve", one.value)}>Approve</Button>}
                          <Button size="sm" variant="outline" disabled={busy === r.key} onClick={() => decide(r, "deny", null)}>Deny</Button>
                          <Button size="sm" variant="outline" disabled={busy === r.key} onClick={() => setEditing({ key: r.key, text: editableFieldValue(r.kind, one.value) })}>Update</Button>
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
    </>
  );
}
