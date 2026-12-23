import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
import { readTransferPaperworkFn } from "@/lib/investor-changes.functions";
import { DETAIL_LABELS } from "@/lib/investor-changes-model";
const FIELD_LABELS: Record<string, string> = { ...DETAIL_LABELS, kind: "Transfer type", commitment: "Commitment to transfer ($)", funded: "Money received to move ($)", effectiveDate: "Effective date", reason: "Reason", fromName: "Transferring holder" };
import type { TransferPaperwork, TransferReading } from "@/lib/transfer-paperwork";

export function TransferPaperworkInput({ onboardingId, value, onChange, onUse, onBusy }: {
  onboardingId: string; value: TransferPaperwork | null; onChange: (p: TransferPaperwork | null) => void;
  onUse: (r: TransferReading) => void; onBusy: (busy: boolean) => void;
}) {
  const read = useServerFn(readTransferPaperworkFn);
  const [reading, setReading] = useState<TransferReading | null>(null);
  const [busy, setBusy] = useState(false);
  async function load(file: File) {
    if (file.size > 10 * 1024 * 1024) { toast.error("Paperwork must be 10 MB or smaller."); return; }
    const base64 = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(",")[1] ?? ""); r.onerror = reject; r.readAsDataURL(file); });
    onChange({ file: { fileName: file.name, contentType: file.type, base64 }, reviewed: false, requirements: [] }); setReading(null);
  }
  async function readFile() {
    if (!value || busy) return;
    setBusy(true); onBusy(true);
    try { const r = await read({ data: { onboardingId, file: value.file } }); setReading(r); onChange({ ...value, reviewed: false, requirements: r.requirements }); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); onBusy(false); }
  }
  return <section aria-labelledby="transfer-paperwork-title" className="space-y-3 rounded-lg border p-3">
    <h3 id="transfer-paperwork-title" className="text-lg font-semibold">Transfer paperwork (optional)</h3>
    <p className="text-sm text-muted-foreground">Upload an existing agreement. Read it to suggest details, then finish anything missing. The original is kept when you save. Reading never supplies signatures, verification or approval.</p>
    <Label htmlFor="transfer-paperwork-file">Membership transfer paperwork</Label>
    <Input id="transfer-paperwork-file" type="file" accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.txt" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void load(file).catch(() => toast.error("Couldn't open this file.")); }} />
    {value && <>
      <p>{value.file.fileName}</p>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" disabled={busy} onClick={() => void readFile()}>{busy ? "Reading paperwork…" : "Read paperwork"}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => { onChange(null); setReading(null); }}>Remove paperwork</Button></div>
      {reading && <div className="space-y-2"><p className="font-medium">Suggested details, review before using</p>
        {reading.fields.map((f, i) => <p key={i} className="text-sm">{FIELD_LABELS[f.key] ?? "Detail"}: {f.value} · {f.source}</p>)}
        {reading.warnings.map((w, i) => <p key={i} role="status" className="text-sm text-destructive">{w}</p>)}
        <Button type="button" variant="outline" onClick={() => { onUse(reading); onChange({ ...value, reviewed: false }); }}>Use paperwork details</Button>
      </div>}
      <p className="text-sm text-muted-foreground">Check every page for additional requirements. Add any the reader missed. For signatures or attachments, record where the completed evidence is filed, not a new signature.</p>
      {value.requirements.map((q, i) => <div key={i}><Label htmlFor={`paperwork-answer-${i}`}>{q.label}</Label><p className="text-sm text-muted-foreground">{q.source}</p><Input id={`paperwork-answer-${i}`} value={q.answer} placeholder="Required details or location of completed evidence" onChange={(e) => onChange({ ...value, reviewed: false, requirements: value.requirements.map((r, n) => n === i ? { ...r, answer: e.target.value } : r) })} /></div>)}
      <Button type="button" variant="outline" disabled={value.requirements.length >= 30} onClick={() => { const label = window.prompt("What else does the paperwork require?"); if (label?.trim()) onChange({ ...value, reviewed: false, requirements: [...value.requirements, { label: label.trim().slice(0, 300), source: "Manual review", answer: "" }] }); }}>Add a paperwork requirement</Button>
      <label className="flex items-start gap-2 text-sm"><Checkbox checked={value.reviewed} onCheckedChange={(v) => onChange({ ...value, reviewed: v === true })} /><span>I checked all pages against the transfer details and listed every remaining requirement.</span></label>
    </>}
  </section>;
}
