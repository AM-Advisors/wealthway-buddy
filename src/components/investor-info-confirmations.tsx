import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { overrideReasonProblem } from "@/lib/investor-info-confirmation";
import { infoConfirmationStatusFn, releaseConfirmationHoldFn, requestInfoConfirmationsFn } from "@/lib/investor-info-confirmation.functions";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null);

type Row = {
  onboardingId: string; name: string; contact?: string | null; state: "not_asked" | "asked" | "confirmed"; stateLabel: string; items: string[];
  askedAt: string | null; confirmedAt: string | null; emailOutcome: string | null; emailLabel: string | null; problem: string | null; inAskAll: boolean; held: boolean; holdReleased: boolean; holdReleaseReason: string | null;
};

/**
 * Fund team and Harmonious: tell investors the fund is preparing for an upcoming distribution and ask them to
 * confirm their information and provide anything missing. An asked investor's payment waits
 * until they confirm or Harmonious releases the hold with a reason.
 */
export function InvestorInfoConfirmations({ fundId, onChanged }: { fundId: string; onChanged?: () => void }) {
  const queryClient = useQueryClient();
  const load = useServerFn(infoConfirmationStatusFn);
  const ask = useServerFn(requestInfoConfirmationsFn);
  const [confirmAll, setConfirmAll] = useState(false);
  const [showList, setShowList] = useState(false);
  const [copyTo, setCopyTo] = useState<string[]>([]);
  const [releasing, setReleasing] = useState<Row | null>(null);
  const [reason, setReason] = useState("");
  const release = useServerFn(releaseConfirmationHoldFn);
  const { data, isPending, isError } = useQuery({ queryKey: ["info-confirmations", fundId], queryFn: () => load({ data: { offeringId: fundId } }), retry: false });
  const askM = useMutation({
    mutationFn: (onboardingIds: string[] | null) => ask({ data: { offeringId: fundId, onboardingIds, ...(onboardingIds === null && copyTo.length ? { copyTo } : {}) } }),
    onSuccess: (r: any) => {
      if (r.asked === 0) toast.message("No one needed an email right now.");
      else if (r.notSent === 0) toast.success(r.sent === 1 ? "Email sent to 1 investor." : `Emails sent to ${r.sent} investors.`);
      else toast.warning(`${r.sent} of ${r.asked} emails were sent. Open the investor list to see who could not be reached.`);
      if (r.copyRequested > 0) (r.copied === r.copyRequested ? toast.success : toast.warning)(`Summary sent to ${r.copied} of ${r.copyRequested} fund team members.`);
      if (r.remaining > 0) toast.message(`${r.remaining} more investors are waiting. Choose Ask all investors again to continue.`);
      setShowList(true);
      queryClient.invalidateQueries({ queryKey: ["info-confirmations", fundId] });
      queryClient.invalidateQueries({ queryKey: ["my-info-confirmations"] });
      onChanged?.();
    },
    onError: (e: any) => toast.error(e?.message ?? "That didn't send."),
  });
  const releaseM = useMutation({
    mutationFn: (v: { onboardingId: string; reason: string }) => release({ data: { offeringId: fundId, ...v } }),
    onSuccess: () => {
      toast.success("Payment hold released. The reason is recorded.");
      setReleasing(null);
      setReason("");
      queryClient.invalidateQueries({ queryKey: ["info-confirmations", fundId] });
      queryClient.invalidateQueries({ queryKey: ["distribution-info-status"] });
      onChanged?.();
    },
    onError: (e: any) => toast.error(e?.message ?? "That didn't save."),
  });
  if (isPending || isError || !data) return null;
  const rows = data.rows as Row[];
  return (
    <Card>
      <CardHeader className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:flex sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="text-base">Confirm investor information</CardTitle>
          <CardDescription className="text-sm">
            Before a distribution, email investors that the fund is preparing for one and ask them to confirm their details and provide anything missing. Once an investor is asked, their distribution payment waits until they confirm.
          </CardDescription>
        </div>
        <Button className="shrink-0" disabled={askM.isPending || data.askAllCount === 0} onClick={() => setConfirmAll(true)}>
          {askM.isPending ? "Sending…" : "Ask all investors"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-base font-medium">{data.summary}</p>
          {rows.length ? <Button size="sm" variant="outline" aria-expanded={showList} onClick={() => setShowList((v) => !v)}>{showList ? "Hide investors" : "Show investors"}</Button> : null}
        </div>
        {showList ? (
          <ul aria-label="Investor information confirmations" className="space-y-2">
            {rows.map((r) => (
              <li key={r.onboardingId} className="grid grid-cols-[minmax(0,1fr)] gap-2 rounded-md bg-muted/40 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-sm font-medium">{r.name}</p>
                  {r.contact ? <p className="truncate text-xs text-muted-foreground">Contact: {r.contact}</p> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={r.state === "confirmed" ? "secondary" : "outline"}>{r.stateLabel}</Badge>
                    {r.state === "confirmed" && r.confirmedAt ? <span className="text-xs text-muted-foreground">Confirmed {day(r.confirmedAt)}</span> : null}
                    {r.state === "asked" && r.emailOutcome === "sent" ? <span className="text-xs text-muted-foreground">Emailed {day(r.askedAt)}</span> : null}
                    {r.state === "asked" && r.emailOutcome !== "sent" ? <Badge variant="destructive">{r.emailLabel}</Badge> : null}
                    {r.held ? <Badge variant="destructive">Payment held</Badge> : null}
                    {r.holdReleased ? <Badge variant="outline">Hold released by Harmonious</Badge> : null}
                  </div>
                  {r.holdReleased && r.holdReleaseReason ? <p className="text-sm text-muted-foreground">Reason: {r.holdReleaseReason}</p> : null}
                  <p className="text-sm text-muted-foreground">{r.items.length ? `Still needs: ${r.items.join(", ")}` : r.held ? "Nothing missing. Waiting for the investor to confirm their details." : "Nothing missing"}</p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={askM.isPending || Boolean(r.problem)} title={r.problem ?? undefined} onClick={() => askM.mutate([r.onboardingId])}>
                    {r.state === "not_asked" ? "Send email" : r.state === "confirmed" ? "Ask again" : "Send again"}
                  </Button>
                  {r.held && data.canReleaseHold ? <Button size="sm" variant="outline" onClick={() => { setReason(""); setReleasing(r); }}>Release hold</Button> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
      <AlertDialog open={confirmAll} onOpenChange={setConfirmAll}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Email {data.askAllCount} {data.askAllCount === 1 ? "investor" : "investors"}?</AlertDialogTitle>
            <AlertDialogDescription>
              Each investor is told the fund is preparing for an upcoming distribution and asked to confirm their information, with a list of anything still missing. Their distribution payment then waits until they confirm, or Harmonious releases the hold with a reason. Investors who confirmed in the last 30 days or were emailed today are skipped. Sent emails cannot be recalled.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {(data as any).copyChoices?.length ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Send a summary to</legend>
              <p className="text-sm text-muted-foreground">One email listing who was asked and what each investor still needs. It never includes an investor's personal link.</p>
              {((data as any).copyChoices as Array<{ email: string; name: string }>).map((c) => (
                <label key={c.email} className="flex items-center gap-3 text-base">
                  <Checkbox checked={copyTo.includes(c.email)} onCheckedChange={(on) => setCopyTo((prev) => (on ? [...new Set([...prev, c.email])] : prev.filter((e) => e !== c.email)))} />
                  <span className="min-w-0 truncate">{c.name}</span>
                </label>
              ))}
            </fieldset>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => askM.mutate(null)}>Send emails</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={Boolean(releasing)} onOpenChange={(open) => { if (!open) setReleasing(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Release the payment hold for {releasing?.name}?</DialogTitle>
            <DialogDescription>
              Their payment will no longer wait for their confirmation. Every other payment safeguard still applies. The reason is kept and cannot be changed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="release-hold-reason">Reason</Label>
            <Textarea id="release-hold-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReleasing(null)}>Cancel</Button>
            <Button disabled={releaseM.isPending || Boolean(overrideReasonProblem(reason))} onClick={() => releasing && releaseM.mutate({ onboardingId: releasing.onboardingId, reason })}>Release hold</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
