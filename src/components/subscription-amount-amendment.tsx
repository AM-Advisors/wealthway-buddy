import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { AmendmentEmailStatus, amendmentEmailToast } from "./amendment-email-status";
import { InvestorAmountsFigures } from "./investor-amounts";
import { amountAmendmentsFn, requestAmountAmendmentFn, signAmountAmendmentFn, cancelAmountAmendmentFn, amountAmendmentCopyFn } from "@/lib/subscription-amount-amendment.functions";
import { amountAmendmentProblem, amountAmendmentText, usdCentsText, type AmountAmendment } from "@/lib/subscription-amount-amendment";
import type { AmendmentSource } from "@/lib/subscription-date-amendment";

const key = (id: string) => ["subscription-amount-amendments", id];

/** Signed, committed and received for one investor, at the top of their record. */
export function InvestorAmountsCard({ onboardingId }: { onboardingId: string }) {
  const load = useServerFn(amountAmendmentsFn);
  const q = useQuery({ queryKey: key(onboardingId), queryFn: () => load({ data: { onboardingId } }), retry: false });
  if (q.isError) return <p role="alert">Amounts could not be loaded. Reload to try again.</p>;
  const a = q.data?.amounts;
  if (!a) return null;
  const open = q.data?.amendments.some((r) => r.status === "open");
  return <Card><CardHeader><CardTitle className="text-lg">Amounts</CardTitle></CardHeader><CardContent className="space-y-3">
    <InvestorAmountsFigures signedCents={a.signedCents} committedCents={a.committedCents} receivedCents={a.receivedCents} remainingCents={a.remainingCents} />
    {a.notes.map((note) => <p key={note} role="status" className="text-sm font-medium text-destructive">{note}</p>)}
    {a.differs ? <p className="text-sm text-muted-foreground">{open ? "An amount amendment is waiting for the investor's signature." : "To bring the paperwork in line, prepare an amount amendment under Documents."}</p> : null}
    {q.data?.calledCents ? <p className="text-sm text-muted-foreground">Capital called to date: {usdCentsText(q.data.calledCents)}</p> : null}
    <p className="text-xs text-muted-foreground">Signed for comes from the signed subscription agreement or a signed amount amendment. Received counts matched wires and earlier recorded receipts.</p>
  </CardContent></Card>;
}

export function AmountAmendmentPanel({ onboardingId, audience }: { onboardingId: string; audience: "team" | "investor" }) {
  const load = useServerFn(amountAmendmentsFn); const qc = useQueryClient(); const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: key(onboardingId), queryFn: () => load({ data: { onboardingId } }), retry: false });
  if (q.isError) return <p role="alert">Amount amendments could not be loaded. Reload to try again.</p>;
  if (!q.data) return null;
  const d = q.data;
  if (audience === "investor" && !d.amendments.length) return null;
  const hasOpen = d.amendments.some((r) => r.status === "open");
  const can = audience === "team" && d.canManage;
  const needed = Boolean(d.amounts?.differs);
  const refresh = () => qc.invalidateQueries({ queryKey: key(onboardingId) });
  return <Card><CardHeader><CardTitle className="text-lg">Subscription amount amendments</CardTitle></CardHeader><CardContent className="space-y-4">
    <p className="text-sm text-muted-foreground">When the commitment differs from the amount the investor signed for, for example after capital calls, a separate amendment records the new amount. The investor signs it. Original agreements, calls and money received stay unchanged.</p>
    {can ? <>
      <Button onClick={() => setOpen(true)} disabled={!needed || hasOpen || !d.sources.length}>Prepare amount amendment</Button>
      {!needed ? <p className="text-sm text-muted-foreground">{d.amounts?.signedCents == null ? "This investor has not signed a subscription agreement yet." : "The commitment equals the signed amount, so no amendment is needed."}</p> : hasOpen ? <p className="text-sm text-muted-foreground">One amendment is already waiting for signature.</p> : !d.sources.length ? <p className="text-sm text-muted-foreground">No signed subscription agreement is on file to amend. Add the signed copy first.</p> : null}
    </> : null}
    {d.amendments.map((r) => <AmountCard key={r.id} row={r} onboardingId={onboardingId} canSign={audience === "investor" && d.canSign} canManage={can} onChanged={refresh} />)}
    {can && d.amounts?.signedCents != null && d.amounts.committedCents != null && d.names ? <AmountDialog open={open} onOpenChange={setOpen} onboardingId={onboardingId} sources={d.sources} signedCents={d.amounts.signedCents} committedCents={d.amounts.committedCents} calledCents={d.calledCents} names={d.names} onSaved={refresh} /> : null}
  </CardContent></Card>;
}

function AmountDialog({ open, onOpenChange, onboardingId, sources, signedCents, committedCents, calledCents, names, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; onboardingId: string; sources: AmendmentSource[]; signedCents: number; committedCents: number; calledCents: number | null; names: { fund: string; investor: string }; onSaved: () => Promise<unknown> }) {
  const request = useServerFn(requestAmountAmendmentFn);
  const [reason, setReason] = useState(""); const [selected, setSelected] = useState<string[]>(sources.length === 1 ? [sources[0]!.key] : []); const [reviewed, setReviewed] = useState(false); const [busy, setBusy] = useState(false);
  const chosen = sources.filter((s) => selected.includes(s.key));
  const issue = amountAmendmentProblem({ signedCents, committedCents, newAmountCents: committedCents, reason, agreementCount: chosen.length, openAmendment: false });
  const text = amountAmendmentText({ fund: names.fund, investor: names.investor, signedCents, newCents: committedCents, reason, calledCents }, chosen);
  async function save() {
    if (issue || !reviewed || busy) return; setBusy(true);
    try { const r = await request({ data: { onboardingId, newAmountCents: committedCents, reason, agreements: chosen.map((s) => ({ key: s.key, fingerprint: s.fingerprint })) } }); await onSaved(); onOpenChange(false); amendmentEmailToast("Amendment saved.", r.emails); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto"><DialogHeader><DialogTitle>Prepare amount amendment</DialogTitle></DialogHeader>
    <p className="text-sm">Signed for {usdCentsText(signedCents)}. Committed now {usdCentsText(committedCents)}. The amendment changes the signed amount to the commitment. It does not issue a call or move money.</p>
    <div className="space-y-2"><p className="text-sm font-medium">Signed agreement this amends</p>{sources.map((s) => <label key={s.key} className="flex items-start gap-2 rounded-lg border p-3"><Checkbox checked={selected.includes(s.key)} onCheckedChange={(v) => { setReviewed(false); setSelected((prev) => v === true ? [...prev, s.key] : prev.filter((k) => k !== s.key)); }} /><span>{s.title}{s.version ? ` · Version ${s.version}` : ""}<span className="block text-sm text-muted-foreground">Signed: {s.signedAt ?? "Not confirmed"}</span></span></label>)}</div>
    <div><Label htmlFor="amount-amendment-reason">Reason the amount changed</Label><Textarea id="amount-amendment-reason" value={reason} onChange={(e) => { setReason(e.target.value); setReviewed(false); }} /></div>
    {chosen.length ? <div><h3 className="font-semibold">Amendment the investor will sign</h3><p className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{text}</p></div> : null}
    <label className="flex items-start gap-2"><Checkbox checked={reviewed} onCheckedChange={(v) => setReviewed(v === true)} /><span>I checked the signed original and reviewed this exact amendment.</span></label>
    {issue ? <p role="status" className="text-sm text-destructive">{issue}</p> : null}
    <p className="text-sm text-muted-foreground">Saving emails the investor a link to review and sign.</p>
    <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button disabled={Boolean(issue) || !reviewed || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save and email for signature"}</Button></div>
  </DialogContent></Dialog>;
}

function AmountCard({ row, onboardingId, canSign, canManage, onChanged }: { row: AmountAmendment; onboardingId: string; canSign: boolean; canManage: boolean; onChanged: () => Promise<unknown> }) {
  const sign = useServerFn(signAmountAmendmentFn); const cancel = useServerFn(cancelAmountAmendmentFn); const copy = useServerFn(amountAmendmentCopyFn);
  const [name, setName] = useState(""); const [agreed, setAgreed] = useState(false); const [busy, setBusy] = useState(false); const [confirm, setConfirm] = useState(false);
  async function run(fn: () => Promise<unknown>) { setBusy(true); try { await fn(); await onChanged(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } }
  return <div className="space-y-3 rounded-lg border p-4">
    <p className="font-medium">{row.status === "signed" ? "Signed amendment" : row.status === "cancelled" ? "Cancelled amendment" : "Awaiting investor signature"} · {usdCentsText(row.signedCents)} to {usdCentsText(row.newCents)} · {row.requestedAt.slice(0, 10)}</p>
    <p className="whitespace-pre-wrap text-sm">{row.text}</p>
    {row.signedAt ? <p>Signed by {row.signerName} on {row.signedAt}</p> : null}
    {row.status === "open" && canManage ? <AmendmentEmailStatus kind="amount" id={row.id} onboardingId={onboardingId} /> : null}
    <Button variant="outline" disabled={busy} onClick={() => void run(async () => { const r = await copy({ data: { id: row.id } }); const a = document.createElement("a"); a.href = r.url; a.rel = "noreferrer"; a.download = "subscription-amount-amendment.pdf"; document.body.appendChild(a); a.click(); a.remove(); })}>Download amendment</Button>
    {row.status === "open" && canSign ? <div className="space-y-3">
      <label className="flex items-start gap-2"><Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} /><span>I have read this amendment, agree to the new subscription amount and consent to signing it electronically. I understand my earlier signed agreements remain on file unchanged.</span></label>
      <Label htmlFor={`amount-amendment-name-${row.id}`}>Type your full legal name to sign the amendment</Label><Input id={`amount-amendment-name-${row.id}`} value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
      <Button disabled={!agreed || name.trim().length < 2 || busy} onClick={() => setConfirm(true)}>Sign amendment</Button>
      <Dialog open={confirm} onOpenChange={setConfirm}><DialogContent><DialogHeader><DialogTitle>Sign this amendment?</DialogTitle></DialogHeader><p>This signs only the amount amendment: {usdCentsText(row.signedCents)} to {usdCentsText(row.newCents)}. It does not move money.</p><Button variant="outline" onClick={() => setConfirm(false)}>Go back</Button><Button disabled={busy} onClick={() => void run(async () => { await sign({ data: { id: row.id, signerName: name, agreed, text: row.text } }); setConfirm(false); toast.success("Amendment signed."); })}>Confirm and sign amendment</Button></DialogContent></Dialog>
    </div> : null}
    {row.status === "open" && canManage ? <Button variant="ghost" disabled={busy} onClick={() => { const reason = window.prompt("Why are you cancelling this amendment?"); if (reason?.trim()) void run(() => cancel({ data: { id: row.id, reason } })); }}>Cancel amendment</Button> : null}
  </div>;
}
