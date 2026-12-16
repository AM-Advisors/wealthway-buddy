import { invalidateFund } from "@/lib/fund-query-keys";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FundPaymentDialog, PaymentSummary, useFundPayment } from "@/components/fund-payment-checkout";
import { BOOKS_REPORT_KEYS, REPORT_FIELDS, computeNav, type ReportInputs, type ReportSource } from "@/lib/fund-report-model";
import type { BooksWarning } from "@/lib/fund-ledger-model";
import { BooksStatus } from "./books-status";
import { decideReportFn, fundReportsFn, setReportFrequencyFn, submitReportFiguresFn } from "@/lib/fund-reports.functions";
import { fmtDate, toCents, usd } from "./shared";
import { booksFiguresFn } from "@/lib/fund-books.functions";

const KIND_LABEL = { nav: "NAV report", financial_review: "Financial review" } as const;
const KEY = { nav: "nav_reporting", financial_review: "financial_review" } as const;

function lastPeriod(freq: "monthly" | "quarterly") {
  const now = new Date();
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  const endMonth = freq === "monthly" ? m - 1 : Math.floor(m / 3) * 3 - 1;
  const start = new Date(Date.UTC(y, freq === "monthly" ? endMonth : endMonth - 2, 1));
  const end = new Date(Date.UTC(y, endMonth + 1, 0));
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

const fromBooks = (key: string) => (BOOKS_REPORT_KEYS as readonly string[]).includes(key);
const ASSET_KEYS = ["investments_fv", "investments_cost"];
const SOURCE_LABEL = { books: "From the books", adjusted: "Adjusted", entered: "Entered" } as const;

export function AutomatedReports({ fundId, fundName, onOpenLedger, onPeriod }: { fundId: string; fundName: string; onOpenLedger?: () => void; onPeriod?: (period: { start: string; end: string }) => void }) {
  const qc = useQueryClient();
  const load = useServerFn(fundReportsFn);
  const q = useQuery({ queryKey: ["fund-reports", fundId], queryFn: () => load({ data: { fundId } }) });
  const setFreq = useServerFn(setReportFrequencyFn);
  const submit = useServerFn(submitReportFiguresFn);
  const decide = useServerFn(decideReportFn);
  const books = useServerFn(booksFiguresFn);
  const freq = q.data?.frequency ?? "quarterly";
  const staff = !!q.data?.staff;
  const [kind, setKind] = useState<"nav" | "financial_review">("nav");
  const [period, setPeriod] = useState<{ start: string; end: string } | null>(null);
  const p = period ?? lastPeriod(freq);
  const validPeriod = p.start <= p.end;
  useEffect(() => { if (validPeriod) onPeriod?.({ start: p.start, end: p.end }); }, [p.start, p.end]);
  // The figures are read from the books for the chosen period. Typing is only needed to adjust one.
  const bq = useQuery({ queryKey: ["fund-books-figures", fundId, p.start, p.end], queryFn: () => books({ data: { fundId, start: p.start, end: p.end, taxYear: Number(p.end.slice(0, 4)) } }), enabled: validPeriod });
  const booksNav = (bq.data?.nav ?? {}) as Record<string, number>;
  const [vals, setVals] = useState<Record<string, string>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const [units, setUnits] = useState("");
  const [notes, setNotes] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const figures = useMemo(() => REPORT_FIELDS.map((f) => {
    const typed = vals[f.key] === undefined ? null : toCents(vals[f.key] ?? "");
    const booksCents = fromBooks(f.key) ? booksNav[f.key] ?? 0 : null;
    const cents = typed ?? booksCents ?? 0;
    const source: keyof typeof SOURCE_LABEL | null = booksCents != null ? (cents === booksCents ? "books" : "adjusted") : cents !== 0 ? "entered" : null;
    return { ...f, cents, booksCents, source, invalid: vals[f.key] !== undefined && vals[f.key]!.trim() !== "" && typed == null };
  }), [vals, bq.data]);
  const inputs: ReportInputs = useMemo(() => {
    const o: any = { notes: notes || undefined, units: units ? Number(units) : null };
    for (const f of figures) o[f.key] = f.cents;
    return o;
  }, [figures, units, notes]);
  const prior = (q.data?.drafts ?? []).find((d: any) => d.status === "approved" && d.period_end < p.start)?.computed?.navCents ?? null;
  const preview = computeNav(inputs, prior);
  const target = { kind: "service_request" as const, answers: { offering_id: fundId }, serviceKeys: [KEY[kind]] };
  const quote = useFundPayment(q.data && !staff ? target : null);
  const total = quote.data?.totalCents ?? 0;
  const refresh = () => { void invalidateFund(qc, fundId); };
  const adjusted = figures.filter((f) => f.source === "adjusted");
  const missingNote = adjusted.find((f) => (why[f.key] ?? "").trim().length < 5);
  const ready = validPeriod && !!bq.data && !figures.some((f) => f.invalid) && !missingNote && (Boolean(bq.data.entryCount) || figures.some((f) => f.cents !== 0));

  const send = useMutation({
    mutationFn: (paymentId?: string) => submit({ data: { fundId, kind, periodStart: p.start, periodEnd: p.end, inputs: inputs as any, paymentId: paymentId ?? null, adjustmentNotes: Object.fromEntries(adjusted.map((f) => [f.key, (why[f.key] ?? "").trim()])) } }),
    onSuccess: () => { toast.success("Draft built and sent to Harmonious for approval."); setVals({}); setWhy({}); setNotes(""); setPayOpen(false); refresh(); },
    onError: (e: Error) => { toast.error(e.message); void bq.refetch(); },
  });
  const dm = useMutation({
    mutationFn: (a: { id: string; approve: boolean; note?: string | undefined }) => decide({ data: a }),
    onSuccess: () => { toast.success("Saved"); refresh(); }, onError: (e: Error) => toast.error(e.message),
  });
  const fm = useMutation({ mutationFn: (f: "monthly" | "quarterly") => setFreq({ data: { fundId, frequency: f } }), onSuccess: () => { setPeriod(null); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  const changePeriod = (next: { start: string; end: string }) => { setPeriod(next); setVals({}); setWhy({}); };
  const sourceLink = (key: string) => ASSET_KEYS.includes(key)
    ? (staff ? <Link to="/ops/fund/$fundId" params={{ fundId }} search={{ tab: "assets" }} resetScroll={false} className="underline">Open assets</Link> : <Link to="/client/funds/$fundId" params={{ fundId }} search={{ tab: "assets" }} resetScroll={false} className="underline">Open assets</Link>)
    : onOpenLedger ? <button type="button" className="underline" onClick={onOpenLedger}>Open general ledger</button> : null;

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-base">NAV report and financial review</CardTitle>
          <CardDescription>The figures come from the fund's books for the period you choose. Harmonious reviews and approves each draft before it's final.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Label className="text-xs">Frequency</Label>
          <Select value={freq} onValueChange={(v) => fm.mutate(v as any)}>
            <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="monthly">Monthly</SelectItem><SelectItem value="quarterly">Quarterly</SelectItem></SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label>Report</Label>
            <Select value={kind} onValueChange={(v) => setKind(v as any)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="nav">NAV report</SelectItem><SelectItem value="financial_review">Financial review</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label htmlFor="rep-start">Period start</Label><Input id="rep-start" type="date" value={p.start} onChange={(e) => changePeriod({ ...p, start: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="rep-end">Period end</Label><Input id="rep-end" type="date" value={p.end} onChange={(e) => changePeriod({ ...p, end: e.target.value })} /></div>
        </div>
        {!validPeriod ? <p role="alert" className="text-sm text-destructive">The period end must be on or after the start.</p>
          : bq.isLoading ? <p className="text-sm text-muted-foreground">Reading the books for this period…</p>
          : bq.error || !bq.data ? <div role="alert" className="space-y-2 text-sm"><p className="text-destructive">The books couldn't be read. Please try again.</p><Button size="sm" variant="outline" onClick={() => void bq.refetch()}>Retry</Button></div> : (
          <>
            <BooksStatus fundId={fundId} staff={staff} warnings={bq.data.status as BooksWarning[]} />
            {!bq.data.entryCount ? <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">The books have no entries, assets or liabilities yet, so every figure is zero. Add entries in Bookkeeping first.</p> : null}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {figures.map((f) => (
                <div key={f.key} className="space-y-1">
                  <Label htmlFor={`rep-${f.key}`}>{f.label} ($)</Label>
                  <Input id={`rep-${f.key}`} inputMode="decimal" aria-invalid={f.invalid} value={vals[f.key] ?? (f.booksCents != null ? (f.booksCents / 100).toFixed(2) : "")} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} placeholder="0" />
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {f.source ? <Badge variant={f.source === "adjusted" ? "destructive" : f.source === "books" ? "secondary" : "outline"}>{SOURCE_LABEL[f.source]}</Badge> : <span>Not in the books. Enter it if the fund has any.</span>}
                    {f.booksCents != null ? sourceLink(f.key) : null}
                  </p>
                  {f.invalid ? <p role="alert" className="text-xs text-destructive">Enter an amount, such as 1250.00.</p> : null}
                  {f.source === "adjusted" ? (
                    <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
                      <p>The books show {usd(f.booksCents ?? 0)}.</p>
                      <Label htmlFor={`rep-why-${f.key}`} className="text-xs">Why is it different?</Label>
                      <Input id={`rep-why-${f.key}`} value={why[f.key] ?? ""} maxLength={500} onChange={(e) => setWhy({ ...why, [f.key]: e.target.value })} />
                      <Button size="sm" variant="ghost" onClick={() => { const next = { ...vals }; delete next[f.key]; setVals(next); }}>Use the books figure</Button>
                    </div>
                  ) : null}
                </div>
              ))}
              <div className="space-y-1"><Label htmlFor="rep-units">Units outstanding (optional)</Label><Input id="rep-units" inputMode="decimal" value={units} onChange={(e) => setUnits(e.target.value)} /></div>
            </div>
          </>
        )}
        <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="Notes for Harmonious (valuation sources, unusual items)" />
        <div className="grid gap-3 rounded-lg border bg-muted/40 p-3 text-sm sm:grid-cols-4">
          <div><p className="text-xs text-muted-foreground">Gross assets</p><p className="font-semibold">{usd(preview.grossAssetsCents)}</p></div>
          <div><p className="text-xs text-muted-foreground">NAV</p><p className="font-semibold">{usd(preview.navCents)}</p></div>
          <div><p className="text-xs text-muted-foreground">NAV per unit</p><p className="font-semibold">{preview.navPerUnitCents == null ? "-" : usd(preview.navPerUnitCents)}</p></div>
          <div><p className="text-xs text-muted-foreground">Change vs prior</p><p className="font-semibold">{preview.changePct == null ? "-" : `${preview.changePct}%`}</p></div>
        </div>
        {!staff && quote.data && <PaymentSummary items={quote.data.items} total={total} />}
        {missingNote ? <p className="text-sm text-muted-foreground">Add a note for {missingNote.label.toLowerCase()}, or use the books figure, before building.</p> : null}
        <Button disabled={!ready || send.isPending} onClick={() => (!staff && total > 0 ? setPayOpen(true) : send.mutate(undefined))}>
          {!staff && total > 0 ? `Pay and build ${KIND_LABEL[kind]}` : `Build ${KIND_LABEL[kind]}`}
        </Button>

        <div className="space-y-2">
          <h4 className="text-sm font-medium">Reports</h4>
          {!q.data?.drafts?.length ? <p className="text-sm text-muted-foreground">No reports built yet.</p> : (
            <div className="divide-y rounded-md border">
              {q.data.drafts.map((r: any) => <DraftRow key={r.id} r={r} staff={staff} onDecide={(approve, note) => dm.mutate({ id: r.id, approve, note })} />)}
            </div>
          )}
        </div>
      </CardContent>
      {payOpen && <FundPaymentDialog open={payOpen} onOpenChange={setPayOpen} target={target} onPaid={(id) => send.mutate(id)} />}
      <span className="sr-only">{fundName}</span>
    </Card>
  );
}

function DraftRow({ r, staff, onDecide }: { r: any; staff: boolean; onDecide: (approve: boolean, note?: string) => void }) {
  const [note, setNote] = useState("");
  const c = r.computed ?? {};
  const changed = Object.entries((r.inputs?.sources ?? {}) as Record<string, ReportSource>).filter(([, src]) => src.source !== "books");
  return (
    <div className="space-y-2 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{KIND_LABEL[r.kind as keyof typeof KIND_LABEL]} · {fmtDate(r.period_start)} to {fmtDate(r.period_end)}</p>
        <Badge variant={r.status === "approved" ? "default" : r.status === "returned" ? "destructive" : "secondary"}>
          {r.status === "submitted" ? "Draft: Harmonious reviewing" : r.status === "approved" ? "Approved" : "Returned"}
        </Badge>
      </div>
      <p className="text-muted-foreground">NAV {usd(c.navCents)}{c.navPerUnitCents != null ? ` · ${usd(c.navPerUnitCents)} per unit` : ""}{c.changePct != null ? ` · ${c.changePct}% vs prior` : ""}{c.expenseRatioPct != null ? ` · expenses ${c.expenseRatioPct}% of NAV` : ""}</p>
      {Array.isArray(c.flags) && c.flags.length > 0 && <ul className="list-disc pl-5 text-xs">{c.flags.map((f: string) => <li key={f}>{f}</li>)}</ul>}
      {r.inputs?.books_read_at ? <p className="text-xs text-muted-foreground">Figures read from the books on {new Date(r.inputs.books_read_at).toLocaleString()}. Later changes to the books do not change this report.</p> : <p className="text-xs text-muted-foreground">Figures were entered by hand.</p>}
      {changed.length > 0 && (
        <ul className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
          {changed.map(([key, src]) => <li key={key}><span className="font-medium">{REPORT_FIELDS.find((f) => f.key === key)?.label ?? key}</span>: {src.source === "adjusted" ? `books ${usd(src.booksCents ?? 0)}, adjusted to ${usd(src.valueCents)}` : `entered ${usd(src.valueCents)}, not in the books`}{src.note ? `. Note: ${src.note}` : ""}</li>)}
        </ul>
      )}
      {Array.isArray(r.inputs?.books_status) && r.inputs.books_status.length > 0 && <ul className="list-disc pl-5 text-xs text-muted-foreground">{r.inputs.books_status.map((w: string) => <li key={w}>Books at the time: {w}</li>)}</ul>}
      {r.decision_note && <p className="text-xs text-muted-foreground">Harmonious: {r.decision_note}</p>}
      {staff && r.status === "submitted" && (
        <div className="flex flex-wrap items-center gap-2">
          <Input className="max-w-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Review note (required to return)" />
          <Button size="sm" onClick={() => onDecide(true, note)}>Approve</Button>
          <Button size="sm" variant="outline" onClick={() => onDecide(false, note)}>Return</Button>
        </div>
      )}
    </div>
  );
}
