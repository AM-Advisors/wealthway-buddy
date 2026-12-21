import { useState } from 'react';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Plus, Pencil, AlertTriangle, CalendarClock, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { getWealthPortfolioView } from '@/lib/wealth-portfolio.functions';
import { getWealthFinancialRecords, saveWealthFinancialRecord } from '@/lib/wealth-dashboard.functions';
import { currentFinancialRecords, type WealthFinancialRecord } from '@/lib/wealth-dashboard';
import { ASSET_CLASS_LABELS, SELF, quarterOf, type PortfolioView } from '@/lib/wealth-portfolio-model';
import { ADD_CHOICES, comingUp, netWorth, ownedGroups, type AddChoice } from '@/lib/what-i-own';
import { HoldingDialog, CommitmentDialog, CashFlowDialog, type HoldingEdit } from '@/components/wealth-portfolio-forms';
import { wealthPortfolioKey } from '@/components/wealth-portfolio';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const today = () => new Date().toISOString().slice(0, 10);
const money = (c: number | null | undefined, currency = 'USD') => c === null || c === undefined ? 'Not recorded' : new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(c / 100);
const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function Section({ title, total, action, children }: { title: string; total?: string | undefined; action?: React.ReactNode; children: React.ReactNode }) {
  return <section aria-label={title} className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-2xl font-semibold">{title}</h2>{total ? <p className="text-lg text-muted-foreground">{total}</p> : null}</div>{action}</div>
    {children}
  </section>;
}
function Empty({ children }: { children: React.ReactNode }) { return <p className="rounded-md border border-dashed p-5 text-base text-muted-foreground">{children}</p>; }

/** One page for everything a person owns, owes and has committed. Owner only; nothing here moves money. */
export function WhatIOwn() {
  const load = useServerFn(getWealthPortfolioView), loadDebts = useServerFn(getWealthFinancialRecords), qc = useQueryClient();
  const asOf = today(), start = quarterOf(asOf).start;
  const { data } = useSuspenseQuery({ queryKey: wealthPortfolioKey(undefined, asOf, start), queryFn: () => load({ data: { asOf, periodStart: start } }) });
  const { data: fin } = useSuspenseQuery({ queryKey: ['wealth-financial-records'], queryFn: () => loadDebts() });
  const v = data.view;
  const debts = currentFinancialRecords(fin.history, fin.ownerId, asOf).filter(r => r.kind === 'liability');
  const worth = netWorth(v.totals, debts);
  const groups = ownedGroups(v.lines);
  const upcoming = comingUp({ upcoming: v.liquidity.flatMap(l => l.upcoming), lines: v.lines, asOf });
  const [picker, setPicker] = useState(false);
  const [dialog, setDialog] = useState<null | 'holding' | 'investment' | 'debt' | 'flow'>(null);
  const [choice, setChoice] = useState<Extract<AddChoice, { form: 'holding' }> | null>(null);
  const [holdingEdit, setHoldingEdit] = useState<HoldingEdit | null>(null);
  const [commitmentEdit, setCommitmentEdit] = useState<PortfolioView['commitments'][number] | null>(null);
  const [debtEdit, setDebtEdit] = useState<WealthFinancialRecord | null>(null);
  const refresh = async () => { await Promise.all(['wealth-portfolio', 'wealth-financial-records', 'wealth-services', 'wealth-audit'].map(k => qc.invalidateQueries({ queryKey: [k] }))); };
  const close = (o: boolean) => { if (!o) setDialog(null); };
  const pick = (c: AddChoice) => {
    setPicker(false);
    if (c.form === 'holding') { setChoice(c); setHoldingEdit(null); setDialog('holding'); }
    else if (c.form === 'investment') { setCommitmentEdit(null); setDialog('investment'); }
    else { setDebtEdit(null); setDialog('debt'); }
  };
  const holderName = (id: string | null) => id === null || id === SELF ? 'you' : v.entities.find(e => e.recordId === id)?.name ?? 'a removed entity';
  const committedTotal = v.liquidity.find(l => l.currency === 'USD')?.unfundedCents ?? 0;
  const nothingYet = !v.lines.length && !debts.length && !v.commitments.length;

  return <div className="space-y-6 text-base">
    <section aria-label="Net worth" className="rounded-xl border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-3">
          <p className="text-lg text-muted-foreground">Net worth today</p>
          {!worth.length ? <p className="text-4xl font-semibold">Nothing recorded yet</p> : worth.map(w => <div key={w.currency}>
            <p className="break-words text-4xl font-semibold tabular-nums">{money(w.netCents, w.currency)}{worth.length > 1 ? <span className="ml-2 text-xl font-normal text-muted-foreground">{w.currency}</span> : null}</p>
            <p className="mt-1 text-lg text-muted-foreground">You own {money(w.ownCents, w.currency)} and owe {money(w.oweCents, w.currency)}.</p>
            {w.missingValues ? <p className="mt-1 flex items-center gap-2 text-base"><AlertTriangle className="size-4 shrink-0 text-destructive" />{w.missingValues} item{w.missingValues === 1 ? ' has' : 's have'} no value yet, so this total is incomplete.</p> : null}
          </div>)}
        </div>
        <Button size="lg" className="text-base" onClick={() => setPicker(true)}><Plus className="mr-2 size-5" />Add something</Button>
      </div>
      <p className="mt-4 text-sm text-muted-foreground">Values you type in are your own records, not verified valuations. Values of funds on Harmonious come from each fund's published statements. Different currencies are shown separately.</p>
    </section>

    {nothingYet ? <Empty>Start by adding one thing you own, such as your home or a bank account. You can add the rest any time.</Empty> : null}

    <Section title="What I own" total={worth.length === 1 ? money(worth[0]!.ownCents, worth[0]!.currency) : undefined}>
      {!groups.length ? <Empty>Nothing added yet.</Empty> : groups.map(g => <div key={g.label} className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-2"><h3 className="text-xl font-semibold">{g.label}</h3><p className="text-lg tabular-nums">{g.totals.map(t => money(t.valueCents, t.currency)).join(' · ')}</p></div>
        <ul className="divide-y">{g.items.map(l => <li key={l.key} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 ${l.counted ? '' : 'text-muted-foreground'}`}>
          <div className="min-w-0"><p className="break-words text-lg font-medium">{l.name}</p>
            <p className="text-sm text-muted-foreground">{ASSET_CLASS_LABELS[l.assetClass] ?? 'Other'} · held by {l.holder.replace(/^You\b/, 'you')}{l.sharePct < 1 && l.counted ? ` · your share ${(l.sharePct * 100).toFixed(1)}%` : ''}{l.valueDate ? ` · valued ${longDate(l.valueDate)}` : ''}{l.kind === 'fund' ? ' · from fund records' : ''}</p>
            {!l.counted ? <p className="text-sm">Not counted: {l.excludedReason}</p> : null}</div>
          <div className="flex shrink-0 items-center gap-1"><span className="text-lg tabular-nums">{!l.counted ? 'Not counted' : l.valueCents === null ? (l.kind === 'fund' ? 'Awaiting statement' : 'No value yet') : money(l.valueCents, l.currency)}</span>
            {l.observationId ? <Button size="icon" variant="ghost" aria-label={`Update ${l.name}`} onClick={() => { setChoice(null); setHoldingEdit({ observationId: l.observationId!, name: l.name, assetClass: l.assetClass, currency: l.currency, valueCents: l.grossValueCents, costCents: l.costCents, sector: l.sector, geography: l.geography, holderEntityId: l.holderEntityId, representsEntityId: l.representsEntityId }); setDialog('holding'); }}><Pencil className="size-4" /></Button> : null}</div>
        </li>)}</ul>
      </div>)}
    </Section>

    <Section title="What I owe" total={worth.length === 1 ? money(worth[0]!.oweCents, worth[0]!.currency) : undefined} action={<Button variant="outline" onClick={() => { setDebtEdit(null); setDialog('debt'); }}><Plus className="mr-2 size-4" />Add a debt</Button>}>
      {!debts.length ? <Empty>No loans or debts added. If you have a mortgage or other balance, add it so your net worth is right.</Empty> :
        <ul className="divide-y">{debts.map(d => <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
          <div className="min-w-0"><p className="break-words text-lg font-medium">{d.name}</p><p className="text-sm text-muted-foreground">Balance as of {longDate(d.effective_date)}</p></div>
          <div className="flex shrink-0 items-center gap-1"><span className="text-lg tabular-nums">{money(d.amount_cents, d.currency)}</span><Button size="icon" variant="ghost" aria-label={`Update ${d.name}`} onClick={() => { setDebtEdit(d); setDialog('debt'); }}><Pencil className="size-4" /></Button></div>
        </li>)}</ul>}
    </Section>

    <Section title="What I've committed" total={committedTotal ? `${money(committedTotal)} still to pay` : undefined} action={v.commitments.length ? <Button variant="outline" onClick={() => setDialog('flow')}><Plus className="mr-2 size-4" />Record a payment</Button> : undefined}>
      {!v.funds.length && !v.commitments.length ? <Empty>No investment commitments yet. Funds you invest in on Harmonious appear here on their own.</Empty> :
        <ul className="divide-y">
          {v.funds.map(f => <li key={f.positionId} className="py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="text-lg font-medium">{f.fundName}</p><Badge variant="outline">From fund records</Badge></div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4"><div><dt className="text-sm text-muted-foreground">Committed</dt><dd className="tabular-nums">{money(f.commitmentCents)}</dd></div><div><dt className="text-sm text-muted-foreground">Paid in</dt><dd className="tabular-nums">{money(f.contributedCents)}</dd></div><div><dt className="text-sm text-muted-foreground">Received back</dt><dd className="tabular-nums">{money(f.distributionsCents)}</dd></div><div><dt className="text-sm text-muted-foreground">Still to pay</dt><dd className="tabular-nums">{money(f.unfundedCents)}</dd></div></dl>
          </li>)}
          {v.commitments.map(c => <li key={c.recordId} className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-lg font-medium">{c.name} <span className="text-base font-normal text-muted-foreground">· held by {holderName(c.holderEntityId)}</span></p><Button size="icon" variant="ghost" aria-label={`Update ${c.name}`} onClick={() => { setCommitmentEdit(c); setDialog('investment'); }}><Pencil className="size-4" /></Button></div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4"><div><dt className="text-sm text-muted-foreground">Committed</dt><dd className="tabular-nums">{money(c.commitmentCents, c.currency)}</dd></div><div><dt className="text-sm text-muted-foreground">Paid in</dt><dd className="tabular-nums">{money(c.paidInCents, c.currency)}</dd></div><div><dt className="text-sm text-muted-foreground">Received back</dt><dd className="tabular-nums">{money(c.distributionsCents, c.currency)}</dd></div><div><dt className="text-sm text-muted-foreground">Still to pay</dt><dd className="tabular-nums">{money(c.unfundedCents, c.currency)}</dd></div></dl>
          </li>)}
        </ul>}
    </Section>

    <Section title="Coming up">
      {!upcoming.length ? <Empty>Nothing coming up. Expected payments, money due to you and values that need a fresh look will show here.</Empty> :
        <ul className="divide-y">{upcoming.map(u => <li key={u.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 py-3">
          {u.kind === 'value_out_of_date' || u.kind === 'awaiting_statement' ? <AlertTriangle className="mt-1 size-5 text-muted-foreground" /> : <CalendarClock className="mt-1 size-5 text-primary" />}
          <div className="min-w-0"><p className="break-words text-lg font-medium">{u.title}</p><p className="text-sm text-muted-foreground">{u.detail}</p></div>
          <div className="shrink-0 text-right">{u.date ? <p className="text-lg">{longDate(u.date)}</p> : u.kind === 'payment_due' || u.kind === 'money_expected' ? <p className="text-muted-foreground">Date not set</p> : null}{u.amountCents !== null ? <p className="tabular-nums text-muted-foreground">{money(u.amountCents, u.currency)}</p> : null}</div>
        </li>)}</ul>}
    </Section>

    <Dialog open={picker} onOpenChange={setPicker}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle className="text-2xl">What would you like to add?</DialogTitle><DialogDescription className="text-base">Pick one. You can change or remove it later, and earlier entries are kept.</DialogDescription></DialogHeader>
      <ul className="grid gap-2">{ADD_CHOICES.map(c => <li key={c.key}><button type="button" onClick={() => pick(c)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border p-4 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"><span><span className="block text-lg font-medium">{c.label}</span><span className="block text-sm text-muted-foreground">{c.hint}</span></span><ChevronRight className="size-5 text-muted-foreground" /></button></li>)}</ul>
    </DialogContent></Dialog>

    <HoldingDialog open={dialog === 'holding'} onOpenChange={close} editing={holdingEdit} entities={v.entities} onDone={refresh} presetClass={choice?.assetClass} presetTitle={choice ? `Add ${choice.label.charAt(0).toLowerCase()}${choice.label.slice(1)}` : undefined} />
    <CommitmentDialog open={dialog === 'investment'} onOpenChange={close} editing={commitmentEdit} entities={v.entities} holdings={data.holdingOptions} onDone={refresh} />
    <CashFlowDialog open={dialog === 'flow'} onOpenChange={close} commitments={v.commitments} onDone={refresh} />
    <DebtDialog open={dialog === 'debt'} onOpenChange={close} editing={debtEdit} onDone={refresh} />
  </div>;
}

function DebtDialog({ open, onOpenChange, editing, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; editing: WealthFinancialRecord | null; onDone: () => Promise<void> }) {
  const save = useServerFn(saveWealthFinancialRecord);
  const init = () => ({ name: editing?.name ?? '', amount: editing ? String(editing.amount_cents / 100) : '', currency: editing?.currency ?? 'USD', date: today(), note: '' });
  const [f, setF] = useState(init), [busy, setBusy] = useState(false), [key, setKey] = useState<string | null>(null);
  const k = `${open}:${editing?.id ?? 'new'}`;
  if (k !== key) { setKey(k); setF(init()); }
  const submit = async () => {
    const amountCents = Math.round(Number(f.amount.replace(/[$,\s]/g, '')) * 100);
    if (!Number.isFinite(amountCents) || amountCents < 0) { toast.error('Enter the balance as a number.'); return; }
    setBusy(true);
    try {
      await save({ data: { ...(editing ? { priorId: editing.id } : {}), kind: 'liability', name: f.name, currency: f.currency, amountCents, effectiveDate: f.date, sourceNote: f.note } });
      toast.success(editing ? 'Balance updated. The earlier balance is kept in history.' : 'Debt added');
      onOpenChange(false); await onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="sm:max-w-lg"><DialogHeader><DialogTitle className="text-xl">{editing ? 'Update this balance' : 'Add a loan or debt I owe'}</DialogTitle><DialogDescription className="text-base">Enter what you still owe on a date. This is your own record and moves no money.</DialogDescription></DialogHeader>
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <Label className="grid gap-1.5 text-base font-medium">Name<Input required maxLength={160} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="For example: Home mortgage" /></Label>
      <div className="grid gap-4 sm:grid-cols-2">
        <Label className="grid gap-1.5 text-base font-medium">Balance owed<Input required inputMode="decimal" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} /></Label>
        <Label className="grid gap-1.5 text-base font-medium">Currency<Input required maxLength={3} pattern="[A-Z]{3}" value={f.currency} onChange={e => setF({ ...f, currency: e.target.value.toUpperCase() })} /></Label>
      </div>
      <Label className="grid gap-1.5 text-base font-medium">Balance as of<Input required type="date" min={editing?.effective_date} max={today()} value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /></Label>
      <Label className="grid gap-1.5 text-base font-medium">Where the balance comes from<Input required minLength={3} maxLength={1000} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="For example: December loan statement" /></Label>
      <Button type="submit" size="lg" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
    </form></DialogContent></Dialog>;
}
