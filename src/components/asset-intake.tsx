import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileText, Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fileToBase64, fmtDate, usdc } from "@/components/fund-tabs/shared";
import { INTAKE_FIELDS, INTAKE_LABELS, INTAKE_REQUIRED, blankIntake, intakeAsset, intakeDifferences, mergeIntake, type IntakeDocumentKind, type IntakeField, type IntakeReading, type IntakeSources, type IntakeValues, type KnownAsset } from "@/lib/asset-intake";
import { assetBankActivityFn, readAssetAgreementFn, saveAssetWithAgreementFn } from "@/lib/asset-intake.functions";
import { updateFundAssetFn } from "@/lib/asset-documents.functions";
import { ASSET_DOCUMENT_LABELS } from "@/lib/asset-documents";
import { invalidateFund } from "@/lib/fund-query-keys";
import { ASSET_CLASS_LABELS, PORTFOLIO_ASSET_CLASSES, type PortfolioAssetClass } from "@/lib/valuation-model";

type Picked = { id: string; fileName: string; base64: string; kind: IntakeDocumentKind; state: "reading" | "read" | "unread"; note: string | null; found: number };
export type IntakePrefill = { source: "planned" | "proposed"; id: string; values: Partial<IntakeValues>; agreementName: string | null };

const ACCEPT = ".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.webp,.csv,.txt";
const PLACEHOLDERS: Record<IntakeField, string> = { assetName: "Acme Inc. Series A", issuerName: "Acme Inc.", assetClass: "", instrument: "Preferred stock", acquisitionDate: "", cost: "0", quantity: "Optional", ownershipPct: "Optional" };

/** Reads picked agreements one at a time and fills only blank answers. */
function useAgreementFiles(fundId: string, onRead: (reading: IntakeReading, duplicates: KnownAsset[]) => number) {
  const read = useServerFn(readAssetAgreementFn);
  const [files, setFiles] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const patch = (id: string, next: Partial<Picked>) => setFiles((all) => all.map((f) => (f.id === id ? { ...f, ...next } : f)));
  const add = async (list: FileList | null) => {
    const picked = Array.from(list ?? []).slice(0, 5 - files.length);
    if (!picked.length) return;
    setBusy(true);
    try {
      for (const file of picked) {
        const id = crypto.randomUUID();
        let base64 = "";
        try { base64 = await fileToBase64(file); } catch { toast.error(`${file.name} couldn't be read from your computer.`); continue; }
        setFiles((all) => [...all, { id, fileName: file.name, base64, kind: all.some((f) => f.kind === "purchase_agreement") ? "other" : "purchase_agreement", state: "reading", note: null, found: 0 }]);
        try {
          const out = await read({ data: { fundId, fileName: file.name, base64 } });
          if (!out.read) { patch(id, { state: "unread", note: out.reason }); continue; }
          const found = onRead(out.reading, out.duplicates);
          patch(id, { state: "read", found, kind: out.reading.documentKind === "other" ? "purchase_agreement" : out.reading.documentKind, note: out.reading.truncated ? "Only the first part of this long file was read." : null });
        } catch (e) {
          patch(id, { state: "unread", note: e instanceof Error ? e.message : "This file couldn't be read. You can still save it and enter the details yourself." });
        }
      }
    } finally { setBusy(false); }
  };
  return { files, busy, add, remove: (id: string) => setFiles((all) => all.filter((f) => f.id !== id)), setKind: (id: string, kind: IntakeDocumentKind) => patch(id, { kind }), clear: () => setFiles([]) };
}

function FileRows({ files, onRemove, onKind }: { files: Picked[]; onRemove: (id: string) => void; onKind: (id: string, kind: IntakeDocumentKind) => void }) {
  if (!files.length) return null;
  return (
    <ul className="divide-y rounded-md border" aria-label="Files to save with this asset">
      {files.map((f) => (
        <li key={f.id} className="grid gap-3 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-medium"><FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /><span className="truncate">{f.fileName}</span></p>
            <p className="mt-1 text-xs text-muted-foreground" role="status">
              {f.state === "reading" ? "Reading…" : f.state === "read" ? `Read · ${f.found} detail${f.found === 1 ? "" : "s"} filled in` : "Not read. It will still be saved with the asset."}
              {f.note ? ` ${f.note}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={f.kind} onValueChange={(v) => onKind(f.id, v as IntakeDocumentKind)}>
              <SelectTrigger className="h-9 min-w-0 flex-1 sm:w-44 sm:flex-none" aria-label={`Document type for ${f.fileName}`}><SelectValue /></SelectTrigger>
              <SelectContent>{(["purchase_agreement", "ownership_confirmation", "certificate", "other"] as const).map((k) => <SelectItem key={k} value={k}>{ASSET_DOCUMENT_LABELS[k]}</SelectItem>)}</SelectContent>
            </Select>
            <Button size="icon" variant="ghost" aria-label={`Remove ${f.fileName}`} disabled={f.state === "reading"} onClick={() => onRemove(f.id)}><X className="h-4 w-4" /></Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function DropButton({ busy, onFiles, label }: { busy: boolean; onFiles: (list: FileList | null) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
      <Button type="button" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Upload className="mr-2 h-4 w-4" aria-hidden />}{busy ? "Reading…" : label}
      </Button>
    </>
  );
}

/** Add an asset: drop in the agreement to fill the answers, review them, then save the asset and the agreement together. */
export function AssetIntake({ fundId, prefill, onDone }: { fundId: string; prefill?: IntakePrefill | null; onDone?: () => void }) {
  const qc = useQueryClient();
  const save = useServerFn(saveAssetWithAgreementFn);
  const [form, setForm] = useState<IntakeValues>(() => ({ ...blankIntake(), assetClass: "private_preferred", ...(prefill?.values ?? {}) }));
  const [sources, setSources] = useState<IntakeSources>({});
  const [note, setNote] = useState("");
  const [points, setPoints] = useState<IntakeReading["reviewPoints"]>([]);
  const [duplicates, setDuplicates] = useState<KnownAsset[]>([]);
  const [existing, setExisting] = useState<KnownAsset | null>(null);
  const [readOnce, setReadOnce] = useState(false);
  const live = useRef({ form, sources });
  live.current = { form, sources };

  useEffect(() => { if (prefill) setForm({ ...blankIntake(), assetClass: "private_preferred", ...prefill.values }); }, [prefill?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const agreements = useAgreementFiles(fundId, (reading, dup) => {
    // The first reading may replace the starting type, which nobody chose yet.
    const base = readOnce || live.current.sources.assetClass !== undefined ? live.current.form : { ...live.current.form, assetClass: reading.values.assetClass ? "" : live.current.form.assetClass };
    const merged = mergeIntake(base, live.current.sources, reading);
    live.current = { form: merged.form, sources: merged.sources };
    setForm(merged.form); setSources(merged.sources); setReadOnce(true);
    setPoints((all) => [...all, ...reading.reviewPoints].slice(0, 8));
    setDuplicates((all) => [...all, ...dup.filter((d) => !all.some((a) => a.id === d.id))]);
    return merged.filled.length;
  });

  const checked = intakeAsset(form);
  const reset = () => { setForm({ ...blankIntake(), assetClass: "private_preferred" }); setSources({}); setNote(""); setPoints([]); setDuplicates([]); setExisting(null); setReadOnce(false); agreements.clear(); };
  const saveM = useMutation({
    mutationFn: () => save({ data: { fundId, existingAssetId: existing?.id ?? null, form, note: note.trim() || null, files: agreements.files.map((f) => ({ fileName: f.fileName, base64: f.base64, kind: f.kind })), plannedId: prefill?.source === "planned" ? prefill.id : null, proposedId: prefill?.source === "proposed" ? prefill.id : null } }),
    onSuccess: (out) => {
      toast.success(out.created ? (out.documents ? "Asset and agreement saved." : "Asset saved.") : "Agreement filed on the asset.");
      reset(); void invalidateFund(qc, fundId); void qc.invalidateQueries({ queryKey: ["asset-connections", fundId] }); onDone?.();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const set = (name: IntakeField, value: string) => { setForm((f) => ({ ...f, [name]: value })); setSources((s) => { const next = { ...s }; delete next[name]; return next; }); };
  const hint = (name: IntakeField) => {
    const source = sources[name];
    if (source !== undefined) return <span className="text-xs text-muted-foreground">From the agreement{source ? `, ${source}` : ""}</span>;
    if (readOnce && !form[name].trim()) return <span className="text-xs text-amber-700 dark:text-amber-400">Not found{INTAKE_REQUIRED.includes(name) ? ", please enter" : ", optional"}</span>;
    return null;
  };
  const reading = agreements.files.some((f) => f.state === "reading");
  const canSave = !reading && !saveM.isPending && (existing ? agreements.files.length > 0 : checked.ok);

  return (
    <section aria-label="Add an asset" className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <DropButton busy={agreements.busy} onFiles={agreements.add} label={agreements.files.length ? "Add another file" : "Add the agreement"} />
        <p className="text-sm text-muted-foreground">{agreements.files.length ? "Check each answer below, then save." : "We read it and fill in the details below. Or enter the details yourself."}</p>
      </div>
      {prefill ? <p className="text-sm text-muted-foreground">Started from the {prefill.source === "proposed" ? "Close Request" : "fund Details"} entry.{prefill.agreementName ? ` Its purchase agreement (${prefill.agreementName}) will be saved with the asset.` : ""}</p> : null}
      <FileRows files={agreements.files} onRemove={agreements.remove} onKind={agreements.setKind} />

      {duplicates.length > 0 && !existing ? (
        <Alert>
          <AlertTitle>This fund may already have this asset</AlertTitle>
          <AlertDescription className="space-y-2">
            {duplicates.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{d.assetName}{d.issuerName && d.issuerName !== d.assetName ? ` · ${d.issuerName}` : ""}</span>
                <Button size="sm" variant="outline" onClick={() => setExisting(d)}>Add to existing asset</Button>
              </div>
            ))}
            <p className="text-xs">Or keep going below to add it as a separate asset.</p>
          </AlertDescription>
        </Alert>
      ) : null}

      {existing ? (
        <Alert>
          <AlertTitle>Filing on {existing.assetName}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>The files above will be saved on the existing asset. Its recorded details stay as they are.</span>
            <Button size="sm" variant="ghost" onClick={() => setExisting(null)}>Add as a new asset instead</Button>
          </AlertDescription>
        </Alert>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {INTAKE_FIELDS.map((name) => (
            <div key={name} className="space-y-1">
              <Label htmlFor={`intake-${name}`}>{INTAKE_LABELS[name]}{name === "cost" ? " ($)" : ""}{INTAKE_REQUIRED.includes(name) ? "" : name === "acquisitionDate" || name === "instrument" ? "" : " (optional)"}</Label>
              {name === "assetClass" ? (
                <Select value={form.assetClass} onValueChange={(v) => set("assetClass", v)}>
                  <SelectTrigger id="intake-assetClass"><SelectValue placeholder="Choose a type" /></SelectTrigger>
                  <SelectContent>{PORTFOLIO_ASSET_CLASSES.map((c) => <SelectItem key={c} value={c}>{ASSET_CLASS_LABELS[c]}</SelectItem>)}</SelectContent>
                </Select>
              ) : (
                <Input id={`intake-${name}`} type={name === "acquisitionDate" ? "date" : "text"} inputMode={name === "cost" || name === "quantity" || name === "ownershipPct" ? "decimal" : undefined} value={form[name]} placeholder={PLACEHOLDERS[name]} onChange={(e) => set(name, e.target.value)} />
              )}
              {hint(name)}
            </div>
          ))}
          <div className="space-y-1 sm:col-span-2 lg:col-span-3">
            <Label htmlFor="intake-note">Deal notes (optional)</Label>
            <Input id="intake-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Round, lead investor, key terms" />
          </div>
        </div>
      )}

      {points.length > 0 ? (
        <div className="rounded-md border bg-muted/40 p-3 text-sm">
          <p className="font-medium">Check in the original</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{points.map((p, i) => <li key={i}>{p.text}{p.source ? ` (${p.source})` : ""}</li>)}</ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={!canSave} onClick={() => saveM.mutate()}>
          {saveM.isPending ? "Saving…" : existing ? "File on existing asset" : agreements.files.length || prefill?.agreementName ? "Save asset and agreement" : "Save asset"}
        </Button>
        {!existing && !checked.ok && (readOnce || form.assetName.trim()) ? <p className="text-sm text-muted-foreground" role="status">Still needed: {checked.missing.join(", ")}.</p> : null}
        {onDone ? <Button variant="ghost" onClick={() => { reset(); onDone(); }}>Cancel</Button> : null}
      </div>
      <p className="text-xs text-muted-foreground">The original file stays the authority. Saving records the asset and its documents only. It does not set a value, post to the books or move money, and investors never see these files.</p>
    </section>
  );
}

type Recorded = { id: string; assetName: string; issuerName: string; assetClass: string; instrument: string | null; acquisitionDate: string | null; quantity: number | null; ownershipPct: number | null; costBasisCents: number | null; note: string | null };
const recordedValues = (a: Recorded): IntakeValues => ({ assetName: a.assetName, issuerName: a.issuerName, assetClass: a.assetClass, instrument: a.instrument ?? "", acquisitionDate: a.acquisitionDate ?? "", cost: a.costBasisCents == null ? "" : String(a.costBasisCents / 100), quantity: a.quantity == null ? "" : String(a.quantity), ownershipPct: a.ownershipPct == null ? "" : String(a.ownershipPct) });
const shown = (name: IntakeField, value: string) => !value ? "Not recorded" : name === "assetClass" ? (ASSET_CLASS_LABELS[value as PortfolioAssetClass] ?? value) : name === "cost" ? usdc(Math.round(Number(value) * 100)) : name === "acquisitionDate" ? fmtDate(value) : value;

/** On an existing asset: file the agreement, then choose which differing details to take from it. */
export function AssetAgreementDialog({ fundId, asset, editBlocked, open, onOpenChange }: { fundId: string; asset: Recorded; editBlocked: string | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const qc = useQueryClient();
  const save = useServerFn(saveAssetWithAgreementFn);
  const update = useServerFn(updateFundAssetFn);
  const [reading, setReading] = useState<IntakeReading | null>(null);
  const [accepted, setAccepted] = useState<IntakeField[]>([]);
  const [filed, setFiled] = useState(false);
  const agreements = useAgreementFiles(fundId, (next) => {
    setReading((prev) => (prev ? { ...next, values: { ...next.values, ...prev.values }, sources: { ...next.sources, ...prev.sources }, reviewPoints: [...prev.reviewPoints, ...next.reviewPoints] } : next));
    return Object.keys(next.values).length;
  });
  const differences = reading ? intakeDifferences(recordedValues(asset), reading) : [];
  const close = () => { setReading(null); setAccepted([]); setFiled(false); agreements.clear(); onOpenChange(false); };
  const refresh = () => { void invalidateFund(qc, fundId); void qc.invalidateQueries({ queryKey: ["asset-connections", fundId] }); };
  const fileM = useMutation({
    mutationFn: () => save({ data: { fundId, existingAssetId: asset.id, form: blankIntake(), note: null, files: agreements.files.map((f) => ({ fileName: f.fileName, base64: f.base64, kind: f.kind })), plannedId: null, proposedId: null } }),
    onSuccess: () => { toast.success("Agreement filed on this asset."); setFiled(true); refresh(); if (!differences.length) close(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const updateM = useMutation({
    mutationFn: () => {
      const next = { ...recordedValues(asset) };
      for (const d of differences) if (accepted.includes(d.field)) next[d.field] = d.read;
      const checked = intakeAsset(next);
      if (!checked.ok) throw new Error(`Still needed: ${checked.missing.join(", ")}.`);
      const a = checked.asset;
      return update({ data: { fundId, assetId: asset.id, assetName: a.assetName, issuerName: a.issuerName, assetClass: a.assetClass, instrument: a.instrument, acquisitionDate: a.acquisitionDate, quantity: a.quantity, ownershipPct: a.ownershipPct, costBasisCents: a.costCents, note: asset.note } });
    },
    onSuccess: () => { toast.success("Asset details updated."); refresh(); close(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const busy = agreements.files.some((f) => f.state === "reading");

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add the agreement for {asset.assetName}</DialogTitle>
          <DialogDescription>The file is saved on this asset. If it says something different from what is recorded, you choose what to update. Nothing changes on its own.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!filed ? <DropButton busy={agreements.busy} onFiles={agreements.add} label={agreements.files.length ? "Add another file" : "Choose the agreement"} /> : null}
          <FileRows files={agreements.files} onRemove={filed ? () => undefined : agreements.remove} onKind={agreements.setKind} />
          {reading && !busy ? (
            differences.length === 0 ? <p className="text-sm text-muted-foreground" role="status">The agreement matches what is recorded on this asset.</p> : (
              <div className="space-y-2">
                <p className="text-sm font-medium">The agreement differs from the recorded details</p>
                {editBlocked ? <p className="text-sm text-muted-foreground">{editBlocked}</p> : null}
                <ul className="divide-y rounded-md border">
                  {differences.map((d) => (
                    <li key={d.field} className="flex items-start gap-3 p-3 text-sm">
                      <input type="checkbox" id={`diff-${d.field}`} className="mt-1 h-4 w-4" disabled={Boolean(editBlocked)} checked={accepted.includes(d.field)} onChange={(e) => setAccepted((all) => (e.target.checked ? [...all, d.field] : all.filter((f) => f !== d.field)))} />
                      <label htmlFor={`diff-${d.field}`} className="min-w-0">
                        <span className="font-medium">{d.label}</span>
                        <span className="block text-muted-foreground">Recorded: {shown(d.field, d.recorded)}</span>
                        <span className="block">Agreement: {shown(d.field, d.read)}{d.source ? ` (${d.source})` : ""}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )
          ) : null}
          <div className="flex flex-wrap gap-2">
            {!filed ? <Button disabled={busy || !agreements.files.length || fileM.isPending} onClick={() => fileM.mutate()}>{fileM.isPending ? "Saving…" : "Save agreement on this asset"}</Button> : null}
            {filed && differences.length > 0 ? <Button disabled={!accepted.length || updateM.isPending || Boolean(editBlocked)} onClick={() => updateM.mutate()}>{updateM.isPending ? "Updating…" : "Update selected details"}</Button> : null}
            <Button variant="ghost" onClick={close}>{filed ? "Keep recorded details" : "Cancel"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Read-only: the bank lines matched to this asset, from Bank activity and Statement review. */
export function AssetBankActivity({ fundId, assetId, costCents }: { fundId: string; assetId: string; costCents: number | null }) {
  const load = useServerFn(assetBankActivityFn);
  const q = useQuery({ queryKey: ["asset-bank-activity", fundId, assetId], queryFn: () => load({ data: { fundId, assetId } }), retry: false });
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading bank activity…</p>;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{q.error.message}</p>;
  if (!q.data.allowed) return <p className="text-sm text-muted-foreground">Bank activity is not included in your access to this fund.</p>;
  const { lines, totals } = q.data;
  if (!lines.length) return <p className="text-sm text-muted-foreground">No bank lines are matched to this asset yet. Choose this asset on a line in the fund's Bank activity or Statement review to connect it.</p>;
  const gap = totals && costCents != null ? totals.paidCents - costCents : null;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge variant="secondary">Paid from the bank {usdc(totals?.paidCents ?? 0)}</Badge>
        {totals && totals.receivedCents > 0 ? <Badge variant="secondary">Received {usdc(totals.receivedCents)}</Badge> : null}
        {gap != null ? <Badge variant={gap === 0 ? "secondary" : "outline"}>{gap === 0 ? "Matches recorded cost" : `${usdc(Math.abs(gap))} ${gap > 0 ? "more" : "less"} than recorded cost`}</Badge> : null}
      </div>
      <ul className="divide-y rounded-md border">
        {lines.map((l) => (
          <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 p-3 text-sm">
            <div className="min-w-0"><p className="truncate font-medium">{l.description}</p><p className="text-xs text-muted-foreground">{fmtDate(l.postedOn)}</p></div>
            <p className="tabular-nums">{l.direction === "out" ? "-" : "+"}{usdc(Math.abs(l.amountCents))}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
