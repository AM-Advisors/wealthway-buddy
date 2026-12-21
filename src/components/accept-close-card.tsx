import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { applyBankActivityFn, closeInvestmentFn, reviewDetailFn, taggedDepositsFn } from "@/lib/investor-onboarding.functions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ApprovalButton } from "@/components/approval-button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import type { AdditionalDepositReview } from "@/lib/manual-receipt-match";
import { fundingGap } from "@/lib/funding-gap";

const money = (c?: number | null) => (c == null ? "-" : `$${(c / 100).toLocaleString()}`);

/** Authorized staff and exact-fund managers confirm admission; all server gates stay authoritative. */
export function AcceptCloseCard({ onboardingId }: { onboardingId: string }) {
  const qc = useQueryClient();
  const detailFn = useServerFn(reviewDetailFn);
  const depositsFn = useServerFn(taggedDepositsFn);
  const matchFn = useServerFn(applyBankActivityFn);
  const admitFn = useServerFn(closeInvestmentFn);
  const q = useQuery({ queryKey: ["onboarding-review", onboardingId], queryFn: () => detailFn({ data: { onboardingId } }) });
  const dq = useQuery({ queryKey: ["onboarding-review", onboardingId, "deposits"], queryFn: () => depositsFn({ data: { onboardingId } }).catch(() => ({ deposits: [] })) });
  const refresh = () => qc.invalidateQueries({ predicate: (x) => ["onboarding-review", "onboarding-queue", "fund-investor", "fund-investor-records", "investor-record", "investment-readiness", "onboarding"].includes(String(x.queryKey[0])) });
  const err = (e: unknown) => toast.error(String((e as Error)?.message ?? e).replace(/^Forbidden:\s*/, ""));
  const [historical, setHistorical] = useState<{ bankTransactionId: string; review: AdditionalDepositReview } | null>(null);
  const match = useMutation({
    mutationFn: (input: { bankTransactionId: string; additionalDepositConfirmation?: AdditionalDepositReview }) => matchFn({ data: { ...input, onboardingId } }),
    onSuccess: (r: any) => {
      if (r?.needsHistoricalConfirmation) { setHistorical({ bankTransactionId: r.bankTransactionId, review: r.historicalReview }); return; }
      setHistorical(null);
      if (r?.matched === false) toast.error(r.reason ?? "This wire couldn't be matched.");
      else toast.success(r?.fundingStatus === "funded" ? "Wire matched. Funds reconciled." : "Wire matched. The amount doesn't equal the commitment yet; an exception was raised.");
      refresh();
    },
    onError: err,
  });
  const admit = useMutation({
    mutationFn: () => admitFn({ data: { onboardingId } }),
    onSuccess: () => { toast.success("Investor admitted."); refresh(); },
    onError: err,
  });

  const o: any = (q.data as any)?.onboarding;
  if (q.error) return <p role="alert">Could not load funding details: {q.error instanceof Error ? q.error.message : "Try again."}</p>;
  if (!o) return null;
  const funded = o.funding_status === "funded";
  const closed = o.stage === "closed";
  const gap = fundingGap(o.funded_amount_cents, o.accepted_amount_cents ?? o.commitment_amount_cents ?? o.requested_amount_cents);
  const deposits = ((dq.data as any)?.deposits ?? []) as { bankTransactionId: string; postedOn: string; amountCents: number; description: string; source: string; matched: boolean; matchedHere: boolean; suggested?: boolean }[];

  return (
    <Card id="accept-admit-card" className="md:col-span-2 scroll-mt-16">
      <Dialog open={Boolean(historical)} onOpenChange={(open) => { if (!open && !match.isPending) setHistorical(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add this wire as an additional deposit?</DialogTitle>
            <DialogDescription>This investment has imported historical receipts of {money(historical?.review.historicalCents)}. Current total received is {money(historical?.review.currentCents)}. Add this {money(historical?.review.depositCents)} wire as a separate deposit, bringing total received to {money(historical?.review.totalCents)}? Confirm only if this wire is not included in the historical receipts. The historical records will stay unchanged.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={match.isPending} onClick={() => setHistorical(null)}>Cancel</Button>
            <Button disabled={match.isPending || !historical} onClick={() => { if (historical) match.mutate({ bankTransactionId: historical.bankTransactionId, additionalDepositConfirmation: historical.review }); }}>{match.isPending ? "Adding…" : "Add additional deposit"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CardHeader><CardTitle className="text-base">Funding & admission</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-2">
          <Badge variant={funded ? "default" : gap.kind === "over" ? "destructive" : "outline"}>{funded ? "Funds reconciled" : gap.label}</Badge>
          <Badge variant={closed ? "default" : "outline"}>{closed ? "Admitted" : "Not admitted"}</Badge>
          <span className="text-muted-foreground">Received {money(o.funded_amount_cents)} of {money(o.accepted_amount_cents ?? o.commitment_amount_cents ?? o.requested_amount_cents)}</span>
        </div>

        {!funded && gap.kind === "over" ? (
          <p role="status" className="rounded-md border border-destructive/40 bg-destructive/5 p-3">
            More money is counted here than this investor's commitment. Check that each wire below belongs to this investment. If the investor did commit more, update the commitment amount under Details so the two agree.
          </p>
        ) : null}
        <p className="text-muted-foreground">The received total is one number for this investment: bank wires counted below plus any money recorded by hand above. A wire that matches a hand-recorded amount confirms it and is not counted twice.</p>

        <div className="space-y-2">
          <p className="font-medium">Wires in the fund's books for this investor</p>
          {dq.isLoading ? <p className="text-muted-foreground">Loading wires…</p> : !deposits.length ? (
            <p className="text-muted-foreground">No wire is assigned to this investor yet. In the fund's Accounting tab, assign the deposit to this investor as a Capital contribution and apply the statement.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {deposits.map((d) => (
                <li key={d.bankTransactionId} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p className="font-medium">{money(d.amountCents)} · {d.postedOn}</p>
                    <p className="truncate text-muted-foreground">{d.description}{d.source ? ` · ${d.source}` : ""}</p>
                    {d.suggested ? <p className="text-xs text-muted-foreground">Not assigned to anyone yet. The name on the deposit matches this investor.</p> : null}
                  </div>
                  {d.matchedHere ? <Badge>Counted toward funding</Badge> : d.matched ? <Badge variant="outline">Matched to another investment</Badge> : (
                    <Button size="sm" disabled={match.isPending} onClick={() => { if (window.confirm(`Count this ${money(d.amountCents)} wire toward this investor's funding?`)) match.mutate({ bankTransactionId: d.bankTransactionId }); }}>
                      {match.isPending ? "Matching…" : "Match wire"}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {closed ? <p className="text-muted-foreground">This investment is closed and admitted.</p> : funded && q.data?.canAdmit ? <>
          <p className="text-muted-foreground">Funds and required checks are complete. Confirm admission.</p>
          <ApprovalButton title="Admit this investor?" description="Confirm this investor’s admission to the fund. Required signatures, verification and reconciled funds are checked again before admission." confirmLabel="Admit investor" onApprove={() => admit.mutate()} disabled={admit.isPending || match.isPending}>
            {admit.isPending ? "Admitting…" : "Admit investor"}
          </ApprovalButton>
        </> : <p className="text-muted-foreground">{funded ? "Funds received. Admission is pending the recorded fund signature and all required checks." : "Admission is pending funds, the recorded fund signature, and all required checks."}</p>}
        {o.accepted_at ? <p className="text-muted-foreground">Accepted {new Date(o.accepted_at).toLocaleDateString()}{o.acceptance_capacity ? ` · ${o.acceptance_capacity}` : ""}</p> : null}
      </CardContent>
    </Card>
  );
}
