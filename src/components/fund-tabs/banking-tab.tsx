import { invalidateFund } from "@/lib/fund-query-keys";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BankFeedPanel } from "@/components/bank-feed-panel";
import { WireFromBankForm } from "@/components/wire-from-bank-form";
import { LEDGER_CATEGORIES } from "@/lib/fund-doc-templates";
import { STATEMENT_CATEGORIES, ruleCategory } from "@/lib/fund-books-model";
import { addLedgerEntryFn, categorizeTransactionFn, fundBooksFn, tagTransactionFn, voidLedgerEntryFn } from "@/lib/fund-tabs.functions";
import { fmtDate, toCents, usd } from "./shared";
import { StatementUpload } from "./statement-upload";
import { ManualTransactionForm } from "./manual-books-entry";
import { FundBankingReview } from "@/components/fund-setup-phase3";
import { CapitalCallsCard } from "./capital-calls-card";

const NONE = "__none";

/** The fund's banking home: how to share the account, the statements and transactions on it, and the receiving details. */
export function BankingTab({ fundId, staff = false }: { fundId: string; staff?: boolean }) {
  const [mode, setMode] = useState<"upload" | "connect">("upload");
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">How do you want to share banking?</CardTitle>
          <CardDescription>Connecting the bank is optional. You can instead upload the wire instructions and bank statements.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button size="sm" variant={mode === "upload" ? "default" : "outline"} onClick={() => setMode("upload")}>Upload documents (no bank connection)</Button>
          <Button size="sm" variant={mode === "connect" ? "default" : "outline"} onClick={() => setMode("connect")}>Connect bank</Button>
        </CardContent>
      </Card>
      {mode === "connect" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Connect your bank</CardTitle>
            <CardDescription>Connect the fund's bank account through our secure connection. This is read-only: no money can be moved from here.</CardDescription>
          </CardHeader>
          <CardContent><BankFeedPanel fundId={fundId} /></CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Wire instructions</CardTitle>
          <CardDescription>{mode === "connect" ? "Pre-filled from the connected bank, or" : "Upload the bank's wire instructions letter, or"} enter them by hand. Investors only see these after Harmonious verifies them.</CardDescription>
        </CardHeader>
        <CardContent><WireFromBankForm fundId={fundId} allowPrefill={mode === "connect"} /></CardContent>
      </Card>
      <FundBankingReview offeringId={fundId} />
      <CapitalCallsCard fundId={fundId} staff={staff} />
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

export function BankStatementsSection({ fundId, staff }: { fundId: string; staff: boolean }) {
  const q = useBooks(fundId);
  const d = q.data as any;
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading bank statements…</p>;
  if (q.error || !d) return booksProblem(q);
  return <StatementUpload fundId={fundId} investors={d.investors ?? []} canEnter={staff} />;
}

export function BankTransactionsSection({ fundId, staff }: { fundId: string; staff: boolean }) {
  const q = useBooks(fundId);
  const d = q.data as any;
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading bank transactions…</p>;
  if (q.error || !d) return booksProblem(q);
  return (
    <div className="space-y-5">
      <Transactions fundId={fundId} d={d} />
      <RepeatCosts d={d} />
      {staff && <ManualTransactionForm fundId={fundId} investors={d.investors ?? []} />}
    </div>
  );
}

export function Transactions({ fundId, d }: { fundId: string; d: any }) {
  const qc = useQueryClient();
  const [show, setShow] = useState<"all" | "unmatched" | "investor" | "asset" | "uncategorized">("all");
  const [cat, setCat] = useState<string>("all");
  const rows = (d.transactions as any[]).filter((t) => show === "all" ? true : show === "uncategorized" ? !t.books : show === "unmatched" ? !t.tag?.onboarding_id && !t.tag?.asset_label && !t.matched_invoice_id && !t.matched_application_id && !t.books : show === "investor" ? !!t.tag?.onboarding_id : !!t.tag?.asset_label)
    .filter((t) => cat === "all" || t.books?.category === cat);
  const used = [...new Set((d.transactions as any[]).map((t) => t.books?.category).filter(Boolean))].sort() as string[];
  const categorize = useServerFn(categorizeTransactionFn);
  const cm = useMutation({
    mutationFn: (v: { id: string; category: string | null }) => categorize({ data: { fundId, bankTransactionId: v.id, category: v.category } }),
    onSuccess: () => { void invalidateFund(qc, fundId); void qc.invalidateQueries({ queryKey: ["fund-books", fundId] }); }, onError: (e: Error) => toast.error(e.message),
  });
  const tag = useServerFn(tagTransactionFn);
  const m = useMutation({
    mutationFn: (v: { id: string; onboardingId: string | null; assetLabel: string | null }) => tag({ data: { fundId, bankTransactionId: v.id, onboardingId: v.onboardingId, assetLabel: v.assetLabel } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["fund-books", fundId] }), onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Bank activity</CardTitle>
        <CardDescription>Give each line a category (wire fee, Harmonious fees, insurance, legal and more) so it shows in the books. Assign incoming wires to the investor they came from and payments to the asset they were for. Harmonious still counts each investor wire toward funding with Match wire on the investor's page.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {d.transactions.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {([["all", "All"], ["uncategorized", "No category yet"], ["unmatched", "Unmatched"], ["investor", "Matched to an investor"], ["asset", "Matched to an asset"]] as const).map(([v, l]) => (
              <Button key={v} size="sm" variant={show === v ? "default" : "outline"} onClick={() => setShow(v)}>{l}</Button>
            ))}
            {used.length > 0 && (
              <Select value={cat} onValueChange={setCat}>
                <SelectTrigger className="h-8 w-56" aria-label="Filter by category"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">Every category</SelectItem>{used.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </div>
        )}
        {d.transactions.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No transactions yet. Apply a statement or add one below.</p> : rows.length === 0 ? <p className="py-4 text-sm text-muted-foreground">Nothing in this view.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">Date</th><th>Description</th><th className="text-right">Amount</th><th>Category</th><th>Investor</th><th>Asset</th></tr></thead>
              <tbody>
                {rows.map((t: any) => (
                  <tr key={t.id} className="border-t">
                    <td className="py-2 whitespace-nowrap">{fmtDate(t.posted_on)}</td>
                    <td>{t.name || t.description || "-"}</td>
                    <td className="text-right">{t.direction === "out" ? "-" : ""}{usd(Math.abs(Number(t.amount_cents)))}</td>
                    <td className="w-52">
                      <Select value={t.books?.category ?? NONE} disabled={cm.isPending} onValueChange={(v) => cm.mutate({ id: t.id, category: v === NONE ? null : v })}>
                        <SelectTrigger className="h-8" aria-label="Category"><SelectValue placeholder="Pick a category" /></SelectTrigger>
                        <SelectContent><SelectItem value={NONE}>No category</SelectItem>{STATEMENT_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                      {!t.books && (() => { const sug = ruleCategory(String(t.name || t.description || ""), t.direction === "out" ? "out" : "in"); return sug ? <button type="button" className="mt-1 text-xs text-primary underline" onClick={() => cm.mutate({ id: t.id, category: sug })}>Use suggested: {sug}</button> : null; })()}
                    </td>
                    <td className="w-48">
                      <Select value={t.tag?.onboarding_id ?? NONE} onValueChange={(v) => m.mutate({ id: t.id, onboardingId: v === NONE ? null : v, assetLabel: t.tag?.asset_label ?? null })}>
                        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value={NONE}>None</SelectItem>{d.investors.map((i: any) => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}</SelectContent>
                      </Select>
                    </td>
                    <td className="w-48">
                      <Select value={t.tag?.asset_label ?? NONE} onValueChange={(v) => m.mutate({ id: t.id, onboardingId: t.tag?.onboarding_id ?? null, assetLabel: v === NONE ? null : v })}>
                        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value={NONE}>None</SelectItem>{d.assets.map((a: string) => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent>
                      </Select>
                    </td>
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

export function Ledger({ fundId, d }: { fundId: string; d: any }) {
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
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Bookkeeping</CardTitle>
        <CardDescription>Record income and expenses. Entries are never edited; void and re-enter to correct one.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          {[["Income", r.income], ["Expenses", r.expense], ["Net", r.net]].map(([l, v]) => (
            <div key={l} className="rounded-md border p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="text-lg font-semibold">{usd(v as number)}</p></div>
          ))}
        </div>
        {r.byCategory.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Category</th><th className="text-right">In</th><th className="text-right">Out</th></tr></thead>
            <tbody>{r.byCategory.map((c: any) => <tr key={c.category} className="border-t"><td className="py-1">{c.category}</td><td className="text-right">{usd(c.inCents)}</td><td className="text-right">{usd(c.outCents)}</td></tr>)}</tbody>
          </table>
        )}
        <div className="grid gap-2 rounded-md border p-3 sm:grid-cols-6">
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
        </div>
        {d.entries.length > 0 && (
          <div className="divide-y rounded-md border">
            {d.entries.map((e: any) => (
              <div key={e.id} className={`flex flex-wrap items-center justify-between gap-2 p-2 text-sm ${e.voided_at ? "opacity-60" : ""}`}>
                <span>{fmtDate(e.entry_date)} · {e.description} <span className="text-xs text-muted-foreground">({e.category})</span></span>
                <span className="flex items-center gap-2">
                  {e.direction === "out" ? "-" : "+"}{usd(Number(e.amount_cents))}
                  {e.voided_at ? <Badge variant="outline">Voided</Badge> : <Button size="sm" variant="ghost" onClick={() => { const reason = prompt("Why are you voiding this entry?"); if (reason && reason.trim().length >= 3) vm.mutate({ id: e.id, reason }); }}>Void</Button>}
                </span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
