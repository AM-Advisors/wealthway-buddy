import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { applyBankActivityFn } from "@/lib/investor-onboarding.functions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { mayCoverEarlierReceipt, type AdditionalDepositReview } from "@/lib/manual-receipt-match";
import { WIRE_REVIEW_REASON, WIRE_STATUS_LABEL, type WireFundingStatus as Status, type WireReviewReason } from "@/lib/bank-activity-funding";
import { invalidateFund } from "@/lib/fund-query-keys";

const money = (cents: number | null | undefined) => `$${(Number(cents ?? 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The two choices for a wire on an investment that already holds earlier imported money. Shared by every screen that counts wires. */
export function WireReviewDialog({ review, pending, onCover, onAdd, onCancel }: {
  review: AdditionalDepositReview | null; pending: boolean; onCover: () => void; onAdd: () => void; onCancel: () => void;
}) {
  const canCover = review ? mayCoverEarlierReceipt(review) : false;
  return (
    <Dialog open={Boolean(review)} onOpenChange={(open) => { if (!open && !pending) onCancel(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Is this wire new money?</DialogTitle>
          <DialogDescription>
            This investment already shows {money(review?.historicalCents)} recorded before wires were matched here. Total received now is {money(review?.currentCents)}. Choose how this {money(review?.depositCents)} wire counts. The earlier records stay unchanged.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="rounded-md border p-3">
            <p className="font-medium">Already included</p>
            <p className="text-muted-foreground">This wire is part of the money already recorded. It is linked to the investor and total received stays {money(review?.currentCents)}.</p>
            {!canCover && review ? <p className="mt-1 text-muted-foreground">Not available: only {money(review.uncoveredCents)} of the earlier money is still unaccounted for.</p> : null}
            <Button className="mt-2" variant="outline" disabled={pending || !canCover} onClick={onCover}>{pending ? "Saving…" : "Link to earlier money"}</Button>
          </div>
          <div className="rounded-md border p-3">
            <p className="font-medium">New money</p>
            <p className="text-muted-foreground">This wire is in addition to the money already recorded. Total received becomes {money(review?.totalCents)}.</p>
            <Button className="mt-2" disabled={pending || !review} onClick={onAdd}>{pending ? "Saving…" : "Count as new money"}</Button>
          </div>
        </div>
        <DialogFooter><Button variant="ghost" disabled={pending} onClick={onCancel}>Cancel</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Props = {
  fundId: string;
  status: Status;
  reason: WireReviewReason | null;
  bankTransactionId?: string | null;
  onboardingId?: string | null;
  investorName?: string | undefined;
  amountCents?: number | undefined;
  /** Harmonious, or a manager listed on this fund. */
  canCount?: boolean;
  staff?: boolean;
};

/** One status beside an investor on a deposit, with the review in place when it does not count yet. */
export function WireFundingStatus({ fundId, status, reason, bankTransactionId, onboardingId, investorName, amountCents, canCount = false, staff = false }: Props) {
  const qc = useQueryClient();
  const matchFn = useServerFn(applyBankActivityFn);
  const [review, setReview] = useState<AdditionalDepositReview | null>(null);
  const match = useMutation({
    mutationFn: (input: { additionalDepositConfirmation?: AdditionalDepositReview; coverEarlierReceipt?: AdditionalDepositReview }) =>
      matchFn({ data: { bankTransactionId: String(bankTransactionId), onboardingId: String(onboardingId), ...input } }),
    onSuccess: (r: any) => {
      if (r?.needsHistoricalConfirmation) { setReview(r.historicalReview); return; }
      setReview(null);
      toast.success(r?.addedCents === 0 ? "Wire linked. Total received is unchanged." : r?.fundingStatus === "funded" ? "Wire counted. This investor is now funded." : "Wire counted toward this investor.");
      void invalidateFund(qc, fundId);
      void qc.invalidateQueries({ predicate: (x) => ["fund-books", "bank-statement-detail", "bank-statements", "onboarding-review", "onboarding-queue", "fund-investor", "fund-investor-records", "investor-record", "investment-readiness", "onboarding", "tagged-deposits"].includes(String(x.queryKey[0])) });
    },
    onError: (e: Error) => toast.error(e.message.replace(/^Forbidden:\s*/, "")),
  });
  const reviewable = status === "needs_review" && canCount && bankTransactionId && onboardingId && (reason !== "earlier_receipt" || staff);
  return (
    <div className="mt-1 space-y-1">
      <Badge variant={status === "counted" ? "default" : "outline"}>{WIRE_STATUS_LABEL[status]}</Badge>
      {status === "needs_review" && reason ? <p className="break-words text-xs text-muted-foreground">{WIRE_REVIEW_REASON[reason]}{reason === "earlier_receipt" && !staff ? " Harmonious reviews it." : ""}</p> : null}
      {reviewable ? (
        <Button size="sm" variant="outline" disabled={match.isPending} aria-label={`Review wire${investorName ? ` for ${investorName}` : ""}`}
          onClick={() => { if (reason === "earlier_receipt" || window.confirm(`Count this ${money(Math.abs(Number(amountCents ?? 0)))} wire toward ${investorName ?? "this investor"}'s funding?`)) match.mutate({}); }}>
          {match.isPending ? "Checking…" : "Review wire"}
        </Button>
      ) : null}
      <WireReviewDialog review={review} pending={match.isPending} onCancel={() => setReview(null)}
        onCover={() => { if (review) match.mutate({ coverEarlierReceipt: review }); }}
        onAdd={() => { if (review) match.mutate({ additionalDepositConfirmation: review }); }} />
    </div>
  );
}
