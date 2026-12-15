import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { recordManualReceiptFn, recordedReceiptsFn, removeRecordedReceiptFn } from "@/lib/investor-onboarding.functions";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { prettyStatus } from "@/lib/status";

const usd = (c: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(c / 100);

/** Staff-only: record money received for this investment without loading a bank statement. */
export function ManualReceiptCard({ onboardingId }: { onboardingId: string }) {
  const record = useServerFn(recordManualReceiptFn);
  const qc = useQueryClient();
  const [amount, setAmount] = useState("");
  const [receivedOn, setReceivedOn] = useState(new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cents = Math.round(Number(amount.replace(/[$,\s]/g, "")) * 100);

  const submit = async () => {
    if (!(cents > 0)) { toast.error("Enter the amount received."); return; }
    if (!window.confirm(`Record ${usd(cents)} received on ${receivedOn}? This is added to the investor's record and cannot be edited later.`)) return;
    setBusy(true);
    try {
      const r = await record({ data: { onboardingId, amountCents: cents, receivedOn, reference, note: note || null } });
      toast.success(`Recorded. ${usd(r.fundedAmountCents)} of ${usd(r.expectedAmountCents)} received · ${prettyStatus(r.fundingStatus)}`);
      setAmount(""); setReference(""); setNote("");
      qc.invalidateQueries();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Card className="md:col-span-2">
      <CardHeader>
        <CardTitle className="text-base">Record money received</CardTitle>
        <CardDescription>Mark this investor's money as received without loading a bank statement. You can record it at any step, even before the investor has started. Their remaining steps and your approval are still needed before they are admitted. Each entry is kept in the history; nothing is moved.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="mr-amount">Amount received (USD)</Label><Input id="mr-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="100,000" /></div>
        <div className="space-y-1"><Label htmlFor="mr-date">Date received</Label><Input id="mr-date" type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="mr-ref">Wire or check reference</Label><Input id="mr-ref" value={reference} onChange={(e) => setReference(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="mr-note">Note (optional)</Label><Input id="mr-note" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="sm:col-span-2"><Button onClick={submit} disabled={busy || !(cents > 0) || reference.trim().length < 2}>{busy ? "Recording…" : "Record money received"}</Button></div>
        <RecordedReceipts onboardingId={onboardingId} />
      </CardContent>
    </Card>
  );
}

/** Receipts recorded by hand, with a way to remove one entered by mistake. The entry stays in the history. */
function RecordedReceipts({ onboardingId }: { onboardingId: string }) {
  const load = useServerFn(recordedReceiptsFn);
  const remove = useServerFn(removeRecordedReceiptFn);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["recorded-receipts", onboardingId], queryFn: () => load({ data: { onboardingId } }) });
  const [target, setTarget] = useState<{ id: string; amountCents: number; reference: string | null } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => { if (!busy) { setTarget(null); setReason(""); } };
  const confirm = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const r = await remove({ data: { onboardingId, receiptEventId: target.id, reason } });
      toast.success(`Removed. ${usd(r.fundedAmountCents)} of ${usd(r.expectedAmountCents)} received · ${prettyStatus(r.fundingStatus)}`);
      setTarget(null); setReason("");
      qc.invalidateQueries();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  if (q.isLoading) return <p className="text-sm text-muted-foreground sm:col-span-2">Loading recorded receipts…</p>;
  if (q.error || !q.data) return <div role="alert" className="space-y-2 sm:col-span-2"><p className="text-sm text-destructive">Recorded receipts couldn’t load.</p><Button variant="outline" onClick={() => void q.refetch()}>Retry</Button></div>;
  const d = q.data;
  if (!d.receipts.length) return null;
  const after = target ? d.receivedCents - target.amountCents : 0;
  return (
    <section aria-label="Receipts recorded by hand" className="space-y-2 border-t pt-4 sm:col-span-2">
      <h4 className="text-base font-medium">Receipts recorded by hand</h4>
      <p className="text-sm text-muted-foreground">Total received {usd(d.receivedCents)} of {usd(d.expectedCents)}. If a receipt was entered twice or by mistake, remove it here. The entry and your reason stay in the history.</p>
      <ul className="divide-y rounded-md border">
        {d.receipts.map((r) => (
          <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3 text-base">
            <div className="min-w-0">
              <p className={r.removed ? "font-medium text-muted-foreground line-through" : "font-medium"}>{usd(r.amountCents)}</p>
              <p className="break-words text-sm text-muted-foreground">{[r.receivedOn ? `Received ${r.receivedOn}` : null, r.reference ? `Reference ${r.reference}` : null].filter(Boolean).join(" · ")}</p>
              {r.removed ? <p className="break-words text-sm text-muted-foreground">Removed{r.removedReason ? `: ${r.removedReason}` : ""}</p> : r.blocked ? <p className="text-sm text-muted-foreground">{r.blocked}</p> : null}
            </div>
            {!r.blocked && <Button variant="outline" className="min-h-11 shrink-0 text-base" onClick={() => setTarget({ id: r.id, amountCents: r.amountCents, reference: r.reference })}>Remove</Button>}
          </li>
        ))}
      </ul>
      <AlertDialog open={!!target} onOpenChange={(open) => { if (!open) close(); }}>
        <AlertDialogContent className="w-[calc(100%-2rem)] rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl">Remove this {target ? usd(target.amountCents) : ""} receipt?</AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-relaxed">Total received will change from {usd(d.receivedCents)} to {usd(after)}. Use this only for a receipt entered twice or by mistake. No money is moved, and the entry stays in the history as removed.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1"><Label htmlFor="mr-remove-reason" className="text-base">Why is it being removed?</Label><Textarea id="mr-remove-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: the same wire was entered twice" /></div>
          <AlertDialogFooter className="gap-2">
            <Button variant="outline" className="min-h-11 text-base" disabled={busy} onClick={close}>Go back</Button>
            <Button className="min-h-11 text-base" disabled={busy || reason.trim().length < 5} onClick={() => void confirm()}>{busy ? "Removing…" : "Remove receipt"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
