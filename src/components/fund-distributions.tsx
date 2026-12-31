import { useEffect, useState } from "react";
import { format } from "date-fns";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { DistributionHoldBadge, useDistributionInfoRequests } from "@/components/distribution-info-requests";
import { useDistributionWorkflow } from "@/components/distribution-batch-actions";
import { InvestorInfoConfirmations } from "@/components/investor-info-confirmations";
import { EnterForInvestor } from "@/components/distribution-investor-entry";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  setupDistributionFn, fundDistributionsFn, distributionSheetFn,
  setShareDestinationFn, recordShareTransferFn, setPayoutGroupFn, updateDistributionFeeFn, saveDistributionDeductionsFn, saveDistributionSaleDetailsFn,
} from "@/lib/distributions-inkind.functions";
import { DISTRIBUTION_KIND_LABELS, CASH_DISTRIBUTION_FEE_CENTS, K1_FEE_CENTS, saleTotalCents, poolAfterDeductions, type DeductionItem, type DistributionKind } from "@/lib/distributions-inkind-model";
import { buildDistributionSheetPdf, buildInvestorStatementsZip, type SheetExtra } from "@/components/distribution-sheet-pdf";
import { completeSaleFigures, enrichDistributionRows, investedTotalCents } from "@/lib/distributions-inkind-model";
import { deliverFile } from "@/lib/deliver-file";
import { DISTRIBUTION_TYPES, DISTRIBUTION_TYPE_LABELS, OPERATIONS_STAGE_LABELS, type DistributionType } from "@/lib/distributions-model";
import { InlinePayoutDatePicker, PayoutTimingCard, PayoutTimingFields, timingValueError, type PayoutTimingValue } from "@/components/payout-timing";
import { OnboardingDistributionGuideLink } from "@/components/help/guide-link";
import { Checkbox } from "@/components/ui/checkbox";
import { DistributionBankFileButton } from "@/components/distribution-bank-file-button";
import { DistributionDatePayments } from "@/components/distribution-date-payments";
import { formatPayoutDate, isPayoutTiming, payoutDateGroups, payoutGroupLabel, payoutTimingSummary } from "@/lib/distribution-payout-timing";
import { BankInstructionsPanel } from "@/components/bank-instructions-panel";
import { ConfirmPayoutDetails } from "@/components/confirm-payout-details";

const usd = (c: number | null | undefined) => c == null ? "-" : (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const toCents = (s: string) => { const n = Number(s.replace(/[$,\s]/g, "")); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null; };
const toNum = (s: string) => { const n = Number(s.replace(/[$,\s]/g, "")); return Number.isFinite(n) && n > 0 ? n : null; };
const toCount = (s: string) => { const n = toNum(s); return n == null ? null : Math.floor(n); };
const perShare = (p: number | null | undefined) => p == null ? "-" : p.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const err = (e: unknown) => toast.error((e as Error).message);
const shortDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : null);

export function FundDistributions({ fundId, mode, initialBatchId = null }: { fundId: string; mode: "client" | "harmonious"; initialBatchId?: string | null }) {
  const load = useServerFn(fundDistributionsFn);
  const q = useQuery({ queryKey: ["fund-distributions", fundId], queryFn: () => load({ data: { offeringId: fundId } }) });
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(initialBatchId);
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading distributions…</p>;
  if (q.isError) return <p className="text-sm" role="alert">{(q.error as Error).message}</p>;
  const { batches, isStaff, lastTiming } = q.data;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <CardTitle className="text-base">Distributions</CardTitle>
            <CardDescription>Calculate, verify, approve and send cash or share distributions. Harmonious never moves money or shares on its own.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2"><OnboardingDistributionGuideLink ops={mode === "harmonious"} /><Button className="w-fit" onClick={() => setOpen(true)}>New distribution</Button></div>
        </CardHeader>
        <CardContent>
          {batches.length === 0 ? <p className="text-sm text-muted-foreground">No distributions yet.</p> : (
            <Table>
              <TableHeader><TableRow><TableHead>Distribution</TableHead><TableHead>Type</TableHead><TableHead>Amount</TableHead><TableHead>Status</TableHead><TableHead>Fee</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>{batches.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>{b.title ?? "Distribution"}<div className="text-xs text-muted-foreground">Prepared: {b.preparedAt ? new Date(b.preparedAt).toLocaleDateString() : "Not recorded"}</div><div className="text-xs text-muted-foreground">Payment timing: {payoutTimingSummary({ timing: b.payoutTiming, dates: b.payoutDates, note: b.payoutTimingNote, plannedDate: b.paymentDate })}</div></TableCell>
                  <TableCell>{DISTRIBUTION_KIND_LABELS[b.kind as DistributionKind] ?? b.kind}</TableCell>
                  <TableCell>{b.kind === "shares" ? `${b.shareCount?.toLocaleString()} sh ${b.shareIssuer ?? ""}` : usd(b.declaredCents)}{b.kind === "cash_and_shares" && <div className="text-xs text-muted-foreground">+ {b.shareCount?.toLocaleString()} sh {b.shareIssuer}</div>}</TableCell>
                  <TableCell><Badge variant="secondary" className="capitalize">{b.status.replaceAll("_", " ")}</Badge></TableCell>
                  <TableCell>{usd(b.feeCents)}{b.feePaidOn && <div className="text-xs text-muted-foreground">Paid {b.feePaidOn}</div>}</TableCell>
                  <TableCell><Button size="sm" variant="outline" onClick={() => setSelected(b.id)}>Open</Button></TableCell>
                </TableRow>))}
              </TableBody>
            </Table>)}
        </CardContent>
      </Card>
      <InvestorInfoConfirmations fundId={fundId} />
      {selected && <DistributionDetail batchId={selected} fundId={fundId} mode={mode} isStaff={isStaff} onClose={() => setSelected(null)} />}
      <NewDistributionDialog key={lastTiming?.timing ?? "none"} lastTiming={lastTiming} fundId={fundId} open={open} onOpenChange={setOpen} onCreated={(id) => { setSelected(id); q.refetch(); }} />
    </div>
  );
}

function NewDistributionDialog({ fundId, open, onOpenChange, onCreated, lastTiming }: { lastTiming: { timing: string; note: string | null } | null; fundId: string; open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const setup = useServerFn(setupDistributionFn);
  const [kind, setKind] = useState<DistributionKind>("cash");
  const [type, setType] = useState<DistributionType>("ordinary");
  const [f, setF] = useState({ title: "", cash: "", issuer: "", cls: "", count: "", price: "", isPublic: "private", custodian: "", fee: "", custodianCost: "", feeNote: "", feePaid: false, feePaidOn: "", saleShares: "", salePrice: "" });
  // Starts from the choice this fund made last time; dates are always picked fresh.
  const [timing, setTiming] = useState<PayoutTimingValue>({ timing: isPayoutTiming(lastTiming?.timing) ? lastTiming.timing : null, dates: [], note: lastTiming?.timing === "other" ? lastTiming.note ?? "" : "", investorsChoose: true });
  const timingProblem = timingValueError(timing);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const shares = kind !== "cash";
  const shareValue = shares ? (Number(f.count) || 0) * (toCents(f.price) ?? 0) : 0;
  async function submit() {
    if (timingProblem) { toast.error(timingProblem); return; }
    setBusy(true);
    try {
      const r = await setup({ data: {
        offeringId: fundId, kind, distributionType: type, title: f.title || null, paymentDate: null,
        payoutTiming: timing.timing, payoutDates: timing.dates, payoutTimingNote: timing.note || null, investorsChooseDate: timing.investorsChoose,
        cashCents: kind === "shares" ? null : toCents(f.cash),
        shareIssuer: shares ? f.issuer : null, shareClass: shares ? f.cls || null : null,
        shareCount: shares && Number(f.count) > 0 ? Math.floor(Number(f.count)) : null,
        sharePriceCents: shares ? toCents(f.price) : null, shareIsPublic: shares ? f.isPublic === "public" : null,
        shareCustodian: shares ? f.custodian : null,
        harmoniousFeeCents: shares ? toCents(f.fee) ?? 0 : (f.fee.trim() ? toCents(f.fee) : null),
        saleShareCount: kind === "shares" ? null : toCount(f.saleShares), salePricePerShare: kind === "shares" ? null : toNum(f.salePrice),
        feePaidOn: f.feePaid ? (f.feePaidOn || new Date().toISOString().slice(0, 10)) : null, custodianCostCents: shares ? toCents(f.custodianCost) ?? 0 : null,
        feeNote: shares ? f.feeNote : null,
      } });
      toast.success(`Calculated for ${r.recipients} investor(s)${r.unallocatedShares ? `; ${r.unallocatedShares} share(s) unallocated` : ""}.`);
      onOpenChange(false); onCreated(r.batchId);
    } catch (e) { err(e); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>New distribution</DialogTitle></DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>What's being distributed</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as DistributionKind)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{(Object.keys(DISTRIBUTION_KIND_LABELS) as DistributionKind[]).map((k) => <SelectItem key={k} value={k}>{DISTRIBUTION_KIND_LABELS[k]}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>Tax character</Label>
              <Select value={type} onValueChange={(v) => setType(v as DistributionType)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{DISTRIBUTION_TYPES.map((t) => <SelectItem key={t} value={t}>{DISTRIBUTION_TYPE_LABELS[t]}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <div><Label>Title</Label><Input value={f.title} onChange={set("title")} placeholder="Q3 proceeds" /></div>
          <div className="rounded-md border p-3"><PayoutTimingFields value={timing} onChange={setTiming} idPrefix="new-distribution" /></div>
          {kind !== "shares" && <div><Label>Cash to distribute (USD)</Label><Input inputMode="decimal" value={f.cash} onChange={set("cash")} placeholder="250,000" /></div>}
          {kind !== "shares" && <SaleFields shares={f.saleShares} price={f.salePrice} onChange={(saleShares, salePrice) => setF({ ...f, saleShares, salePrice })} />}
          {shares && <>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Company</Label><Input value={f.issuer} onChange={set("issuer")} /></div>
              <div><Label>Share class</Label><Input value={f.cls} onChange={set("cls")} placeholder="Common" /></div>
              <div><Label>Number of shares</Label><Input inputMode="numeric" value={f.count} onChange={set("count")} /></div>
              <div><Label>Value per share (USD)</Label><Input inputMode="decimal" value={f.price} onChange={set("price")} /></div>
              <div><Label>Public or private</Label>
                <Select value={f.isPublic} onValueChange={(v) => setF({ ...f, isPublic: v })}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="private">Private company</SelectItem><SelectItem value="public">Public company</SelectItem></SelectContent></Select></div>
              <div><Label>Custodian / transfer agent</Label><Input value={f.custodian} onChange={set("custodian")} /></div>
            </div>
            <p className="text-sm text-muted-foreground">Share value: {usd(shareValue)}</p>
          </>}
          <div className="rounded-md border p-3 space-y-2">
            <p className="text-sm font-medium">Harmonious fee (paid by the fund)</p>
            {!shares ? <>
              <div><Label>Fee (USD)</Label><Input inputMode="decimal" value={f.fee} onChange={set("fee")} placeholder={(CASH_DISTRIBUTION_FEE_CENTS / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} /></div>
              <p className="text-xs text-muted-foreground">Leave blank for the standard {usd(CASH_DISTRIBUTION_FEE_CENTS)} fee. Record the fee for this work; no separate fee approval is required.</p>
            </> : <>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Harmonious fee (USD)</Label><Input inputMode="decimal" value={f.fee} onChange={set("fee")} /></div>
                <div><Label>Custodian cost (USD)</Label><Input inputMode="decimal" value={f.custodianCost} onChange={set("custodianCost")} /></div>
              </div>
              <div><Label>Quote notes</Label><Textarea value={f.feeNote} onChange={set("feeNote")} placeholder="Private company, transfer agent charges per certificate…" /></div>
              <p className="text-xs text-muted-foreground">Record the fee and custodian costs. Final distribution approval is still required.</p>
            </>}
            <FeePaidFields paid={f.feePaid} paidOn={f.feePaidOn} onChange={(paid, paidOn) => setF({ ...f, feePaid: paid, feePaidOn: paidOn })} />
          </div>
        </div>
        <DialogFooter><Button onClick={submit} disabled={busy}>{busy ? "Calculating…" : "Calculate distribution"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DistributionDetail({ batchId, fundId, mode, isStaff, onClose }: { batchId: string; fundId: string; mode: "client" | "harmonious"; isStaff: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const load = useServerFn(distributionSheetFn);
  const setDest = useServerFn(setShareDestinationFn);
  const recordTransfer = useServerFn(recordShareTransferFn);
  // Bank details and identity can be confirmed on other screens, so reopening this one reloads it.
  const q = useQuery({ queryKey: ["distribution-sheet", batchId], queryFn: () => load({ data: { batchId } }), refetchOnMount: "always", refetchOnWindowFocus: true });
  // Confirmed bank details also change who still needs information and what each row can do.
  const refresh = () => {
    q.refetch();
    qc.invalidateQueries({ queryKey: ["fund-distributions", fundId] });
    qc.invalidateQueries({ queryKey: ["distribution-info-status", batchId] });
    qc.invalidateQueries({ queryKey: ["distributions-workspace", fundId] });
  };
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [showEditors, setShowEditors] = useState(false);
  const setGroup = useServerFn(setPayoutGroupFn);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [groupDate, setGroupDate] = useState("");
  const [grouping, setGrouping] = useState(false);
  const workflow = useDistributionWorkflow({
    batchId, offeringId: fundId, mode,
    enabled: Boolean(q.data?.canRunDistribution),
    managerApproved: Boolean(q.data?.batch?.managerApproved),
    onChanged: refresh,
  });
  const infoRequests = useDistributionInfoRequests(batchId, Boolean(q.data?.batch));
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading sheet…</p>;
  if (q.isError) return <p className="text-sm" role="alert">{(q.error as Error).message}</p>;
  const { batch: b, rows, deductions } = q.data;
  const hasShares = b.kind !== "cash";
  const hasCash = b.kind !== "shares";
  const approved = ["approved", "executing", "completed"].includes(b.status);
  const investedCents = investedTotalCents(rows);
  const setDates = b.payoutTiming === "set_dates";
  const isRowPaid = (r: (typeof rows)[number]) => r.actualSentDates.length > 0 || ["submitted", "confirmed"].includes(r.paymentState);
  const rowNeedsInfo = (r: (typeof rows)[number]) => {
    if (infoRequests.open) return infoRequests.byLineId.has(r.lineId);
    const wsLine = workflow.lineById.get(r.lineId);
    return (hasCash && r.cashCents > 0 && !r.destinationVerified) || (hasShares && (r.shares ?? 0) > 0 && !r.shareDestination) || Boolean(wsLine && !wsLine.identityVerified);
  };
  const paidCount = rows.filter(isRowPaid).length;
  const needsInfoCount = infoRequests.open ? infoRequests.rows.length : rows.filter((r) => !isRowPaid(r) && rowNeedsInfo(r)).length;
  const readyCount = rows.filter((r) => !isRowPaid(r) && !rowNeedsInfo(r)).length;
  const filteredRows = rows.filter((r) => {
    if (search.trim() && !`${r.investor} ${r.shownName ?? ""}`.toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (stageFilter === "__needs_info__" && !rowNeedsInfo(r)) return false;
    else if (stageFilter === "__ready__" && (isRowPaid(r) || rowNeedsInfo(r))) return false;
    else if (stageFilter === "__paid__" && !isRowPaid(r)) return false;
    else if (stageFilter === "__picked__" && !picked.has(r.lineId)) return false;
    else if (!["all", "__needs_info__", "__ready__", "__paid__", "__picked__"].includes(stageFilter) && workflow.lineById.get(r.lineId)?.stage !== stageFilter) return false;
    if (setDates && dateFilter !== "all") {
      if (dateFilter === "__none__" && r.payoutDateChoice) return false;
      if (dateFilter !== "__none__" && r.payoutDateChoice !== dateFilter) return false;
    }
    return true;
  });
  const canGroup = q.data.canSetTiming;
  const canSeeBank = q.data.canRunDistribution || q.data.canEnterDetails;
  const hasLineApprovals = rows.some((r) => r.approvalState === "approved");
  const canDownloadBankFile = q.data.canRunDistribution && (["approved", "executing"].includes(b.status) || hasLineApprovals) && hasCash;
  const payoutLines = rows.map((r) => ({ id: r.lineId, netCents: r.cashCents > 0 ? r.netCents : 0, bankReady: r.destinationVerified, choice: r.payoutDateChoice, group: r.payoutGroup, paid: r.actualSentDates.length > 0 || ["submitted", "confirmed"].includes(r.paymentState) }));
  const wireDateGroups = canDownloadBankFile
    ? payoutDateGroups({ timing: b.payoutTiming, dates: b.payoutDates, today: format(new Date(), "yyyy-MM-dd"), approved: approved || hasLineApprovals, lines: payoutLines })
      .filter((g) => approved || rows.some((r) => g.lineIds.includes(r.lineId) && r.approvalState === "approved"))
    : [];
  const finalApprovalDateGroups = q.data.canRunDistribution && b.managerApproved && !b.finalApproved && hasCash
    ? payoutDateGroups({ timing: b.payoutTiming, dates: b.payoutDates, today: format(new Date(), "yyyy-MM-dd"), approved: false, lines: payoutLines })
    : [];
  const pickable = filteredRows.filter((r) => !isRowPaid(r));
  const pickedRows = rows.filter((r) => picked.has(r.lineId) && !isRowPaid(r));
  const pickedIds = pickedRows.map((r) => r.lineId);
  const pickedNetCents = pickedRows.reduce((sum, r) => sum + (r.cashCents > 0 ? r.netCents : 0), 0);
  const allShownPicked = pickable.length > 0 && pickable.every((r) => picked.has(r.lineId));
  const togglePick = (id: string, on: boolean) => setPicked((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  async function applyGroup(action: "now" | "date" | "clear") {
    if (pickedIds.length === 0) return;
    setGrouping(true);
    try {
      const r = await setGroup({ data: { lineIds: pickedIds, action, date: action === "date" ? groupDate : null } });
      const n = `${r.changed} investor${r.changed === 1 ? "" : "s"}`;
      toast.success(action === "now" ? `${n} moved to Paying now. No payment was sent.`
        : action === "date" ? `${n} set to be paid on ${shortDay(`${groupDate}T12:00:00Z`)}. No payment was sent.`
        : `${n} moved back to the general list.`);
      setPicked(new Set());
      if (stageFilter === "__picked__") setStageFilter("all");
      refresh();
    } catch (e) { err(e); } finally { setGrouping(false); }
  }
  const canEditFeesOrSale = !approved && (isStaff || (hasCash && q.data.canEnterDetails));

  async function exportSheet() {
    const XLSX = await import("xlsx");
    const er = enrichDistributionRows(rows, deductions, b.saleShareCount);
    const data = er.map((r) => ({
      Investor: r.investor, "Paid in": (r.paidInCents ?? 0) / 100, "Ownership %": r.ownershipPct,
      ...(b.saleShareCount ? { "Shares sold": r.sharesSold ?? 0 } : {}),
      "Fee share (paid, info only)": r.paidFeeShareCents / 100, "Fee share (deducted)": r.unpaidFeeShareCents / 100,
      Cash: (r.cashCents ?? 0) / 100, "Received to date": r.receivedToDateCents / 100, "Returned %": r.returnPct ?? "",
      ...(hasShares ? { Shares: r.shares ?? 0, "Share value": (r.shareValueCents ?? 0) / 100, "Share destination": r.shareDestination ?? "" } : {}),
      Net: r.netCents / 100, "Wire destination": r.destination ?? "", Verified: r.destinationVerified ? "Yes" : "No",
    }));
    data.push({ Investor: "Harmonious fee (fund expense)", "Ownership %": 0, Cash: 0, Net: -(b.harmoniousFeeCents + b.custodianCostCents) / 100, "Wire destination": b.feeNote ?? "", Verified: "" } as any);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "Distribution");
    if (deductions.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(deductions.map((d) => ({ Item: d.label, Amount: d.amountCents / 100, Status: d.kind === "carry" ? "To general partner" : d.paidOn ? `Paid ${d.paidOn}` : "Deducted before split", Note: d.note ?? "" }))), "Fees and deductions");
    if (b.saleShareCount && b.salePricePerShare) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ "Shares sold": b.saleShareCount, "Price per share": b.salePricePerShare, "Sale total": (saleTotalCents(b.saleShareCount, b.salePricePerShare) ?? 0) / 100 }]), "Sale details");
    XLSX.writeFile(wb, `distribution-sheet-${b.id.slice(0, 8)}.xlsx`);
  }
  async function transferLetter() {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF();
    doc.setFontSize(14); doc.text("Share Transfer Instruction", 20, 20);
    doc.setFontSize(10);
    doc.text([`To: ${b.shareCustodian ?? ""}`, `Issuer: ${b.shareIssuer ?? ""} ${b.shareClass ?? ""}`, `Total shares: ${b.shareCount?.toLocaleString() ?? ""}`, `Distribution: ${b.title ?? b.id}`, "", "Please transfer the shares below to each listed account:"], 20, 32);
    let y = 70;
    for (const r of rows.filter((x) => (x.shares ?? 0) > 0)) { doc.text(`${r.investor} · ${r.shares?.toLocaleString()} shares · ${r.shareDestination ?? "ACCOUNT NEEDED"}`, 20, y); y += 7; if (y > 270) { doc.addPage(); y = 20; } }
    doc.text("Authorized signature: ______________________   Date: __________", 20, Math.min(y + 15, 285));
    doc.save(`share-transfer-${b.id.slice(0, 8)}.pdf`);
  }

  const steps = [
    { l: "Calculated", done: true },
    { l: "Wire / share accounts verified", done: rows.every((r) => (!hasCash || r.cashCents <= 0 || r.destinationVerified) && (!hasShares || !(r.shares ?? 0) || !!r.shareDestination)) },
    { l: "Manager approved", done: b.managerApproved },
    { l: "Final approval", done: b.finalApproved },
    { l: "Sent & confirmed", done: b.status === "completed" },
  ];

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="text-base">{b.title ?? "Distribution"} · {DISTRIBUTION_KIND_LABELS[b.kind as DistributionKind]}</CardTitle>
          <CardDescription>
            {hasCash && <>Cash {usd(b.cashCents)}. </>}
            {hasShares && <>{b.shareCount?.toLocaleString()} {b.shareClass ?? ""} shares of {b.shareIssuer} ({b.shareIsPublic ? "public" : "private"}) at {usd(b.sharePriceCents)} held by {b.shareCustodian}. </>}
            {b.saleShareCount && b.salePricePerShare ? <>Sale of {b.saleShareCount.toLocaleString()} shares at {perShare(b.salePricePerShare)} per share ({usd(saleTotalCents(b.saleShareCount, b.salePricePerShare))}). </> : null}
            Fee {usd(b.harmoniousFeeCents)}{b.custodianCostCents ? ` + custodian ${usd(b.custodianCostCents)}` : ""}, paid by the fund{b.feePaidOn ? `, already paid ${b.feePaidOn}` : ""}.
          </CardDescription>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-2 rounded-md border p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-xs text-muted-foreground">Investment amount</dt><dd className="font-medium">{usd(investedCents)} <span className="text-xs font-normal text-muted-foreground">({rows.length} investors)</span></dd></div>
          <div><dt className="text-xs text-muted-foreground">Prepared</dt><dd className="font-medium">{b.preparedAt ? new Date(b.preparedAt).toLocaleDateString() : "Not recorded"}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Planned payment date(s)</dt><dd className="font-medium">{payoutTimingSummary({ timing: b.payoutTiming, dates: b.payoutDates, note: b.payoutTimingNote, plannedDate: b.paymentDate })}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Actual sent date(s)</dt><dd className="font-medium">{b.actualSentDates.length ? b.actualSentDates.join(", ") : "Not recorded"}</dd></div>
        </dl>
        <ol className="flex flex-wrap gap-2 text-xs">{steps.map((s, i) => <li key={s.l}><Badge variant={s.done ? "default" : "outline"}>{i + 1}. {s.l}{s.done ? " ✓" : ""}</Badge></li>)}</ol>
        {(mode === "client" || q.data.canRunDistribution) && workflow.approvalBar}
        <div className="flex flex-wrap items-center gap-2">
          <SheetPdfButton b={b} rows={rows} hasCash={hasCash} hasShares={hasShares} deductions={deductions} extra={{ fundName: q.data.fundName, carry: q.data.carry, approvals: q.data.approvals }} />
          {hasCash && <StatementsButton b={b} rows={rows} deductions={deductions} extra={{ fundName: q.data.fundName, carry: q.data.carry, approvals: q.data.approvals }} />}
          <Button size="sm" variant="outline" onClick={exportSheet}>Excel</Button>
          {canDownloadBankFile && <DistributionBankFileButton batchId={batchId} />}
          {canDownloadBankFile && <DistributionBankFileButton batchId={batchId} layout="information" variant="outline" label="Bank account information" />}
          {isStaff && approved && hasShares && <Button size="sm" onClick={transferLetter}>Share transfer letter</Button>}
          {canEditFeesOrSale && (
            <Button size="sm" variant="ghost" onClick={() => setShowEditors((v) => !v)}>
              {showEditors ? "Hide fees & sale details" : "Edit fees & sale details"}
            </Button>
          )}
        </div>
        <PayoutTimingCard
          batch={b} approved={approved} canEdit={q.data.canSetTiming} onSaved={refresh}
          names={Object.fromEntries(rows.map((r) => [r.lineId, r.investor]))}
          onPickGroup={canGroup ? (ids) => { setPicked(new Set(ids)); setStageFilter("__picked__"); } : undefined}
          lines={payoutLines}
        />
        {finalApprovalDateGroups.length > 0 && (
          <section className="space-y-3 rounded-md border p-3" aria-label="Final approval by payment date">
            <div>
              <h3 className="text-sm font-semibold">Final approval by payment date</h3>
              <p className="text-xs text-muted-foreground">Approve the investors with confirmed bank details on one date. Everyone else stays unapproved, and no money is sent.</p>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              {finalApprovalDateGroups.map((g) => {
                const scheduled = rows.filter((r) => g.lineIds.includes(r.lineId));
                const toApprove = scheduled.filter((r) => r.destinationVerified && r.approvalState !== "approved");
                const approvedHere = scheduled.filter((r) => r.approvalState === "approved").length;
                const waiting = scheduled.filter((r) => !r.destinationVerified && r.approvalState !== "approved").length;
                return (
                  <div key={g.date} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{formatPayoutDate(g.date)}</p>
                      <p className="text-xs text-muted-foreground">
                        {toApprove.length} ready to approve · {approvedHere} approved{waiting ? ` · ${waiting} waiting on bank details` : ""}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={toApprove.length === 0 || workflow.finalApprove.pending}
                      onClick={() => {
                        if (window.confirm(`Give final approval to ${toApprove.length} investor${toApprove.length === 1 ? "" : "s"} for ${formatPayoutDate(g.date)}? This does not send money.`)) {
                          workflow.finalApprove.run({ batchId, paymentDate: g.date });
                        }
                      }}
                    >
                      {workflow.finalApprove.pending ? "Approving…" : toApprove.length ? `Approve ${toApprove.length} investor${toApprove.length === 1 ? "" : "s"}` : "Approved"}
                    </Button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        {canDownloadBankFile && wireDateGroups.length > 0 && (
          <section className="space-y-3 rounded-md border p-3" aria-label="Wire instructions by payment date">
            <div>
              <h3 className="text-sm font-semibold">Wire instructions by payment date</h3>
              <p className="text-xs text-muted-foreground">Download one private bank file for each date. Only confirmed instructions are included, and no money is sent.</p>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              {wireDateGroups.map((g) => (
                <div key={g.date} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                  <div>
                    <p className="text-sm font-medium">{formatPayoutDate(g.date)}</p>
                    <p className="text-xs text-muted-foreground">{g.lineIds.length} investor{g.lineIds.length === 1 ? "" : "s"} · {usd(g.totalCents)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <DistributionBankFileButton batchId={batchId} paymentDate={g.date} variant="outline" label="Download wire instructions" />
                    <DistributionBankFileButton batchId={batchId} paymentDate={g.date} format="xlsx" variant="outline" label="Download Excel" />
                    <DistributionBankFileButton batchId={batchId} paymentDate={g.date} layout="information" variant="outline" label="Bank account information" />
                    <DistributionDatePayments paymentDate={g.date} rows={rows.filter((r) => g.lineIds.includes(r.lineId))} onRecorded={refresh} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
        {showEditors && isStaff && !approved && (b.kind === "cash"
          ? <DeductionsEditor batchId={batchId} cashCents={b.cashCents} deductions={deductions} feeCents={b.harmoniousFeeCents} feePaidOn={b.feePaidOn} saleShareCount={b.saleShareCount} salePricePerShare={b.salePricePerShare} onSaved={refresh} />
          : <FeeEditor batchId={batchId} feeCents={b.harmoniousFeeCents} paidOn={b.feePaidOn} saleShareCount={b.saleShareCount} salePricePerShare={b.salePricePerShare} showSale={hasCash} onSaved={refresh} />)}
        {showEditors && hasCash && <SaleDetailsBox b={b} editable={(isStaff || q.data.canEnterDetails) && !approved} batchId={batchId} onSaved={refresh} />}
        {!showEditors && deductions.length > 0 && <DeductionsSummary deductions={deductions} />}
        <div className="space-y-3 border-t pt-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Investors and payments overview">
            <button type="button" onClick={() => setStageFilter("all")} className={`rounded-md border p-2.5 text-left transition-colors ${stageFilter === "all" ? "border-primary bg-accent/30" : "hover:bg-muted/40"}`}>
              <div className="text-xs text-muted-foreground">Total investors</div>
              <div className="text-lg font-semibold tabular-nums">{rows.length}</div>
            </button>
            <button type="button" onClick={() => setStageFilter("__needs_info__")} className={`rounded-md border p-2.5 text-left transition-colors ${stageFilter === "__needs_info__" ? "border-primary bg-accent/30" : "hover:bg-muted/40"}`}>
              <div className="text-xs text-muted-foreground">Still need information</div>
              <div className="text-lg font-semibold tabular-nums">{needsInfoCount}</div>
            </button>
            <button type="button" onClick={() => setStageFilter("__ready__")} className={`rounded-md border p-2.5 text-left transition-colors ${stageFilter === "__ready__" ? "border-primary bg-accent/30" : "hover:bg-muted/40"}`}>
              <div className="text-xs text-muted-foreground">Ready to pay</div>
              <div className="text-lg font-semibold tabular-nums">{readyCount}</div>
            </button>
            <button type="button" onClick={() => setStageFilter("__paid__")} className={`rounded-md border p-2.5 text-left transition-colors ${stageFilter === "__paid__" ? "border-primary bg-accent/30" : "hover:bg-muted/40"}`}>
              <div className="text-xs text-muted-foreground">Paid</div>
              <div className="text-lg font-semibold tabular-nums">{paidCount}</div>
            </button>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold">Investors and payments ({filteredRows.length} of {rows.length})</h3>
              <p className="text-xs text-muted-foreground">
                {infoRequests.open && infoRequests.rows.length > 0
                  ? "Each investor who still owes details is emailed their upcoming distribution and what is needed. Nothing is paid until checks pass."
                  : "Amounts, missing information, payment dates and payment recording in one chart. No money is sent from here."}
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <Input aria-label="Search investor" className="h-9 w-48" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search investor" />
              <Select value={stageFilter} onValueChange={setStageFilter}>
                <SelectTrigger aria-label="Filter by status" className="h-9 w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All investors ({rows.length})</SelectItem>
                  <SelectItem value="__needs_info__">Still need information ({needsInfoCount})</SelectItem>
                  <SelectItem value="__ready__">Ready to pay ({readyCount})</SelectItem>
                  <SelectItem value="__paid__">Paid ({paidCount})</SelectItem>
                  {picked.size > 0 && <SelectItem value="__picked__">Selected ({pickedIds.length})</SelectItem>}
                  {q.data.canRunDistribution && Object.entries(OPERATIONS_STAGE_LABELS).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
              {setDates && (
                <Select value={dateFilter} onValueChange={setDateFilter}>
                  <SelectTrigger aria-label="Filter by payment date" className="h-9 w-40"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All dates</SelectItem>
                    <SelectItem value="__none__">Not chosen</SelectItem>
                    {b.payoutDates.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
          {canGroup && (
            <div className="space-y-2 rounded-md border bg-muted/20 p-3 text-sm" aria-label="Group investors for payment">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <label className="flex items-center gap-2 font-medium">
                  <Checkbox
                    checked={allShownPicked}
                    disabled={pickable.length === 0}
                    onCheckedChange={(v) => setPicked((prev) => { const next = new Set(prev); for (const r of pickable) { if (v === true) next.add(r.lineId); else next.delete(r.lineId); } return next; })}
                    aria-label="Select all investors shown"
                  />
                  Select all shown ({pickable.length})
                </label>
                <span className="text-muted-foreground">
                  {pickedIds.length === 0 ? "Tick investors to pay them now or on a date of their own." : `${pickedIds.length} selected · ${usd(pickedNetCents)}`}
                </span>
                {pickedIds.length > 0 && <button type="button" className="text-xs underline" onClick={() => { setPicked(new Set()); if (stageFilter === "__picked__") setStageFilter("all"); }}>Clear selection</button>}
              </div>
              {pickedIds.length > 0 && (
                <div className="flex flex-wrap items-end gap-2">
                  <Button size="sm" disabled={grouping} onClick={() => void applyGroup("now")}>Pay now</Button>
                  <div>
                    <Label htmlFor={`group-date-${batchId}`} className="text-xs">Pay on a date</Label>
                    <Input id={`group-date-${batchId}`} type="date" className="h-9 w-44" value={groupDate} onChange={(e) => setGroupDate(e.target.value)} />
                  </div>
                  <Button size="sm" variant="outline" disabled={grouping || !groupDate} onClick={() => void applyGroup("date")}>Set date</Button>
                  <Button size="sm" variant="ghost" disabled={grouping} onClick={() => void applyGroup("clear")}>Remove from group</Button>
                  {canDownloadBankFile && (
                    <div className="flex flex-wrap gap-2">
                      <DistributionBankFileButton batchId={batchId} variant="outline" lineIds={pickedIds} label="Download bank file for selected" />
                      <DistributionBankFileButton batchId={batchId} variant="outline" lineIds={pickedIds} format="xlsx" label="Download Excel for selected" />
                      <DistributionBankFileButton batchId={batchId} variant="outline" lineIds={pickedIds} layout="information" label="Bank account information for selected" />
                    </div>
                  )}
                </div>
              )}
              <p className="text-xs text-muted-foreground">Grouping is a plan for your team. It sends no email and no money, and each payment still passes every check when it is recorded.</p>
            </div>
          )}
          <div className="overflow-hidden rounded-md border">
            <div className={`hidden border-b bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground md:grid md:items-center md:gap-3 ${setDates ? "md:grid-cols-[minmax(0,1.35fr)_minmax(0,1.15fr)_minmax(0,1.6fr)_10.5rem]" : "md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.15fr)_minmax(0,1.8fr)]"}`}>
              <span>Investor</span>
              <span>Amounts</span>
              <span>Information &amp; status</span>
              {setDates && <span>Payment date</span>}
            </div>
            <ul className="divide-y" aria-label="Investors and payments">
              {filteredRows.map((r) => {
                const wsLine = workflow.lineById.get(r.lineId);
                const infoRow = infoRequests.byLineId.get(r.lineId);
                const paid = isRowPaid(r);
                return (
                  <li
                    key={r.lineId}
                    className="space-y-2 p-3 text-sm"
                  >
                    <div className={`grid grid-cols-1 gap-2 md:items-start md:gap-3 ${setDates ? "md:grid-cols-[minmax(0,1.35fr)_minmax(0,1.15fr)_minmax(0,1.6fr)_10.5rem]" : "md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.15fr)_minmax(0,1.8fr)]"}`}>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-start gap-2">
                        {canGroup && !paid && <Checkbox className="mt-0.5" checked={picked.has(r.lineId)} onCheckedChange={(v) => togglePick(r.lineId, v === true)} aria-label={`Select ${r.shownName ?? r.investor}`} />}
                        <p className="min-w-0 font-medium leading-snug">{r.shownName ?? r.investor}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.accountName && <Badge variant="outline" title="The name saved on this distribution. The name above is from the approved ID.">Account: {r.accountName}</Badge>}
                        {r.holderDiffers && <Badge variant="outline" className="border-amber-500 text-amber-700" title="Confirm this is the investor's own account before paying.">Bank account in the name of {r.holderDiffers}</Badge>}
                        {!paid && payoutGroupLabel({ group: r.payoutGroup, choice: setDates ? null : r.payoutDateChoice }) && <Badge variant="secondary">{payoutGroupLabel({ group: r.payoutGroup, choice: setDates ? null : r.payoutDateChoice })}</Badge>}
                        <Badge variant={wsLine?.stage === "exception" ? "destructive" : "outline"} className="capitalize">
                          {wsLine?.stageLabel ?? r.paymentState.replaceAll("_", " ")}
                        </Badge>
                        {!b.finalApproved && r.approvalState === "approved" && <Badge variant="secondary">Final approval recorded</Badge>}
                        {r.shareTransfer && <Badge variant="outline">Shares {r.shareTransfer}</Badge>}
                      </div>
                      {r.enteredAmount && (
                        <p className="text-xs text-muted-foreground">
                          Entered by {r.enteredAmount.byRole === "manager" ? "fund manager" : "Harmonious"} · calc {usd(r.enteredAmount.originalCents)}
                        </p>
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5 tabular-nums">
                      <p className="font-medium">{usd(r.netCents)} net</p>
                      <p className="text-xs text-muted-foreground">
                        {hasCash && <>{usd(r.cashCents)} cash</>}
                        {hasShares && <>{hasCash ? " · " : ""}{r.shares?.toLocaleString() ?? 0} sh ({usd(r.shareValueCents)})</>}
                      </p>
                      <p className="text-xs text-muted-foreground">{usd(r.paidInCents ?? 0)} invested ({r.ownershipPct}%)</p>
                    </div>
                    <div className="min-w-0 space-y-1">
                      {infoRow ? (
                        <>
                          <p className="text-xs font-medium text-foreground">Needs: {infoRow.items.join(", ")}</p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={infoRow.outcome === "sent" ? "secondary" : "outline"}>
                              {infoRow.outcome === "sent" ? "Information requested" : infoRow.outcomeLabel}
                            </Badge>
                            {infoRow.requestedAt && (
                              <span className="text-xs text-muted-foreground">
                                {infoRow.outcome === "sent" ? "Emailed" : "Tried"} {shortDay(infoRow.requestedAt)}
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {hasCash && r.cashCents > 0 && (
                            r.destinationVerified
                              ? <Badge variant="secondary">Wire: {r.destination}</Badge>
                              : r.bankDetailsInReview
                                ? <Badge variant="outline">Wire waiting for verification</Badge>
                                : <Badge variant="destructive">Wire not verified</Badge>
                          )}
                          {wsLine && !wsLine.identityVerified && <Badge variant="outline">Identity needed</Badge>}
                        </div>
                      )}
                      {r.onboardingItems.length > 0 && (
                        <p className="text-xs leading-relaxed">
                          <span className="font-medium">Onboarding still needs: </span>
                          <span className="text-muted-foreground">{r.onboardingItems.join(", ")}</span>
                        </p>
                      )}
                      {!paid && infoRequests.holdByLineId.get(r.lineId) && (
                        <DistributionHoldBadge
                          name={r.shownName ?? r.investor}
                          hold={infoRequests.holdByLineId.get(r.lineId)!}
                          canRelease={infoRequests.canReleaseHold}
                          busy={infoRequests.isReleasing}
                          onRelease={infoRequests.releaseHold}
                        />
                      )}
                      {hasShares && (r.shares ?? 0) > 0 && (
                        <div className="text-xs text-muted-foreground">
                          Share account: {r.shareDestination ?? (isStaff && !approved ? <ShareDest onSave={async (d) => { try { await setDest({ data: { lineId: r.lineId, destination: d } }); refresh(); } catch (e) { err(e); } }} /> : <Badge variant="destructive">Needed</Badge>)}
                        </div>
                      )}
                    </div>
                    {setDates && (
                      <div className="flex items-center gap-2 md:block">
                        <span className="text-xs text-muted-foreground md:hidden">Payment date</span>
                        <InlinePayoutDatePicker
                          lineId={r.lineId}
                          investorName={r.investor}
                          dates={b.payoutDates}
                          choice={r.payoutDateChoice}
                          paid={paid}
                          canEdit={q.data.canSetTiming}
                          onSaved={refresh}
                        />
                      </div>
                    )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {infoRow && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={infoRequests.isSending}
                          onClick={() => infoRequests.resend(r.lineId)}
                        >
                          {infoRow.requestedAt ? "Send again" : "Send email"}
                        </Button>
                      )}
                      {q.data.canEnterDetails && (
                        <EnterForInvestor
                          row={r}
                          fundId={q.data.offeringId}
                          cashOnly={b.kind === "cash"}
                          showRecordLink={mode === "client"}
                          dateConfig={{ setDates, dates: b.payoutDates, choice: r.payoutDateChoice, paid, canEdit: q.data.canSetTiming }}
                          onSaved={refresh}
                        />
                      )}
                      {workflow.renderRowActions(r.lineId)}
                      {canSeeBank && hasCash && r.cashCents > 0 && (
                        <BankInstructionsPanel
                          target={{ lineId: r.lineId }}
                          footer={(onboardingId) => onboardingId ? <div className="border-t pt-3"><ConfirmPayoutDetails onboardingId={onboardingId} hideFullView onConfirmed={refresh} /></div> : null}
                        />
                      )}
                      {isStaff && approved && (r.shares ?? 0) > 0 && r.shareTransfer !== "confirmed" && <>
                        <Button size="sm" variant="outline" onClick={async () => { try { await recordTransfer({ data: { lineId: r.lineId, event: "instructed" } }); refresh(); } catch (e) { err(e); } }}>Instructed</Button>
                        <Button size="sm" variant="outline" onClick={async () => { const ref = window.prompt("Custodian confirmation reference"); if (!ref) return; try { await recordTransfer({ data: { lineId: r.lineId, event: "confirmed", confirmationRef: ref } }); refresh(); } catch (e) { err(e); } }}>Confirmed</Button>
                      </>}
                    </div>
                  </li>
                );
              })}
              {filteredRows.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">No matching investors.</li>}
            </ul>
          </div>
          <p className="text-xs text-muted-foreground">Bank details can be entered by the investor or, for them, by the fund manager or Harmonious, and are confirmed before use. Cash payments count as paid only after the bank transfer is recorded, matched and posted.</p>
        </div>
        {workflow.exceptionsSection}
        {workflow.historyDialog}
      </CardContent>
    </Card>
  );
}

function ShareDest({ onSave }: { onSave: (d: string) => void }) {
  const [v, setV] = useState("");
  return <div className="flex gap-1"><Input className="h-8 w-40" value={v} onChange={(e) => setV(e.target.value)} placeholder="Brokerage acct" /><Button size="sm" variant="outline" onClick={() => onSave(v)}>Save</Button></div>;
}

function FeePaidFields({ paid, paidOn, onChange }: { paid: boolean; paidOn: string; onChange: (paid: boolean, paidOn: string) => void }) {
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-primary" checked={paid} onChange={(e) => onChange(e.target.checked, paidOn)} />
        Already paid by the fund
      </label>
      {paid && <div><Label>Date paid</Label><Input type="date" value={paidOn} onChange={(e) => onChange(true, e.target.value)} /></div>}
      {paid && <p className="text-xs text-muted-foreground">Recorded only. It isn't taken from investors' cash.</p>}
    </div>
  );
}

function SaleFields({ shares, price, onChange }: { shares: string; price: string; onChange: (shares: string, price: string) => void }) {
  const total = saleTotalCents(toCount(shares), toNum(price));
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-3">
        <div><Label>Shares sold</Label><Input inputMode="numeric" value={shares} onChange={(e) => onChange(e.target.value, price)} placeholder="Optional" /></div>
        <div><Label>Price per share (USD)</Label><Input inputMode="decimal" value={price} onChange={(e) => onChange(shares, e.target.value)} placeholder="Optional" /></div>
      </div>
      {total != null && <p className="text-xs text-muted-foreground">Sale total {usd(total)}. Shown for reference only; it doesn't change the cash to distribute.</p>}
    </div>
  );
}

function FeeEditor({ batchId, feeCents, paidOn, saleShareCount, salePricePerShare, showSale, onSaved }: { batchId: string; feeCents: number; paidOn: string | null; saleShareCount: number | null; salePricePerShare: number | null; showSale: boolean; onSaved: () => void }) {
  const save = useServerFn(updateDistributionFeeFn);
  const [fee, setFee] = useState((feeCents / 100).toFixed(2));
  const [paid, setPaid] = useState(Boolean(paidOn));
  const [date, setDate] = useState(paidOn ?? "");
  const [busy, setBusy] = useState(false);
  async function submit() {
    const c = toCents(fee);
    if (c == null) { toast.error("Enter the fee amount."); return; }
    setBusy(true);
    try {
      await save({ data: { batchId, feeCents: c, paidOn: paid ? (date || new Date().toISOString().slice(0, 10)) : null } });
      toast.success("Fee saved."); onSaved();
    } catch (e) { err(e); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-3 rounded-md border bg-muted/40 p-3">
    <p className="text-sm font-medium">Harmonious fee</p>
    <div className="grid gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-end">
      <div><Label>Harmonious fee (USD)</Label><Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} /></div>
      <FeePaidFields paid={paid} paidOn={date} onChange={(p, d) => { setPaid(p); setDate(d); }} />
      <Button size="sm" onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
    </div>
    </div>
  );
}

type EditLine = { key: string; kind: DeductionItem["kind"]; label: string; amount: string; include: boolean; paid: boolean; paidOn: string; note: string; payee?: string };
const dollars = (c: number) => (c / 100).toFixed(2);

function DeductionsSummary({ deductions }: { deductions: DeductionItem[] }) {
  return (
    <div className="rounded-md border p-3">
      <p className="mb-2 text-sm font-medium">Fees and deductions</p>
      <ul className="space-y-1 text-sm">{deductions.map((d, i) => (
        <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <span className="min-w-0">{d.label}<span className="block text-xs text-muted-foreground">{d.kind === "carry" ? (d.note ?? "To the general partner") : d.paidOn ? `Already paid ${d.paidOn}` : "Deducted before the split"}</span></span>
          <span className="shrink-0 tabular-nums">{usd(d.amountCents)}</span>
        </li>))}</ul>
    </div>
  );
}

function DeductionsEditor({ batchId, cashCents, deductions, feeCents, feePaidOn, saleShareCount, salePricePerShare, onSaved }: {
  batchId: string; cashCents: number; deductions: DeductionItem[]; feeCents: number; feePaidOn: string | null;
  saleShareCount: number | null; salePricePerShare: number | null; onSaved: () => void;
}) {
  const save = useServerFn(saveDistributionDeductionsFn);
  const find = (k: DeductionItem["kind"]) => deductions.find((d) => d.kind === k);
  const mk = (kind: DeductionItem["kind"], label: string, d: DeductionItem | undefined, fallback: number, include: boolean): EditLine => ({
    key: `${kind}-${Math.random()}`, kind, label: d?.label ?? label, amount: dollars(d?.amountCents ?? fallback), include: Boolean(d) || include,
    paid: Boolean(d?.paidOn), paidOn: d?.paidOn ?? "", note: d?.note ?? "", payee: d?.payee ?? "",
  });
  const hf = find("harmonious_fee");
  const [cash, setCash] = useState(dollars(cashCents));
  const [items, setItems] = useState<EditLine[]>(() => [
    { ...mk("harmonious_fee", "Harmonious distribution fee", hf, feeCents, true), paid: Boolean(hf?.paidOn ?? feePaidOn), paidOn: hf?.paidOn ?? feePaidOn ?? "" },
    mk("k1_fee", "K-1 preparation fee", find("k1_fee"), K1_FEE_CENTS, false),
    mk("legal", "Legal fees", find("legal"), 0, false),
    ...deductions.filter((d) => d.kind === "other").map((d) => mk("other", d.label, d, 0, true)),
  ]);
  const carry = find("carry");
  const [carryOverride, setCarryOverride] = useState(Boolean(carry?.note && !carry.note.includes("fund agreement") && !carry.note.includes("No carry terms")));
  const [carryAmt, setCarryAmt] = useState(dollars(carry?.amountCents ?? 0));
  const [carryReason, setCarryReason] = useState(carryOverride ? carry?.note ?? "" : "");
  const [busy, setBusy] = useState(false);
  const upd = (key: string, patch: Partial<EditLine>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const asItems = (): DeductionItem[] => items.filter((x) => x.include).map((x) => ({
    kind: x.kind, label: x.label, amountCents: toCents(x.amount) ?? 0,
    paidOn: x.paid ? (x.paidOn || new Date().toISOString().slice(0, 10)) : null, note: x.note || null, payee: x.paid ? x.payee || null : null,
  }));
  const cashC = toCents(cash) ?? 0;
  const preview = poolAfterDeductions(cashC, asItems());

  async function submit() {
    if (!cashC) { toast.error("Enter the cash available."); return; }
    if (carryOverride && !carryReason.trim()) { toast.error("Give a reason for changing the carry."); return; }
    const list = asItems();
    if (carryOverride) list.push({ kind: "carry", label: "Carried interest to the general partner", amountCents: toCents(carryAmt) ?? 0, paidOn: null, note: carryReason.trim() });
    setBusy(true);
    try {
      const r = await save({ data: { batchId, cashAvailableCents: cashC, items: list } });
      toast.success(`Saved. ${usd(r.toInvestorsCents)} to investors, ${usd(r.carryCents)} carry.`); onSaved();
    } catch (e) { err(e); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4 rounded-md border bg-muted/40 p-4">
      <div>
        <p className="text-sm font-semibold">Fees and deductions</p>
        <p className="text-xs text-muted-foreground">Already paid items are recorded only. Unpaid items come out of the cash before it's split.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label>Cash available (USD)</Label><Input inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} /></div>
      </div>
      <ul className="space-y-3">{items.map((x) => (
        <li key={x.key} className="space-y-2 rounded-md border bg-background p-3">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            {x.kind === "other"
              ? <Input aria-label="Description" value={x.label} onChange={(e) => upd(x.key, { label: e.target.value })} placeholder="e.g. California Franchise fee" />
              : <label className="flex min-w-0 items-center gap-2 text-sm font-medium">
                  {x.kind !== "harmonious_fee" && <input type="checkbox" className="h-4 w-4 accent-primary" checked={x.include} onChange={(e) => upd(x.key, { include: e.target.checked })} />}
                  <span className="truncate">{x.label}</span>
                </label>}
            {x.kind === "other" && <Button size="sm" variant="ghost" onClick={() => setItems((xs) => xs.filter((y) => y.key !== x.key))}>Remove</Button>}
          </div>
          {x.include && <div className="grid gap-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)] sm:items-start">
            <div><Label>Amount (USD)</Label><Input inputMode="decimal" value={x.amount} onChange={(e) => upd(x.key, { amount: e.target.value })} /></div>
            <FeePaidFields paid={x.paid} paidOn={x.paidOn} onChange={(paid, paidOn) => upd(x.key, { paid, paidOn })} />
          </div>}
          {x.include && x.paid && <div><Label>Paid to</Label><Input value={x.payee ?? ""} onChange={(e) => upd(x.key, { payee: e.target.value })} placeholder="e.g. Harmonious" /></div>}
          {x.include && x.kind === "harmonious_fee" && (toCents(x.amount) ?? 0) < CASH_DISTRIBUTION_FEE_CENTS && <p className="text-xs text-muted-foreground">Below the standard {usd(CASH_DISTRIBUTION_FEE_CENTS)}. Record the agreed fee; no separate fee approval is required.</p>}
        </li>))}
      </ul>
      <Button size="sm" variant="outline" onClick={() => setItems((xs) => [...xs, { key: `other-${Math.random()}`, kind: "other", label: "", amount: "", include: true, paid: false, paidOn: "", note: "" }])}>Add other fee</Button>
      <div className="space-y-2 rounded-md border bg-background p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 text-sm">
          <span className="min-w-0 font-medium">Carried interest to the general partner<span className="block text-xs font-normal text-muted-foreground">{carry?.note ?? "Worked out from the fund agreement when you save"}</span></span>
          <span className="shrink-0 tabular-nums">{usd(carry?.amountCents ?? 0)}</span>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={carryOverride} onChange={(e) => setCarryOverride(e.target.checked)} />Change the carry amount</label>
        {carryOverride && <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Carry (USD)</Label><Input inputMode="decimal" value={carryAmt} onChange={(e) => setCarryAmt(e.target.value)} /></div>
          <div><Label>Reason</Label><Input value={carryReason} onChange={(e) => setCarryReason(e.target.value)} /></div>
        </div>}
      </div>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm">
        <dt>Cash available</dt><dd className="text-right tabular-nums">{usd(cashC)}</dd>
        <dt>Unpaid fees deducted</dt><dd className="text-right tabular-nums">−{usd(preview.unpaidCents)}</dd>
        <dt className="font-semibold">Split among investors, before any carry</dt><dd className="text-right font-semibold tabular-nums">{usd(preview.poolCents)}</dd>
      </dl>
      <Button onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save and recalculate"}</Button>
    </div>
  );
}

/** Builds the branded PDF ahead of the click so iPhone/Safari keep the tap and actually save the file. */
function usePreparedFile(build: () => Promise<{ blob: Blob; filename: string }>, key: string) {
  const [file, setFile] = useState<{ blob: Blob; filename: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFile(null); setFailed(false);
    build().then((f) => { if (live) setFile(f); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { file, failed };
}

function SheetPdfButton({ b, rows, hasCash, hasShares, deductions, extra }: { b: any; rows: any[]; hasCash: boolean; hasShares: boolean; deductions: any[]; extra: SheetExtra }) {
  const { file, failed } = usePreparedFile(() => buildDistributionSheetPdf(b, rows, { hasCash, hasShares }, deductions, extra), JSON.stringify([b, rows, hasCash, hasShares, deductions, extra]));
  return (
    <Button size="sm" disabled={!file} onClick={() => { if (file) void deliverFile(file.blob, file.filename).catch(err); }}>
      {failed ? "PDF could not be prepared" : file ? "Download distribution sheet (PDF)" : "Preparing PDF…"}
    </Button>
  );
}

function StatementsButton({ b, rows, deductions, extra }: { b: any; rows: any[]; deductions: any[]; extra: SheetExtra }) {
  const { file, failed } = usePreparedFile(() => buildInvestorStatementsZip(b, rows, deductions, extra), JSON.stringify([b, rows, deductions, extra]));
  return (
    <Button size="sm" variant="outline" disabled={!file} onClick={() => { if (file) void deliverFile(file.blob, file.filename).catch(err); }}>
      {failed ? "Statements could not be prepared" : file ? `Investor statements (${rows.length})` : "Preparing statements…"}
    </Button>
  );
}

/** Sale behind the distribution: any two of shares, price and proceeds fill in the third. Record only. */
function SaleDetailsBox({ b, editable, batchId, onSaved }: { b: any; editable: boolean; batchId: string; onSaved: () => void }) {
  const save = useServerFn(saveDistributionSaleDetailsFn);
  const [v, setV] = useState({
    shares: b.saleShareCount ? String(b.saleShareCount) : "", price: b.salePricePerShare ? String(b.salePricePerShare) : "",
    proceeds: b.saleProceedsCents ? (b.saleProceedsCents / 100).toFixed(2) : "", company: b.saleCompany ?? "", shareClass: b.saleShareClass ?? "",
    saleDate: b.saleDate ?? "", buyer: b.saleBuyer ?? "",
    opening: b.openingBalanceCents != null ? (b.openingBalanceCents / 100).toFixed(2) : "", bank: b.bankBalanceCents != null ? (b.bankBalanceCents / 100).toFixed(2) : "", bankOn: b.bankBalanceOn ?? "",
  });
  const [busy, setBusy] = useState(false);
  const calc = completeSaleFigures({ shares: toCount(v.shares), price: toNum(v.price), proceedsCents: toCents(v.proceeds) });
  const hasAny = b.saleShareCount || b.saleProceedsCents || b.saleCompany;
  if (!editable) {
    if (!hasAny) return null;
    return (
      <div className="rounded-md border p-3 text-sm">
        <p className="mb-1 font-medium">Sale details</p>
        <p className="text-muted-foreground">{[b.saleCompany, b.saleShareClass, b.saleShareCount ? `${b.saleShareCount.toLocaleString()} shares` : null, b.salePricePerShare ? `${perShare(b.salePricePerShare)} per share` : null, b.saleProceedsCents ? `${usd(b.saleProceedsCents)} proceeds` : null, b.saleDate ? `sold ${b.saleDate}` : null, b.saleBuyer ? `to ${b.saleBuyer}` : null].filter(Boolean).join(" · ")}</p>
      </div>
    );
  }
  async function submit() {
    setBusy(true);
    try {
      await save({ data: { batchId, shares: toCount(v.shares), pricePerShare: toNum(v.price), proceedsCents: toCents(v.proceeds), company: v.company || null, shareClass: v.shareClass || null, saleDate: v.saleDate || null, buyer: v.buyer || null, openingBalanceCents: v.opening === "" ? null : toCents(v.opening) ?? null, bankBalanceCents: v.bank === "" ? null : toCents(v.bank) ?? null, bankBalanceOn: v.bankOn || null } });
      toast.success("Sale details saved."); onSaved();
    } catch (e) { err(e); } finally { setBusy(false); }
  }
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="space-y-3 rounded-md border bg-muted/40 p-3">
      <p className="text-sm font-medium">Sale details</p>
      <p className="text-xs text-muted-foreground">Fill in any two of shares, price and proceeds and the third is worked out. Use the amount the sale wire brought in, not the account balance. Record only; it doesn't change the cash to distribute.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><Label>Shares sold</Label><Input inputMode="numeric" value={v.shares} onChange={set("shares")} placeholder={calc.derived === "shares" && calc.shares ? calc.shares.toLocaleString() : "Optional"} /></div>
        <div><Label>Price per share (USD)</Label><Input inputMode="decimal" value={v.price} onChange={set("price")} placeholder={calc.derived === "price" && calc.price ? String(calc.price) : "Optional"} /></div>
        <div><Label>Sale proceeds received (USD)</Label><Input inputMode="decimal" value={v.proceeds} onChange={set("proceeds")} placeholder={calc.derived === "proceeds" && calc.proceedsCents ? dollars(calc.proceedsCents) : "Optional"} /></div>
      </div>
      {calc.derived && <p className="text-xs text-muted-foreground">Worked out: {calc.derived === "price" ? `${perShare(calc.price!)} per share` : calc.derived === "shares" ? `${calc.shares!.toLocaleString()} shares` : `${usd(calc.proceedsCents)} proceeds`}.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label>Company</Label><Input value={v.company} onChange={set("company")} placeholder="e.g. Rumpl, Inc." /></div>
        <div><Label>Share class</Label><Input value={v.shareClass} onChange={set("shareClass")} placeholder="e.g. Series A Preferred" /></div>
        <div><Label>Sale date</Label><Input type="date" value={v.saleDate} onChange={set("saleDate")} /></div>
        <div><Label>Buyer</Label><Input value={v.buyer} onChange={set("buyer")} placeholder="Optional" /></div>
      </div>
      <p className="text-xs text-muted-foreground">Bank check: the sheet compares the balance before the sale wire, plus proceeds, minus fees paid from the account, with the bank balance.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><Label>Balance before the sale wire (USD)</Label><Input inputMode="decimal" value={v.opening} onChange={set("opening")} placeholder="Optional" /></div>
        <div><Label>Current bank balance (USD)</Label><Input inputMode="decimal" value={v.bank} onChange={set("bank")} placeholder="Optional" /></div>
        <div><Label>Balance as of</Label><Input type="date" value={v.bankOn} onChange={set("bankOn")} /></div>
      </div>
      <Button size="sm" onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save sale details"}</Button>
    </div>
  );
}
