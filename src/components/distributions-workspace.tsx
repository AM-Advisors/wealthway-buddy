import { DistributionInfoRequests } from "@/components/distribution-info-requests";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { DISTRIBUTION_TYPE_LABELS, OPERATIONS_STAGE_LABELS, type DistributionType } from "@/lib/distributions-model";
import {
  approveDistributionReconciliationFn,
  approveDistributionReversalFn,
  cancelDistributionFn,
  reconcileDistributionPaymentFn,
  reverseDistributionPaymentFn,
  reviewDistributionWithholdingFn,
  distributionExecutionCheckFn,
  distributionsWorkspaceFn,
  executeDistributionPaymentFn,
  finalApproveDistributionFn,
  postDistributionPaymentFn,
  proposeDistributionFn,
  requestDistributionFn,
  sendDistributionManagerReviewFn,
  publishDistributionNoticeFn,
  resolveDistributionExceptionFn,
  reviewDistributionFn,
  requestDistributionBankDetailsFn,
  decideLineWithholdingFn,
  distributionAuditTrailFn,
} from "@/lib/distributions.functions";

const money = (cents: number | null | undefined) =>
  typeof cents === "number"
    ? (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })
    : "-";

/** Everything Harmonious needs to move a distribution safely from proposal to posted. */
/** All distributions, or (batchId) just one, shown inside that fund's distribution. */
export function DistributionsWorkspace({ batchId, offeringId }: { batchId?: string; offeringId?: string } = {}) {
  const queryClient = useQueryClient();
  const load = useServerFn(distributionsWorkspaceFn);
  const review = useServerFn(reviewDistributionFn);
  const finalApprove = useServerFn(finalApproveDistributionFn);
  const cancel = useServerFn(cancelDistributionFn);
  const check = useServerFn(distributionExecutionCheckFn);
  const execute = useServerFn(executeDistributionPaymentFn);
  const post = useServerFn(postDistributionPaymentFn);
  const notice = useServerFn(publishDistributionNoticeFn);
  const resolve = useServerFn(resolveDistributionExceptionFn);
  const reviewWithholding = useServerFn(reviewDistributionWithholdingFn);
  const reconcile = useServerFn(reconcileDistributionPaymentFn);
  const approveRec = useServerFn(approveDistributionReconciliationFn);
  const requestReversal = useServerFn(reverseDistributionPaymentFn);
  const approveReversal = useServerFn(approveDistributionReversalFn);
  const propose = useServerFn(proposeDistributionFn);
  const request = useServerFn(requestDistributionFn);
  const sendManagerReview = useServerFn(sendDistributionManagerReviewFn);
  const askBank = useServerFn(requestDistributionBankDetailsFn);
  const decideWithholding = useServerFn(decideLineWithholdingFn);
  const loadHistory = useServerFn(distributionAuditTrailFn);
  const [history, setHistory] = useState<{ title: string; events: any[] } | null>(null);
  const [withholdingBusy, setWithholdingBusy] = useState(false);

  const [bucket, setBucket] = useState("all");
  const [fundId, setFundId] = useState("");
  const [distributionType, setDistributionType] = useState<DistributionType | "">("");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [search, setSearch] = useState("");
  const [resolutions, setResolutions] = useState<Record<string, string>>({});

  const { data: rawData, isLoading, error, refetch } = useQuery({
    queryKey: ["distributions-workspace", offeringId ?? "all"],
    queryFn: () => load({ data: offeringId ? { offeringId } : {} }),
    retry: 1,
  });
  const data = useMemo(() => {
    if (!rawData || !batchId) return rawData;
    const r = rawData as any;
    return {
      ...r,
      batches: ((r.batches ?? []) as any[]).filter((b) => String(b.id) === batchId),
      lines: ((r.lines ?? []) as any[]).filter((l) => String(l.batchId) === batchId),
      exceptions: ((r.exceptions ?? []) as any[]).filter((e) => String(e.batchId ?? "") === batchId),
    } as typeof rawData;
  }, [rawData, batchId]);

  const refresh = () => { void queryClient.invalidateQueries({ queryKey: ["distributions-workspace"] }); void queryClient.invalidateQueries({ queryKey: ["distribution-sheet"] }); };

  const act = (fn: (input: any) => Promise<any>, success: string | ((result: any) => string)) =>
    useMutationLike(fn, success, refresh);

  const reviewM = act(review, (result: any) => {
    const emailed = Number(result?.notification?.recipients ?? 0);
    return emailed > 0
      ? `Review recorded. ${emailed} fund manager${emailed === 1 ? " was" : "s were"} emailed to approve.`
      : "Review recorded, but no fund manager could be emailed. Check the fund's managers have confirmed accounts.";
  });
  const sendManagerM = act(sendManagerReview, (result: any) => {
    const notice = result?.notification;
    if (Number(notice?.recipients ?? 0) > 0) return `${notice.recipients} fund manager${notice.recipients === 1 ? " was" : "s were"} emailed to review and approve. No payment was sent.`;
    if (Number(notice?.failed ?? 0) > 0) return "Some manager emails could not be sent. Try again; approvals are unchanged.";
    if (Number(notice?.suppressed ?? 0) > 0) return "No new email was sent. This review's notices may already have been sent or delivery may be blocked. Approvals are unchanged.";
    return "No fund manager could be emailed. Check the fund's managers have confirmed accounts.";
  });
  const proposeM = act(propose, "Proposal prepared for review; no transfer was initiated.");
  const requestM = act(request, "Sent for Harmonious review. Fund managers are emailed as soon as the review is recorded.");
  const approveM = act(finalApprove, "Approved. Payments can now be released.");
  const cancelM = act(cancel, "Distribution cancelled.");
  const executeM = act(execute, "Bank transfer recorded. It completes only after reconciliation and posting.");
  const withholdingM = act(reviewWithholding, "Withholding reviewed.");
  const reconcileM = act(reconcile, "Match prepared. A second person must approve it.");
  const approveRecM = act(approveRec, "Reconciliation approved; journal prepared.");
  const reversalM = act(requestReversal, "Reversal requested. A second person must approve it.");
  const approveReversalM = act(approveReversal, "Reversal approved and recorded.");
  const postM = act(post, "Posted to the ledger and the investor's capital account.");
  const noticeM = act(notice, "Distribution notice published.");
  const resolveM = act(resolve, "Exception closed.");
  const askBankM = act(askBank, "Bank details request emailed to the investor.");

  // The fund's own manager sees the same steps; matching to the bank and posting stay with Harmonious accounting.
  const isManager = (data as any)?.viewerRole === "manager";

  /** One reviewer decision per investor, using the amount the tax rules suggested, with one written reason. */
  async function acceptSuggestedWithholding(batchId: string, pending: any[]) {
    const reason = window.prompt(`Record the suggested withholding for ${pending.length} investor${pending.length === 1 ? "" : "s"}. Enter your reason (at least 10 characters):`);
    if (!reason) return;
    setWithholdingBusy(true);
    let done = 0;
    try {
      for (const l of pending) { await decideWithholding({ data: { lineId: l.id, amountCents: Number(l.withholdingSuggestedCents ?? 0), reason } }); done += 1; }
      toast.success(`Withholding recorded for ${done} investor${done === 1 ? "" : "s"}. Review withholding to sign off the distribution.`);
    } catch (e: any) {
      toast.error(`${done} of ${pending.length} recorded. ${e?.message ?? "The rest did not save."}`);
    } finally { setWithholdingBusy(false); refresh(); void batchId; }
  }

  const lines = useMemo(() => {
    const all = (data?.lines ?? []) as any[];
    const term = search.trim().toLowerCase();
    return all.filter((l) => {
      if (bucket !== "all" && l.stage !== bucket) return false;
      if (!term) return true;
      return String(l.displayName ?? "").toLowerCase().includes(term);
    });
  }, [data, bucket, search]);

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading distributions…</p>;
  if (error) {
    const message = String((error as any)?.message ?? "");
    // Browsers report a dropped connection as "Load failed" or "Failed to fetch".
    const dropped = /load failed|failed to fetch|networkerror/i.test(message);
    return (
      <div className="space-y-2">
        <p className="text-sm text-destructive">
          {dropped ? "This section did not finish loading. Nothing was changed." : message || "This workspace isn't available to you."}
        </p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!batchId && <Card>
        <CardHeader>
          <CardTitle>Prepare a distribution proposal</CardTitle>
          <CardDescription>Proposal only. The server checks fund access and allocation rules; this never sends money.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div><Label htmlFor="distribution-fund">Fund ID</Label><Input id="distribution-fund" value={fundId} onChange={(e) => setFundId(e.target.value)} placeholder="Fund UUID" /></div>
          <div><Label>Distribution type</Label><Select value={distributionType} onValueChange={(value) => setDistributionType(value as DistributionType)}><SelectTrigger className="w-52"><SelectValue placeholder="Choose type" /></SelectTrigger><SelectContent>{Object.entries(DISTRIBUTION_TYPE_LABELS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="distribution-title">Title</Label><Input id="distribution-title" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div><Label htmlFor="distribution-amount">Declared amount (USD)</Label><Input id="distribution-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <Button disabled={!/^[0-9a-f-]{36}$/i.test(fundId) || !distributionType || !title.trim() || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || proposeM.pending} onClick={() => proposeM.run({ offeringId: fundId, title: title.trim(), distributionType, declaredAmountCents: Math.round(Number(amount) * 100) })}>Prepare proposal</Button>
        </CardContent>
      </Card>}
      <Card>
        <CardHeader>
          <CardTitle>Distributions and payments</CardTitle>
          <CardDescription>
            {isManager
              ? "No money is sent from here. Once the distribution has final approval, make each transfer at the fund's bank, then record it here. Harmonious accounting matches recorded payments to the bank and posts them."
              : "Harmonious never sends money from here. Once a distribution is approved for payment, a finance colleague makes the transfer at the bank and records it. It only counts as completed after the bank payment is matched, a second person approves the match and the accounting is posted."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="w-64">
            <Label>Show</Label>
            <Select value={bucket} onValueChange={setBucket}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Everything</SelectItem>
                {Object.entries(OPERATIONS_STAGE_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="w-64">
            <Label>Search</Label>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Investor" />
          </div>
        </CardContent>
      </Card>

      {((data?.batches ?? []) as any[]).map((b) => (
        <Card key={b.id}>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">
                {b.title} · {money(b.totalGrossCents)} gross
              </CardTitle>
              <Badge variant={b.balances ? "default" : "destructive"}>
                {b.balances ? "Balances" : "Does not balance"}
              </Badge>
              <Badge variant="secondary">{b.status.replace(/_/g, " ")}</Badge>
              <Badge variant="outline">
                {DISTRIBUTION_TYPE_LABELS[b.distributionType as keyof typeof DISTRIBUTION_TYPE_LABELS] ??
                  b.distributionType}
              </Badge>
              <Badge variant="outline">{b.recipientCount} investors</Badge>
            </div>
            <CardDescription>
              Declared {money(b.declaredAmountCents)} · {b.withholdingClientResponsible ? "withholding handled by client" : `withholding ${money(b.totalWithholdingCents)}`} ·
              net {money(b.totalNetCents)}
              {b.reserveCents ? ` · reserve ${money(b.reserveCents)}` : ""}
              {b.managerApproved ? " · manager approved" : " · awaiting manager"}
              {b.finalApproved ? " · final approved" : ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {b.managerApproved ? <DistributionInfoRequests batchId={b.id} /> : null}
            <ApprovalSteps
              steps={[
                { label: "Prepared", done: true },
                { label: "Manager approved", done: b.managerApproved },
                ...(b.withholdingClientResponsible ? [] : [{ label: "Withholding reviewed", done: b.withholdingReviewed }]),
                { label: "Final approval", done: b.finalApproved },
                {
                  label: "Investors ready",
                  done: lines.filter((l) => l.batchId === b.id).length > 0 &&
                    lines.filter((l) => l.batchId === b.id).every((l) => l.identityVerified && l.destinationStatus === "approved"),
                },
              ]}
            />
            {["harmonious_review", "manager_approval"].includes(b.status) && !b.managerApproved && !b.finalApproved ? <div className="rounded-lg border bg-muted/20 p-4 space-y-3">
              <p className="font-medium">Ready for fund manager review</p>
              <p className="text-sm text-muted-foreground">Harmonious review is recorded. Email the fund managers a link to these amounts and their approval screen. This does not approve the distribution, email investors or send a payment. Previously sent notices for this review are not duplicated.</p>
              <Button size="sm" disabled={sendManagerM.pending} onClick={() => sendManagerM.run({ batchId: b.id })}>Send to fund managers for review</Button>
            </div> : null}
            <div className="flex flex-wrap gap-2">
            {b.status === "draft" ? <Button size="sm" variant="outline" onClick={() => requestM.run({ batchId: b.id })}>{isManager ? "Send for review" : "Send for Harmonious review"}</Button> : null}
            {b.status === "proposed" ? <Button size="sm" variant="outline" onClick={() => reviewM.run({ batchId: b.id })}>
              Record review and email fund managers
            </Button> : null}
            {!b.withholdingClientResponsible && <Button
              size="sm"
              variant="outline"
              disabled={b.withholdingReviewed}
              onClick={() => withholdingM.run({ batchId: b.id })}
            >
              {b.withholdingReviewed ? "Withholding reviewed" : "Review withholding"}
            </Button>}
            {(() => {
              const pending = b.withholdingClientResponsible ? [] : ((data?.lines ?? []) as any[]).filter((l) => l.batchId === b.id && l.withholdingStatus === "review_required");
              return pending.length > 0 && !b.finalApproved ? (
                <Button size="sm" variant="outline" disabled={withholdingBusy} onClick={() => void acceptSuggestedWithholding(b.id, pending)}>
                  {withholdingBusy ? "Recording…" : `Record suggested withholding (${pending.length})`}
                </Button>
              ) : null;
            })()}
            <Button size="sm" onClick={() => approveM.run({ batchId: b.id })}>
              Final approval
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => {
                const reason = window.prompt("Cancel this distribution? Nothing is deleted. Enter the reason:");
                if (reason && reason.trim().length >= 4) cancelM.run({ batchId: b.id, reason: reason.trim() });
              }}
            >
              Cancel distribution
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                try {
                  const trail: any = await loadHistory({ data: { batchId: b.id } });
                  setHistory({ title: b.title, events: (trail?.events ?? []) as any[] });
                } catch (e: any) { toast.error(e?.message ?? "The history could not be loaded."); }
              }}
            >
              View history
            </Button>
            </div>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Investor payments</CardTitle>
          <CardDescription>
            Each payment carries its own approval, destination check and accounting posting.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing to show here.</p>
          ) : null}
          {lines.map((l) => (
            <div key={l.id} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{l.displayName ?? "Investor"}</span>
                <Badge variant={l.stage === "exception" ? "destructive" : "outline"}>
                  {l.stageLabel ?? l.stage}
                </Badge>
                {l.matchOutcome ? <Badge variant="secondary">Match: {String(l.matchOutcome).toLowerCase()}</Badge> : null}
                <span className="text-sm text-muted-foreground">
                  {money(l.grossCents)} gross · {money(l.withholdingCents)} withheld ·{" "}
                  {money(l.netCents)} net
                  {l.destinationEnding ? ` · to account ending ${l.destinationEnding}` : " · no destination on file"}
                </span>
              </div>
              <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
                <CheckItem
                  label="Identity check"
                  ok={l.identityVerified}
                  detail={l.identityVerified ? "Verified" : "Not verified yet"}
                />
                <CheckItem
                  label="Bank details"
                  ok={l.destinationStatus === "approved" && !l.coolingOffActive}
                  detail={
                    !l.destinationStatus
                      ? "None on file"
                      : l.destinationStatus === "approved"
                        ? l.coolingOffActive
                          ? `Account ending ${l.destinationEnding ?? "?"} · waiting period`
                          : `Account ending ${l.destinationEnding ?? "?"} · confirmed`
                        : `Account ending ${l.destinationEnding ?? "?"} · ${String(l.destinationStatus).replace(/_/g, " ")}`
                  }
                />
                <CheckItem
                  label="Payment"
                  ok={l.stage === "posted" || l.stage === "completed"}
                  detail={l.stageLabel ?? String(l.stage).replace(/_/g, " ")}
                />
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {l.destinationStatus !== "approved" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!l.hasInvestorAccount || askBankM.pending}
                    title={l.hasInvestorAccount ? undefined : "The investor needs an account first."}
                    onClick={() => askBankM.run({ lineId: l.id })}
                  >
                    Ask investor for bank details
                  </Button>
                ) : null}
                {l.withholdingStatus === "review_required" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={withholdingBusy}
                    onClick={async () => {
                      const typed = window.prompt(`Tax withholding for ${l.displayName ?? "this investor"} in dollars (suggested ${money(l.withholdingSuggestedCents)}):`, (Number(l.withholdingSuggestedCents ?? 0) / 100).toFixed(2));
                      if (typed === null) return;
                      const dollars = Number(typed.replace(/[$,\s]/g, ""));
                      if (!Number.isFinite(dollars) || dollars < 0) return void toast.error("Enter an amount of zero or more.");
                      const reason = window.prompt("Reason for this withholding amount (at least 10 characters):");
                      if (!reason) return;
                      try {
                        await decideWithholding({ data: { lineId: l.id, amountCents: Math.round(dollars * 100), reason } });
                        toast.success("Withholding recorded for this investor.");
                        refresh();
                      } catch (e: any) { toast.error(e?.message ?? "That didn't save."); }
                    }}
                  >
                    Set withholding
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    try {
                      const res: any = await check({ data: { lineId: l.id } });
                      toast.message(
                        res.blockers.length === 0
                          ? "Ready: the transfer can be made at the bank and then recorded here."
                          : `Blocked: ${res.blockers.join(" ")}`,
                      );
                    } catch (e: any) {
                      toast.error(e?.message ?? "That check didn't run.");
                    }
                  }}
                >
                  Check readiness
                </Button>
                {l.stage === "approved_for_payment" ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      const ref = window.prompt(
                        "You made this transfer at the bank yourself. Enter the bank's reference for it:",
                      );
                      if (!ref) return;
                      const sentOn = window.prompt(
                        "Date the payment was actually sent (YYYY-MM-DD). It cannot be in the future or in a closed period:",
                        new Date().toISOString().slice(0, 10),
                      );
                      if (sentOn) executeM.run({ lineId: l.id, externalReference: ref, sentOn });
                    }}
                  >
                    {isManager ? "Record payment as sent" : "Record bank transfer made outside Harmonious"}
                  </Button>
                ) : null}
                {!isManager && l.paymentId && !l.reconciliationPrepared ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const id = window.prompt("Bank transaction to match (its ID from the bank feed):");
                      if (id) reconcileM.run({ paymentId: l.paymentId, bankTransactionId: id.trim() });
                    }}
                  >
                    Match to bank transaction
                  </Button>
                ) : null}
                {!isManager && l.reconciliationPrepared && !l.reconciliationApproved ? (
                  <Button size="sm" variant="outline" onClick={() => approveRecM.run({ paymentId: l.paymentId })}>
                    Approve reconciliation
                  </Button>
                ) : null}
                {!isManager && l.paymentId && !l.reversalRequested ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const reason = window.prompt("Why is this payment being reversed?");
                      if (reason) reversalM.run({ paymentId: l.paymentId, reason });
                    }}
                  >
                    Request reversal
                  </Button>
                ) : null}
                {!isManager && l.reversalRequested ? (
                  <Button size="sm" variant="ghost" onClick={() => approveReversalM.run({ paymentId: l.paymentId })}>
                    Approve reversal
                  </Button>
                ) : null}
                {!isManager ? <Button size="sm" variant="outline" onClick={() => noticeM.run({ lineId: l.id })}>
                  Publish notice
                </Button> : null}
                {!isManager && l.reconciliationApproved && l.stage === "accounting_required" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={postM.pending}
                    onClick={() => postM.run({ paymentId: l.paymentId })}
                  >
                    Post to the ledger
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Open exceptions</CardTitle>
          <CardDescription>Nothing here resolves itself; each needs a written explanation.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {((data?.exceptions ?? []) as any[]).length === 0 ? (
            <p className="text-sm text-muted-foreground">No open exceptions.</p>
          ) : null}
          {groupExceptions((data?.exceptions ?? []) as any[]).map((g) => (
            <div key={g.key} className="space-y-2 rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={g.severity === "blocking" ? "destructive" : "secondary"}>
                  {String(g.kind).replace(/_/g, " ")}
                </Badge>
                {g.items.length > 1 && <Badge variant="outline">{g.items.length} investors</Badge>}
                <span className="text-sm text-muted-foreground">{g.detail}</span>
              </div>
              <Textarea
                rows={2}
                value={resolutions[g.key] ?? ""}
                placeholder="How was this resolved?"
                onChange={(ev) => setResolutions((r) => ({ ...r, [g.key]: ev.target.value }))}
              />
              <Button
                size="sm"
                onClick={async () => {
                  for (const e of g.items) resolveM.run({ exceptionId: e.id, resolution: resolutions[g.key] ?? "" });
                }}
              >
                {g.items.length > 1 ? `Close all ${g.items.length}` : "Close exception"}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        {isManager
          ? "Harmonious accounting matches each recorded payment to the bank and posts it. Only then does an investor's capital account change."
          : "Posting to the ledger is a separate act by a second person. Only then does an investor's capital account change."}
      </p>

      <Dialog open={history !== null} onOpenChange={(o) => { if (!o) setHistory(null); }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>History: {history?.title}</DialogTitle>
            <DialogDescription>Every recorded step on this distribution, oldest first. Nothing here can be edited.</DialogDescription>
          </DialogHeader>
          <ol className="space-y-2 text-sm">
            {(history?.events ?? []).length === 0 ? <li className="text-muted-foreground">No steps are recorded yet.</li> : null}
            {(history?.events ?? []).map((ev: any) => (
              <li key={ev.id} className="rounded-md border p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{historyLabel(String(ev.event))}</span>
                  <Badge variant="outline">{historyActor(String(ev.actor_role ?? ""))}</Badge>
                  <span className="text-muted-foreground">{new Date(ev.created_at).toLocaleString()}</span>
                </div>
                {ev.reason ? <p className="text-muted-foreground">Reason: {ev.reason}</p> : null}
              </li>
            ))}
          </ol>
        </DialogContent>
      </Dialog>

    </div>
  );
}

/** Plain words for a recorded step. */
const HISTORY_WORDS: Record<string, string> = {
  payment_instruction_requested: "Bank details entered", payment_instruction_approved: "Bank details confirmed", payment_instruction_verified: "Bank details checked",
  distribution_external_transfer_recorded: "Payment recorded as sent", information_confirmation_hold_released: "Payment hold released",
};
function historyLabel(event: string) {
  if (HISTORY_WORDS[event]) return HISTORY_WORDS[event]!;
  const words = event.replace(/^distribution_/, "").replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
function historyActor(role: string) {
  return role === "manager" || role === "fund_manager" ? "Fund manager" : role === "investor" ? "Investor" : role === "harmonious" ? "Harmonious" : "System";
}

function ApprovalSteps({ steps }: { steps: { label: string; done: boolean }[] }) {
  const next = steps.findIndex((st) => !st.done);
  return (
    <ol className="flex flex-wrap gap-2" aria-label="Approval steps">
      {steps.map((st, i) => (
        <li key={st.label}>
          <Badge variant={st.done ? "default" : i === next ? "secondary" : "outline"}>
            {i + 1}. {st.label}{st.done ? " ✓" : i === next ? " · next" : ""}
          </Badge>
        </li>
      ))}
    </ol>
  );
}

function CheckItem({ label, ok, detail }: { label: string; ok: boolean; detail: string }) {
  return (
    <div className="rounded-md border p-2">
      <div className="flex items-center gap-2">
        <span className="font-medium">{label}</span>
        <Badge variant={ok ? "default" : "outline"}>{ok ? "Done" : "Needed"}</Badge>
      </div>
      <p className="text-muted-foreground">{detail}</p>
    </div>
  );
}

/** Small helper so each action shares the same toast and refresh behavior. */
function useMutationLike(fn: (input: any) => Promise<any>, success: string | ((result: any) => string), refresh: () => void) {
  const mutation = useMutation({
    mutationFn: (input: any) => fn({ data: input } as any),
    onSuccess: (result: any) => {
      toast.success(typeof success === "function" ? success(result) : success);
      refresh();
    },
    onError: (e: any) => toast.error(e?.message ?? "That didn't go through."),
  });
  return { run: (input: any) => mutation.mutate(input), pending: mutation.isPending };
}

/** Same-kind, same-wording exceptions on one distribution show once with a count. */
function groupExceptions(list: any[]) {
  const m = new Map<string, { key: string; kind: string; severity: string; detail: string; items: any[] }>();
  for (const e of list) {
    const key = `${e.batchId ?? ""}|${e.kind}|${e.detail}`;
    const g = m.get(key) ?? { key, kind: e.kind, severity: e.severity, detail: e.detail, items: [] as any[] };
    g.items.push(e); m.set(key, g);
  }
  return [...m.values()];
}
