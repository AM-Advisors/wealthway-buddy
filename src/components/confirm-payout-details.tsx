import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { confirmPayoutDetailsFn, payoutDetailsStatusFn, payoutInstructionDocumentUrlFn } from "@/lib/distributions.functions";
import { PAYOUT_CONFIRM_METHODS } from "@/lib/payout-details-confirm";

export const payoutDetailsKey = (onboardingId: string) => ["payout-details-status", onboardingId] as const;

/**
 * What is on file for one investor's payout bank details, and the separate step that confirms
 * them. Confirming never pays anything; only the last digits are shown.
 */
import { otherMethodsText } from "@/lib/bank-method-text";
import { BankInstructionsPanel } from "@/components/bank-instructions-panel";
export function ConfirmPayoutDetails({ onboardingId, onConfirmed, hideFullView = false }: { onboardingId: string; onConfirmed?: () => void; hideFullView?: boolean }) {
  const qc = useQueryClient();
  const load = useServerFn(payoutDetailsStatusFn);
  const confirm = useServerFn(confirmPayoutDetailsFn);
  const openDoc = useServerFn(payoutInstructionDocumentUrlFn);
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const q = useQuery({ queryKey: payoutDetailsKey(onboardingId), queryFn: () => load({ data: { onboardingId } }), retry: 1 });

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Checking bank details on file…</p>;
  if (q.isError || !q.data) return <p className="text-sm text-muted-foreground">Bank details on file could not be loaded. <button type="button" className="underline" onClick={() => void q.refetch()}>Try again</button></p>;
  const { pending, approved, canConfirm, enteredByYou, ownInvestment } = q.data;
  const describe = (d: NonNullable<typeof pending>) => `${d.bankName ?? "Bank"} · ${d.method === "ach" ? "ACH" : "Wire"} · account ending ${String(d.maskedAccount ?? "").slice(-4) || "?"}${otherMethodsText((d as any).otherMethods)}`;

  async function viewDocument(instructionId: string) {
    setOpeningId(instructionId);
    try {
      const r = await openDoc({ data: { instructionId } });
      window.open(r.url, "_blank", "noopener,noreferrer");
    } catch (e) { toast.error((e as Error).message); } finally { setOpeningId(null); }
  }

  async function submit() {
    setBusy(true);
    try {
      const r = await confirm({ data: { onboardingId, method, note: note.trim() } });
      toast.success(r.waitingUntil
        ? `Bank details confirmed. Because they replace earlier details, they can be used after ${new Date(r.waitingUntil).toLocaleString()}. No payment was sent.`
        : "Bank details confirmed. No payment was sent.");
      setMethod(""); setNote("");
      await qc.invalidateQueries({ queryKey: payoutDetailsKey(onboardingId) });
      // The same confirmation shows on the fund's distribution, wherever it was made.
      for (const key of ["distribution-sheet", "distributions-workspace", "distribution-info-status", "fund-distributions"]) void qc.invalidateQueries({ queryKey: [key] });
      onConfirmed?.();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">On file:</span>
        {approved ? <>
          <Badge>Confirmed</Badge>
          <span>{describe(approved)}</span>
          {approved.hasDocument ? <Button type="button" size="sm" variant="link" className="h-auto p-0" disabled={openingId === approved.id} onClick={() => void viewDocument(approved.id)}>{openingId === approved.id ? "Opening…" : `View bank instructions (${approved.documentName ?? "file"})`}</Button> : null}
        </> : !pending ? <span className="text-muted-foreground">No bank details yet.</span> : null}
        {pending ? <>
          <Badge variant="secondary">Waiting to be confirmed</Badge>
          <span>{describe(pending)}</span>
          {pending.hasDocument ? (
            <Button type="button" size="sm" variant="link" className="h-auto p-0" disabled={openingId === pending.id} onClick={() => void viewDocument(pending.id)}>{openingId === pending.id ? "Opening…" : `View bank instructions (${pending.documentName ?? "file"})`}</Button>
          ) : <span className="text-xs text-muted-foreground">No bank letter attached</span>}
        </> : null}
      </div>
      {!hideFullView && (pending || approved) ? <div className="flex flex-wrap gap-2"><BankInstructionsPanel target={{ onboardingId }} /></div> : null}
      {pending && ownInvestment ? <p className="text-muted-foreground">This is your own investment, so another manager of this fund or Harmonious confirms these details.</p> : null}
      {pending && canConfirm ? (
        <div className="space-y-3 rounded-md border bg-muted/20 p-3">
          <p className="font-medium">Confirm these bank details</p>
          <p className="text-muted-foreground">Check the details with the investor before confirming. Confirming is recorded with your name{enteredByYou ? ", and notes that you also entered them" : ""}. It does not send a payment.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>How you checked</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger aria-label="How you checked"><SelectValue placeholder="Choose one" /></SelectTrigger>
                <SelectContent>{PAYOUT_CONFIRM_METHODS.map((m) => <SelectItem key={m.key} value={m.key}>{m.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor={`payout-note-${onboardingId}`}>What you checked</Label>
              <Textarea id={`payout-note-${onboardingId}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: spoke with the investor and read back the last four digits" />
            </div>
          </div>
          <Button size="sm" disabled={busy || !method || note.trim().length < 8} onClick={submit}>{busy ? "Confirming…" : "Confirm bank details"}</Button>
        </div>
      ) : null}
    </div>
  );
}
