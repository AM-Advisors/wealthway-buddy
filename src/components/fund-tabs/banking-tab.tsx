import { invalidateFund } from "@/lib/fund-query-keys";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { WireFromBankForm } from "@/components/wire-from-bank-form";
import { LEDGER_CATEGORIES } from "@/lib/fund-doc-templates";
import { addLedgerEntryFn, fundBooksFn, voidLedgerEntryFn } from "@/lib/fund-tabs.functions";
import { normalizeBankActivityView, type BankActivityView } from "@/lib/bank-activity-model";
import { Transactions } from "./bank-activity";

export { Transactions };
import { fmtDate, toCents, usd } from "./shared";
import { StatementUpload } from "./statement-upload";
import { ManualTransactionForm } from "./manual-books-entry";
import { BookEntrySource, MoneyScreenLink } from "./book-entry-source";
import { linesWaitingForBooks } from "@/lib/books-links";


/** The fund's banking home: how to share the account, the statements and transactions on it, and the receiving details. */
export function BankingTab({ fundId, staff = false }: { fundId: string; staff?: boolean }) {
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Bank account</CardTitle>
          <CardDescription>The fund's bank details and whether it takes wire, ACH or both. Once saved, investors see them on capital calls.</CardDescription>
        </CardHeader>
        <CardContent><WireFromBankForm fundId={fundId} allowPrefill={false} /></CardContent>
      </Card>
    </div>
  );
}

/** Statements and transactions live under Banking, beside the account they came from. Records only. */
function useBooks(fundId: string) {
  const load = useServerFn(fundBooksFn);
  return useQuery({ queryKey: ["fund-books", fundId], queryFn: () => load({ data: { fundId } }) });
}

function booksProblem(q: { error: unknown }) {
  return <p className="text-sm text-destructive">{(q.error as Error)?.message ?? "Couldn't load the fund's bank records."}</p>;
}

export function BankStatementsSection({ fundId }: { fundId: string; staff?: boolean }) {
  const q = useBooks(fundId);
  const d = q.data as any;
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading bank statements…</p>;
  if (q.error || !d) return booksProblem(q);
  // Staff and the fund's managers both load and confirm statements; read-only people never reach this screen.
  return <StatementUpload fundId={fundId} investors={d.investors ?? []} canEnter />;
}

export function BankTransactionsSection({ fundId, staff, readOnly = false }: { fundId: string; staff: boolean; readOnly?: boolean }) {
  const q = useBooks(fundId);
  // Sorting and filters live in the page address, so a refresh or a shared link keeps the same view.
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const navigate = useNavigate();
  const view = normalizeBankActivityView({ query: search["bankQuery"], show: search["bankShow"], flow: search["bankFlow"], category: search["bankCategory"], sort: search["bankSort"], direction: search["bankDirection"] });
  const setView = (next: BankActivityView) => {
    void navigate({ to: ".", replace: true, resetScroll: false, search: (previous) => ({
      ...previous,
      bankQuery: next.query || undefined, bankShow: next.show === "all" ? undefined : next.show, bankFlow: next.flow === "all" ? undefined : next.flow,
      bankCategory: next.category === "all" ? undefined : next.category, bankSort: next.sort === "posted_on" ? undefined : next.sort, bankDirection: next.direction === "desc" ? undefined : next.direction,
    }) });
  };
  // A link from the books names one bank line to open; closing it clears the link.
  const focusId = typeof search["bankLine"] === "string" ? search["bankLine"] : null;
  const clearFocus = () => { void navigate({ to: ".", replace: true, resetScroll: false, search: (previous) => ({ ...previous, bankLine: undefined }) }); };
  const d = q.data as any;
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading bank transactions…</p>;
  if (q.error || !d) return booksProblem(q);
  return (
    <div className="space-y-5">
      <Transactions fundId={fundId} d={d} readOnly={readOnly} staff={staff} canCount={d.canCountFunding === true} view={view} onViewChange={setView} focusId={focusId} onFocusDone={clearFocus} />
      <RepeatCosts d={d} />
      {!readOnly && <ManualTransactionForm fundId={fundId} investors={d.investors ?? []} vendors={d.vendors ?? []} assets={d.assets ?? []} managers={d.managers ?? []} />}
    </div>
  );
}

/** Repeat costs found in the bank records: same payee paid more than once. Read-only; nothing is paid or posted. */
function RepeatCosts({ d }: { d: any }) {
  const list = (d.repeatCosts ?? []) as any[];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Repeat costs</CardTitle>
        <CardDescription>Payments that show up more than once, such as wire fees, Harmonious fees or insurance, with how often they come and when the next one is likely. This is an estimate from past bank activity; nothing is paid or booked automatically.</CardDescription>
      </CardHeader>
      <CardContent>
        {list.length === 0 ? <p className="text-sm text-muted-foreground">No repeat payments found yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">Paid to</th><th>Category</th><th>How often</th><th className="text-right">Times</th><th className="text-right">Usual amount</th><th className="text-right">Total</th><th>Last paid</th><th>Next likely</th></tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.payee + r.lastDate} className="border-t">
                    <td className="py-2">{r.payee}</td>
                    <td>{r.category ?? <span className="text-muted-foreground">Not set</span>}</td>
                    <td>{r.cadence === "Irregular" ? "No set pattern" : r.cadence}</td>
                    <td className="text-right">{r.count}</td>
                    <td className="text-right">{usd(r.typicalCents)}</td>
                    <td className="text-right">{usd(r.totalCents)}</td>
                    <td className="whitespace-nowrap">{fmtDate(r.lastDate)}</td>
                    <td className="whitespace-nowrap">{r.nextExpected ? fmtDate(r.nextExpected) : "·"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function Ledger({ fundId, d, readOnly = false }: { fundId: string; d: any; readOnly?: boolean }) {
  const qc = useQueryClient();
  const add = useServerFn(addLedgerEntryFn);
  const voidFn = useServerFn(voidLedgerEntryFn);
  const [f, setF] = useState({ date: new Date().toISOString().slice(0, 10), description: "", category: LEDGER_CATEGORIES[0] as string, direction: "out" as "in" | "out", amount: "" });
  const refresh = () => { void invalidateFund(qc, fundId); };
  const m = useMutation({
    mutationFn: () => { const c = toCents(f.amount); if (!c) throw new Error("Enter an amount."); return add({ data: { fundId, entryDate: f.date, description: f.description, category: f.category, direction: f.direction, amountCents: c, bankTransactionId: null } }); },
    onSuccess: () => { toast.success("Entry added"); setF({ ...f, description: "", amount: "" }); refresh(); }, onError: (e: Error) => toast.error(e.message),
  });
  const vm = useMutation({ mutationFn: (v: { id: string; reason: string }) => voidFn({ data: { fundId, ...v } }), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });
  const r = d.report;
  const waiting = linesWaitingForBooks((d.transactions ?? []) as { books?: { category?: string | null } | null }[]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Bookkeeping</CardTitle>
        <CardDescription>{readOnly ? "Recorded income and expenses. Earlier entries and corrections remain visible." : "Record income and expenses. Entries are never edited; void and re-enter to correct one."}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          {[["Income", r.income], ["Expenses", r.expense], ["Net", r.net]].map(([l, v]) => (
            <div key={l} className="rounded-md border p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="text-lg font-semibold">{usd(v as number)}</p></div>
          ))}
        </div>
        {!readOnly && waiting > 0 && <p role="status" className="rounded-md border bg-muted/40 p-3 text-sm">{waiting} bank {waiting === 1 ? "line has" : "lines have"} no category yet, so {waiting === 1 ? "it is" : "they are"} not in the books. <MoneyScreenLink fundId={fundId} tab="transactions">Open Bank activity</MoneyScreenLink> or <MoneyScreenLink fundId={fundId} tab="statements">Statement review</MoneyScreenLink> to finish {waiting === 1 ? "it" : "them"}.</p>}
        {r.byCategory.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Category</th><th className="text-right">In</th><th className="text-right">Out</th></tr></thead>
            <tbody>{r.byCategory.map((c: any) => <tr key={c.category} className="border-t"><td className="py-1">{c.category}</td><td className="text-right">{usd(c.inCents)}</td><td className="text-right">{usd(c.outCents)}</td></tr>)}</tbody>
          </table>
        )}
        {!readOnly && <div className="grid gap-2 rounded-md border p-3 sm:grid-cols-6">
          <div className="space-y-1"><Label>Date</Label><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Description</Label><Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <div className="space-y-1"><Label>Category</Label>
            <Select value={f.category} onValueChange={(v) => setF({ ...f, category: v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{LEDGER_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="space-y-1"><Label>In / out</Label>
            <Select value={f.direction} onValueChange={(v) => setF({ ...f, direction: v as "in" | "out" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="in">Income</SelectItem><SelectItem value="out">Expense</SelectItem></SelectContent></Select>
          </div>
          <div className="space-y-1"><Label>Amount ($)</Label><Input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
          <div className="sm:col-span-6"><Button size="sm" disabled={m.isPending || f.description.trim().length < 2} onClick={() => m.mutate()}>Add entry</Button></div>
        </div>}
        {d.entries.length > 0 && (
          <div className="divide-y rounded-md border">
            {d.entries.map((e: any) => (
              <div key={e.id} className={`flex flex-wrap items-center justify-between gap-2 p-2 text-sm ${e.voided_at ? "opacity-60" : ""}`}>
                <span className="min-w-0"><span className="block break-words">{fmtDate(e.entry_date)} · {e.description} <span className="text-xs text-muted-foreground">({e.category})</span></span><span className="block text-xs">{/* Where this entry came from: the same record Bank activity and Statement review show. */}<BookEntrySource fundId={fundId} bankTransactionId={e.bank_transaction_id ?? null} link={e.bank_transaction_id ? d.entryLinks?.[e.bank_transaction_id] : null} plain={readOnly} /></span></span>
                <span className="flex items-center gap-2">
                  {e.direction === "out" ? "-" : "+"}{usd(Number(e.amount_cents))}
                  {e.voided_at ? <Badge variant="outline">Voided</Badge> : !readOnly ? <Button size="sm" variant="ghost" onClick={() => { const reason = prompt("Why are you voiding this entry?"); if (reason && reason.trim().length >= 3) vm.mutate({ id: e.id, reason }); }}>Void</Button> : null}
                </span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
