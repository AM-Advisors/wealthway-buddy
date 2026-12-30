import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { countLabel } from "@/lib/distribution-info-request";
import { distributionInfoStatusFn, resendDistributionInfoRequestFn } from "@/lib/distribution-info-request.functions";
import { releaseConfirmationHoldFn } from "@/lib/investor-info-confirmation.functions";
import { CONFIRMATION_HOLD_MESSAGE, overrideReasonProblem } from "@/lib/investor-info-confirmation";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null);

export type DistributionHold = { lineId: string; onboardingId: string; askedAt: string | null };

export type DistributionInfoRow = {
  lineId: string;
  displayName: string;
  items: string[];
  requestedAt: string | null;
  outcome: string | null;
  outcomeLabel: string;
};

/** Loads missing-info status per investor line and handles per-row Send / Send again. */
export function useDistributionInfoRequests(batchId: string, enabled = true) {
  const queryClient = useQueryClient();
  const load = useServerFn(distributionInfoStatusFn);
  const resend = useServerFn(resendDistributionInfoRequestFn);
  const release = useServerFn(releaseConfirmationHoldFn);
  const { data } = useQuery({
    queryKey: ["distribution-info-status", batchId],
    queryFn: () => load({ data: { batchId } }),
    enabled,
    retry: false,
  });
  const sendM = useMutation({
    mutationFn: (lineId: string) => resend({ data: { lineId } }),
    onSuccess: (r: any) => {
      if (r?.outcome === "sent") toast.success("Email sent with the upcoming distribution and what is still needed.");
      else if (r?.outcome === "opted_out") toast.error("This investor opted out of emails, so nothing was sent.");
      else if (r?.outcome === "no_email") toast.error("No email address is on file for this investor.");
      else toast.error("The email could not be sent. Try again later.");
      queryClient.invalidateQueries({ queryKey: ["distribution-info-status", batchId] });
    },
    onError: (e: any) => toast.error(e?.message ?? "That didn't send."),
  });
  const open = Boolean(data?.open);
  const rows: DistributionInfoRow[] = open ? (data?.rows ?? []) : [];
  const byLineId = new Map(rows.map((r) => [r.lineId, r]));
  const holds: DistributionHold[] = ((data as any)?.holds ?? []) as DistributionHold[];
  const releaseM = useMutation({
    mutationFn: (input: { onboardingId: string; reason: string }) => release({ data: { offeringId: String((data as any)?.offeringId ?? ""), ...input } }),
    onSuccess: () => {
      toast.success("Payment hold released. Every other payment safeguard still applies.");
      queryClient.invalidateQueries({ queryKey: ["distribution-info-status", batchId] });
      queryClient.invalidateQueries({ queryKey: ["info-confirmations"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "The hold could not be released."),
  });
  return {
    open,
    rows,
    byLineId,
    /** Payments waiting on the investor's confirmation, the same hold the confirmation list shows. */
    holdByLineId: new Map(holds.map((h) => [h.lineId, h])),
    canReleaseHold: Boolean((data as any)?.canReleaseHold),
    releaseHold: (onboardingId: string, reason: string) => releaseM.mutateAsync({ onboardingId, reason }),
    isReleasing: releaseM.isPending,
    resend: (lineId: string) => sendM.mutate(lineId),
    isSending: sendM.isPending,
    sendingLineId: sendM.isPending ? sendM.variables : null,
  };
}

/**
 * Fund team and Harmonious: which investors still owe information on an approved
 * distribution, what they were asked for and whether the email went out. Asking only.
 */
export function DistributionInfoRequests({ batchId }: { batchId: string }) {
  const { open, rows, resend, isSending } = useDistributionInfoRequests(batchId, true);
  if (!open) return null;
  return (
    <section aria-label="Investor information needed" className="space-y-2 rounded-md border p-3">
      <p className="text-base font-medium">{countLabel(rows.length)}</p>
      {rows.length ? (
        <p className="text-sm text-muted-foreground">
          Each investor is emailed their upcoming distribution together with what is still needed. Nothing is paid until their details pass the usual checks.
        </p>
      ) : null}
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.lineId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md bg-muted/40 p-3">
            <div className="min-w-0 space-y-1">
              <p className="truncate text-sm font-medium">{r.displayName}</p>
              <p className="text-sm text-muted-foreground">Needs: {r.items.join(", ")}</p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={r.outcome === "sent" ? "secondary" : "outline"}>{r.outcome === "sent" ? "Information requested" : r.outcomeLabel}</Badge>
                {r.requestedAt ? <span className="text-xs text-muted-foreground">{r.outcome === "sent" ? "Emailed" : "Tried"} {day(r.requestedAt)}</span> : null}
              </div>
            </div>
            <Button size="sm" variant="outline" className="shrink-0" disabled={isSending} onClick={() => resend(r.lineId)}>
              {r.requestedAt ? "Send again" : "Send email"}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The hold on one investor's distribution row: why the payment waits, and the same release the confirmation list offers. */
export function DistributionHoldBadge({ name, hold, canRelease, busy, onRelease }: {
  name: string; hold: DistributionHold; canRelease: boolean; busy: boolean; onRelease: (onboardingId: string, reason: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant="destructive" title={CONFIRMATION_HOLD_MESSAGE}>Payment held</Badge>
      <span className="text-xs text-muted-foreground">Waiting for the investor to confirm their details{day(hold.askedAt) ? `, asked ${day(hold.askedAt)}` : ""}</span>
      {canRelease && <Button size="sm" variant="outline" onClick={() => { setReason(""); setOpen(true); }}>Release hold</Button>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Release the payment hold for {name}?</DialogTitle>
            <DialogDescription>Their payment will no longer wait for their confirmation. Every other payment safeguard still applies. The reason is kept and cannot be changed.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor={`release-hold-${hold.lineId}`}>Reason</Label>
            <Textarea id={`release-hold-${hold.lineId}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={busy || Boolean(overrideReasonProblem(reason))} onClick={async () => { try { await onRelease(hold.onboardingId, reason); setOpen(false); } catch { /* the error is shown as a message */ } }}>Release hold</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
