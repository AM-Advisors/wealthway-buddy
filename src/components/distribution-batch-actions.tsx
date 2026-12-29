import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  approveDistributionReconciliationFn, approveDistributionReversalFn, cancelDistributionFn,
  decideLineWithholdingFn, distributionAuditTrailFn, distributionExecutionCheckFn,
  distributionsWorkspaceFn, executeDistributionPaymentFn, finalApproveDistributionFn,
  managerApproveDistributionFn, postDistributionPaymentFn, publishDistributionNoticeFn,
  reconcileDistributionPaymentFn, requestDistributionBankDetailsFn, requestDistributionFn,
  resolveDistributionExceptionFn, reverseDistributionPaymentFn, reviewDistributionFn,
  reviewDistributionWithholdingFn, sendDistributionManagerReviewFn,
} from "@/lib/distributions.functions";
import { managerApprovalState } from "@/lib/distributions-model";

const money = (c: number | null | undefined) =>
  typeof c === "number" ? (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }) : "-";

const HISTORY_WORDS: Record<string, string> = {
  payment_instruction_requested: "Bank details entered", payment_instruction_approved: "Bank details confirmed",
  payment_instruction_verified: "Bank details checked", distribution_external_transfer_recorded: "Payment recorded as sent",
  information_confirmation_hold_released: "Payment hold released", distribution_payout_date_chosen: "Investor payment date set",
};
const historyLabel = (e: string) => HISTORY_WORDS[e] ?? ((s) => s.charAt(0).toUpperCase() + s.slice(1))(e.replace(/^distribution_/, "").replace(/_/g, " "));
const historyActor = (r: string) => r === "manager" || r === "fund_manager" ? "Fund manager" : r === "investor" ? "Investor" : r === "harmonious" ? "Harmonious" : "System";

function useAct(fn: (input: any) => Promise<any>, success: string | ((r: any) => string), onDone: () => void) {
  const m = useMutation({
    mutationFn: (input: any) => fn({ data: input } as any),
    onSuccess: (r: any) => { toast.success(typeof success === "function" ? success(r) : success); onDone(); },
    onError: (e: any) => toast.error(e?.message ?? "That didn't go through."),
  });
  return { run: (input: any) => m.mutate(input), pending: m.isPending };
}

/** Unified approval, payment-recording and exception workflow for one distribution inside DistributionDetail. */
export function useDistributionWorkflow({
  batchId, offeringId, mode, enabled, managerApproved, onChanged,
}: { batchId: string; offeringId: string; mode: "client" | "harmonious"; enabled: boolean; managerApproved: boolean; onChanged: () => void }) {
  const qc = useQueryClient();
  const load = useServerFn(distributionsWorkspaceFn);
  const [history, setHistory] = useState<{ title: string; events: any[] } | null>(null);
  const [withholdingBusy, setWithholdingBusy] = useState(false);
  const [resolutions, setResolutions] = useState<Record<string, string>>({});

  const ws = useQuery({
    queryKey: ["distributions-workspace", offeringId],
    queryFn: () => load({ data: { offeringId } }),
    enabled,
    retry: 1,
  });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["distributions-workspace"] });
    void qc.invalidateQueries({ queryKey: ["manager-distributions"] });
    void qc.invalidateQueries({ queryKey: ["distribution-info-status", batchId] });
    onChanged();
  };

  const managerApprove = useAct(useServerFn(managerApproveDistributionFn), (r: any) =>
    r?.informationNeeded
      ? `Approved. ${r.informationRequested} of ${r.informationNeeded} investors missing information were emailed their notice and what is needed.`
      : "Approved. Final approval can now be completed before any payment.", refresh);
  const requestM = useAct(useServerFn(requestDistributionFn), "Sent for review.", refresh);
  const reviewM = useAct(useServerFn(reviewDistributionFn), (r: any) => {
    const n = Number(r?.notification?.recipients ?? 0);
    return n > 0 ? `Review recorded. ${n} fund manager${n === 1 ? " was" : "s were"} emailed to approve.` : "Review recorded, but no fund manager could be emailed.";
  }, refresh);
  const sendManagerM = useAct(useServerFn(sendDistributionManagerReviewFn), (r: any) => {
    const n = r?.notification;
    if (Number(n?.recipients ?? 0) > 0) return `${n.recipients} fund manager${n.recipients === 1 ? " was" : "s were"} emailed to review and approve. No payment was sent.`;
    if (Number(n?.failed ?? 0) > 0) return "Some manager emails could not be sent. Try again; approvals are unchanged.";
    return "No new email was sent. Approvals are unchanged.";
  }, refresh);
  const withholdingM = useAct(useServerFn(reviewDistributionWithholdingFn), "Withholding reviewed.", refresh);
  const approveM = useAct(useServerFn(finalApproveDistributionFn), "Approved. Payments can now be released.", refresh);
  const cancelM = useAct(useServerFn(cancelDistributionFn), "Distribution cancelled.", refresh);
  const executeM = useAct(useServerFn(executeDistributionPaymentFn), "Bank transfer recorded. It completes after reconciliation and posting.", refresh);
  const reconcileM = useAct(useServerFn(reconcileDistributionPaymentFn), "Match prepared. A second person must approve it.", refresh);
  const approveRecM = useAct(useServerFn(approveDistributionReconciliationFn), "Reconciliation approved; journal prepared.", refresh);
  const reversalM = useAct(useServerFn(reverseDistributionPaymentFn), "Reversal requested. A second person must approve it.", refresh);
  const approveReversalM = useAct(useServerFn(approveDistributionReversalFn), "Reversal approved and recorded.", refresh);
  const postM = useAct(useServerFn(postDistributionPaymentFn), "Posted to the ledger and the investor's capital account.", refresh);
  const noticeM = useAct(useServerFn(publishDistributionNoticeFn), "Distribution notice published.", refresh);
  const resolveM = useAct(useServerFn(resolveDistributionExceptionFn), "Exception closed.", refresh);
  const askBankM = useAct(useServerFn(requestDistributionBankDetailsFn), "Bank details request emailed to the investor.", refresh);
  const check = useServerFn(distributionExecutionCheckFn);
  const decideWithholding = useServerFn(decideLineWithholdingFn);
  const loadHistory = useServerFn(distributionAuditTrailFn);

  const raw = ws.data as any;
  const wsBatch = useMemo(() => ((raw?.batches ?? []) as any[]).find((b) => String(b.id) === batchId) ?? null, [raw, batchId]);
  const wsLines = useMemo(() => ((raw?.lines ?? []) as any[]).filter((l) => String(l.batchId) === batchId), [raw, batchId]);
  const lineById = useMemo(() => new Map<string, any>(wsLines.map((l) => [String(l.id), l])), [wsLines]);
  const exceptions = useMemo(() => ((raw?.exceptions ?? []) as any[]).filter((e) => String(e.batchId ?? "") === batchId), [raw, batchId]);
  const isManager = raw?.viewerRole === "manager" || mode === "client";
  const pendingWithholding = wsBatch?.withholdingClientResponsible ? [] : wsLines.filter((l) => l.withholdingStatus === "review_required");

  async function acceptSuggestedWithholding() {
    const reason = window.prompt(`Record the suggested withholding for ${pendingWithholding.length} investor${pendingWithholding.length === 1 ? "" : "s"}. Enter your reason (at least 10 characters):`);
    if (!reason) return;
    setWithholdingBusy(true);
    let done = 0;
    try {
      for (const l of pendingWithholding) { await decideWithholding({ data: { lineId: l.id, amountCents: Number(l.withholdingSuggestedCents ?? 0), reason } }); done += 1; }
      toast.success(`Withholding recorded for ${done} investor${done === 1 ? "" : "s"}.`);
    } catch (e: any) { toast.error(`${done} of ${pendingWithholding.length} recorded. ${e?.message ?? "The rest did not save."}`); }
    finally { setWithholdingBusy(false); refresh(); }
  }

  const closed = ["completed", "cancelled", "superseded"].includes(String(wsBatch?.status ?? ""));
  const canManagerApprove = wsBatch
    ? managerApprovalState({
        status: String(wsBatch.status ?? ""),
        managerApproved: Boolean(wsBatch.managerApproved ?? managerApproved),
        finalApproved: Boolean(wsBatch.finalApproved),
      }).canApprove
    : false;
  const approvalBar = (
    <section aria-label="Approvals and actions" className="space-y-3 rounded-md border bg-muted/20 p-3">
      {mode === "client" && !closed && canManagerApprove && (
        <div className="flex flex-col gap-3 rounded-md border border-primary/20 bg-primary/5 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Your approval is needed</p>
            <p className="text-xs text-muted-foreground">Approving confirms the amounts and emails investors who still owe information. No payment is sent.</p>
          </div>
          <Button size="sm" className="shrink-0" disabled={managerApprove.pending} onClick={() => managerApprove.run({ batchId })}>
            <Check className="h-4 w-4" aria-hidden="true" />
            {managerApprove.pending ? "Approving…" : "Approve distribution"}
          </Button>
        </div>
      )}
      {wsBatch && (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={wsBatch.balances ? "default" : "destructive"}>{wsBatch.balances ? "Balances" : "Does not balance"}</Badge>
          {wsBatch.status === "draft" && <Button size="sm" variant="outline" onClick={() => requestM.run({ batchId })}>{isManager ? "Send for review" : "Send for Harmonious review"}</Button>}
          {wsBatch.status === "proposed" && <Button size="sm" variant="outline" onClick={() => reviewM.run({ batchId })}>Record review and email fund managers</Button>}
          {["harmonious_review", "manager_approval"].includes(wsBatch.status) && !wsBatch.managerApproved && !wsBatch.finalApproved && (
            <Button size="sm" variant="outline" disabled={sendManagerM.pending} onClick={() => sendManagerM.run({ batchId })}>Send to fund managers for review</Button>
          )}
          {!closed && !wsBatch.withholdingClientResponsible && (
            <Button size="sm" variant="outline" disabled={wsBatch.withholdingReviewed} onClick={() => withholdingM.run({ batchId })}>
              {wsBatch.withholdingReviewed ? "Withholding reviewed" : "Review withholding"}
            </Button>
          )}
          {wsBatch.withholdingClientResponsible && <Badge variant="secondary">Client handles withholding</Badge>}
          {pendingWithholding.length > 0 && !wsBatch.finalApproved && !closed && (
            <Button size="sm" variant="outline" disabled={withholdingBusy} onClick={() => void acceptSuggestedWithholding()}>
              {withholdingBusy ? "Recording…" : `Record suggested withholding (${pendingWithholding.length})`}
            </Button>
          )}
          {!wsBatch.finalApproved && !closed && <Button size="sm" onClick={() => approveM.run({ batchId })}>Final approval</Button>}
          {!closed && (
            <Button size="sm" variant="destructive" onClick={() => {
              const reason = window.prompt("Cancel this distribution? Nothing is deleted. Enter the reason:");
              if (reason && reason.trim().length >= 4) cancelM.run({ batchId, reason: reason.trim() });
            }}>Cancel distribution</Button>
          )}
          <Button size="sm" variant="ghost" onClick={async () => {
            try { const t: any = await loadHistory({ data: { batchId } }); setHistory({ title: wsBatch.title ?? "Distribution", events: (t?.events ?? []) as any[] }); }
            catch (e: any) { toast.error(e?.message ?? "The history could not be loaded."); }
          }}>View history</Button>
        </div>
      )}
    </section>
  );

  function renderRowActions(lineId: string) {
    const l = lineById.get(lineId);
    if (!l) return null;
    return (
      <div className="flex flex-wrap gap-1.5">
        {l.destinationStatus !== "approved" && (
          <Button size="sm" variant="outline" disabled={!l.hasInvestorAccount || askBankM.pending} title={l.hasInvestorAccount ? undefined : "The investor needs an account first."} onClick={() => askBankM.run({ lineId: l.id })}>
            Ask for bank details
          </Button>
        )}
        {l.withholdingStatus === "review_required" && (
          <Button size="sm" variant="outline" disabled={withholdingBusy} onClick={async () => {
            const typed = window.prompt(`Tax withholding for ${l.displayName ?? "this investor"} in dollars (suggested ${money(l.withholdingSuggestedCents)}):`, (Number(l.withholdingSuggestedCents ?? 0) / 100).toFixed(2));
            if (typed === null) return;
            const dollars = Number(typed.replace(/[$,\s]/g, ""));
            if (!Number.isFinite(dollars) || dollars < 0) return void toast.error("Enter an amount of zero or more.");
            const reason = window.prompt("Reason for this withholding amount (at least 10 characters):");
            if (!reason) return;
            try { await decideWithholding({ data: { lineId: l.id, amountCents: Math.round(dollars * 100), reason } }); toast.success("Withholding recorded."); refresh(); }
            catch (e: any) { toast.error(e?.message ?? "That didn't save."); }
          }}>Set withholding</Button>
        )}
        <Button size="sm" variant="outline" onClick={async () => {
          try { const res: any = await check({ data: { lineId: l.id } }); toast.message(res.blockers.length === 0 ? "Ready: the transfer can be made at the bank and then recorded here." : `Blocked: ${res.blockers.join(" ")}`); }
          catch (e: any) { toast.error(e?.message ?? "That check didn't run."); }
        }}>Check readiness</Button>
        {l.stage === "approved_for_payment" && (
          <Button size="sm" onClick={() => {
            const ref = window.prompt("You made this transfer at the bank yourself. Enter the bank's reference for it:");
            if (!ref) return;
            const sentOn = window.prompt("Date the payment was actually sent (YYYY-MM-DD):", new Date().toISOString().slice(0, 10));
            if (sentOn) executeM.run({ lineId: l.id, externalReference: ref, sentOn });
          }}>{isManager ? "Record payment as sent" : "Record bank transfer"}</Button>
        )}
        {!isManager && l.paymentId && !l.reconciliationPrepared && (
          <Button size="sm" variant="outline" onClick={() => { const id = window.prompt("Bank transaction to match (ID from bank feed):"); if (id) reconcileM.run({ paymentId: l.paymentId, bankTransactionId: id.trim() }); }}>Match to bank</Button>
        )}
        {!isManager && l.reconciliationPrepared && !l.reconciliationApproved && (
          <Button size="sm" variant="outline" onClick={() => approveRecM.run({ paymentId: l.paymentId })}>Approve reconciliation</Button>
        )}
        {!isManager && l.paymentId && !l.reversalRequested && (
          <Button size="sm" variant="ghost" onClick={() => { const reason = window.prompt("Why is this payment being reversed?"); if (reason) reversalM.run({ paymentId: l.paymentId, reason }); }}>Request reversal</Button>
        )}
        {!isManager && l.reversalRequested && (
          <Button size="sm" variant="ghost" onClick={() => approveReversalM.run({ paymentId: l.paymentId })}>Approve reversal</Button>
        )}
        {!isManager && <Button size="sm" variant="outline" onClick={() => noticeM.run({ lineId: l.id })}>Publish notice</Button>}
        {!isManager && l.reconciliationApproved && l.stage === "accounting_required" && (
          <Button size="sm" variant="outline" disabled={postM.pending} onClick={() => postM.run({ paymentId: l.paymentId })}>Post to ledger</Button>
        )}
      </div>
    );
  }

  const groupedExceptions = useMemo(() => {
    const m = new Map<string, { key: string; kind: string; severity: string; detail: string; items: any[] }>();
    for (const e of exceptions) {
      const key = `${e.kind}|${e.detail}`;
      const g = m.get(key) ?? { key, kind: String(e.kind), severity: String(e.severity), detail: String(e.detail), items: [] as any[] };
      g.items.push(e); m.set(key, g);
    }
    return [...m.values()];
  }, [exceptions]);

  const exceptionsSection = groupedExceptions.length > 0 ? (
    <section aria-label="Open exceptions" className="space-y-2 border-t pt-4">
      <h3 className="text-sm font-semibold">Open exceptions ({exceptions.length})</h3>
      {groupedExceptions.map((g) => (
        <div key={g.key} className="space-y-2 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={g.severity === "blocking" ? "destructive" : "secondary"}>{String(g.kind).replace(/_/g, " ")}</Badge>
            {g.items.length > 1 && <Badge variant="outline">{g.items.length} investors</Badge>}
            <span className="text-sm text-muted-foreground">{g.detail}</span>
          </div>
          <Textarea rows={2} value={resolutions[g.key] ?? ""} placeholder="How was this resolved?" onChange={(ev) => setResolutions((r) => ({ ...r, [g.key]: ev.target.value }))} />
          <Button size="sm" onClick={() => { for (const e of g.items) resolveM.run({ exceptionId: e.id, resolution: resolutions[g.key] ?? "" }); }}>
            {g.items.length > 1 ? `Close all ${g.items.length}` : "Close exception"}
          </Button>
        </div>
      ))}
    </section>
  ) : null;

  const historyDialog = (
    <Dialog open={history !== null} onOpenChange={(o) => { if (!o) setHistory(null); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>History: {history?.title}</DialogTitle>
          <DialogDescription>Every recorded step on this distribution, oldest first. Nothing here can be edited.</DialogDescription>
        </DialogHeader>
        <ol className="space-y-2 text-sm">
          {(history?.events ?? []).length === 0 && <li className="text-muted-foreground">No steps are recorded yet.</li>}
          {(history?.events ?? []).map((ev: any) => (
            <li key={ev.id} className="rounded-md border p-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{historyLabel(String(ev.event))}</span>
                <Badge variant="outline">{historyActor(String(ev.actor_role ?? ""))}</Badge>
                <span className="text-muted-foreground">{new Date(ev.created_at).toLocaleString()}</span>
              </div>
              {ev.reason && <p className="text-muted-foreground">Reason: {ev.reason}</p>}
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );

  return { wsBatch, lineById, approvalBar, renderRowActions, exceptionsSection, historyDialog };
}
