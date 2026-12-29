import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { inviteUnfinishedBatchFn, inviteUnfinishedPreviewFn } from "@/lib/investor-bulk.functions";
import { inviteBatches } from "@/lib/bulk-invite-model";

type Person = { onboardingId: string; name: string };
type Result = { onboardingId: string; name: string; outcome: "sent" | "skipped" | "failed"; reason?: string };

/**
 * Investors loaded into a fund are never emailed automatically. This shows the fund team who has not
 * been asked yet and sends each of them their own link after one confirmation.
 */
export function InviteUnfinished({ fundId, onSent, openInvestor }: { fundId: string; onSent?: () => void; openInvestor?: (onboardingId: string, name: string) => ReactNode }) {
  const loadPreview = useServerFn(inviteUnfinishedPreviewFn);
  const sendBatch = useServerFn(inviteUnfinishedBatchFn);
  const preview = useQuery({ queryKey: ["invite-unfinished", fundId], queryFn: () => loadPreview({ data: { fundId } }), retry: false });
  const [open, setOpen] = useState(false);
  const [showNoEmail, setShowNoEmail] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);

  if (preview.isLoading) return <p className="text-sm text-muted-foreground">Checking who has been invited…</p>;
  if (preview.isError || !preview.data) return <p className="text-sm text-muted-foreground">The invitation list could not be loaded. <button type="button" className="underline" onClick={() => void preview.refetch()}>Try again</button></p>;
  const { neverEmailed, remind, noEmail } = preview.data as { neverEmailed: Person[]; remind: Person[]; noEmail: Person[] };
  const toSend = [...neverEmailed, ...remind];
  if (!toSend.length && !noEmail.length) return null;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const send = async () => {
    const batches = inviteBatches(toSend.map((p) => p.onboardingId));
    const all: Result[] = [];
    setResults(null);
    setProgress({ done: 0, total: toSend.length });
    try {
      for (const ids of batches) {
        const r = (await sendBatch({ data: { fundId, onboardingIds: ids } })) as Result[];
        all.push(...r);
        setProgress({ done: all.length, total: toSend.length });
      }
    } catch (e) {
      toast.error(all.length ? "Sending stopped part way. The investors already emailed will not be emailed again." : (e as Error).message || "The invitations could not be sent. Try again.");
    } finally {
      setProgress(null);
      setResults(all);
      const sent = all.filter((r) => r.outcome === "sent").length;
      if (sent) toast.success(`${plural(sent, "invitation", "invitations")} sent.`);
      void preview.refetch();
      onSent?.();
    }
  };
  const failed = (results ?? []).filter((r) => r.outcome !== "sent");

  return (
    <div className="space-y-2 rounded-lg border border-accent bg-accent/10 p-3">
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-3 sm:flex sm:justify-between">
        <div className="min-w-0 text-sm">
          {toSend.length ? <p className="font-medium">{neverEmailed.length ? `${plural(neverEmailed.length, "investor has", "investors have")} never been emailed and still ${neverEmailed.length === 1 ? "owes" : "owe"} something.` : `${plural(remind.length, "investor has", "investors have")} not created an account after their invitation.`}</p> : <p className="font-medium">Everyone with an email on file has been invited.</p>}
          {neverEmailed.length && remind.length ? <p className="text-muted-foreground">{plural(remind.length, "more was", "more were")} invited over 7 days ago and {remind.length === 1 ? "has" : "have"} not created an account.</p> : null}
          {noEmail.length ? <p className="text-muted-foreground">{plural(noEmail.length, "investor has", "investors have")} no email on file. <button type="button" className="underline" aria-expanded={showNoEmail} onClick={() => setShowNoEmail((v) => !v)}>{showNoEmail ? "Hide list" : "Show who"}</button></p> : null}
        </div>
        {toSend.length ? <Button className="shrink-0" onClick={() => { setResults(null); setOpen(true); }}>Invite everyone who still owes something ({toSend.length})</Button> : null}
      </div>
      {showNoEmail && noEmail.length ? <div className="space-y-1 text-sm">
        <p className="text-muted-foreground">Add an email to an investor's details and their invitation is sent right away.</p>
        <ul className="grid gap-1 sm:grid-cols-2">{noEmail.map((p) => <li key={p.onboardingId} className="truncate">{openInvestor ? openInvestor(p.onboardingId, p.name) : p.name}</li>)}</ul>
      </div> : null}

      <Dialog open={open} onOpenChange={(o) => { if (!progress) setOpen(o); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{results ? "Invitations sent" : `Email ${plural(toSend.length, "investor", "investors")}?`}</DialogTitle>
            <DialogDescription>{results
              ? `${plural(results.filter((r) => r.outcome === "sent").length, "invitation was", "invitations were")} sent.${failed.length ? ` ${plural(failed.length, "was", "were")} not sent.` : ""}`
              : "Each investor gets their own link, sent to the email on their record. It opens their investment and shows what they still need to finish. Nobody is emailed twice within 7 days."}</DialogDescription>
          </DialogHeader>
          {results ? (failed.length ? <ul className="space-y-1 text-sm">{failed.map((r) => <li key={r.onboardingId}><span className="font-medium">{r.name}</span>: {r.reason ?? "Not sent"}</li>)}</ul> : null) : (
            <ul className="max-h-64 space-y-1 overflow-y-auto rounded-md border p-3 text-sm" aria-label="Investors who will be emailed">
              {toSend.map((p) => <li key={p.onboardingId} className="truncate">{p.name}</li>)}
            </ul>
          )}
          {progress ? <p className="text-sm text-muted-foreground" role="status">Sending {progress.done} of {progress.total}…</p> : null}
          <DialogFooter>
            {results ? <Button onClick={() => setOpen(false)}>Done</Button> : <>
              <Button variant="outline" disabled={Boolean(progress)} onClick={() => setOpen(false)}>Cancel</Button>
              <Button disabled={Boolean(progress)} onClick={() => void send()}>{progress ? "Sending…" : `Send ${plural(toSend.length, "invitation", "invitations")}`}</Button>
            </>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
