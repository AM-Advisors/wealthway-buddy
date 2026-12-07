import { CommissionCostControls } from "@/components/sales/commission-cost-controls";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getCommissions, getScheduledPayments, saveCommissionRates, saveQuoteBdr } from "@/lib/sales-hub.functions";
import { nextPayout, payoutDueDate, type CommissionRates } from "@/lib/commission-model";
import { Panel, PeriodFilter, Stat, money, usePeriod } from "@/components/sales/sales-ui";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { PayoutCalendar } from "@/components/sales/payout-calendar";
import { CommissionTracker, type CommissionTrackerRow } from "@/components/sales/commission-tracker";

export const Route = createFileRoute("/_authenticated/sales_/commissions")({
  head: () => ({
    meta: [
      { title: "Commissions | Harmonious Sales" },
      { name: "description", content: "Sales commissions earned on closed and paid deals." },
      { property: "og:title", content: "Commissions | Harmonious Sales" },
      { property: "og:description", content: "Track commission earned and pending for every sales role." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Commissions,
});

const RATE_FIELDS: { key: keyof CommissionRates; label: string }[] = [
  { key: "ae", label: "Account Executive" }, { key: "ae_cap_table", label: "Account Executive (Cap Table)" },
  { key: "sales_manager", label: "Sales Manager" }, { key: "cro", label: "CRO" }, { key: "ceo", label: "CEO" }, { key: "bdr", label: "BDR (when used)" },
];

function Commissions() {
  const [period, setPeriod] = usePeriod("quarter");
  const load = useServerFn(getCommissions);
  const saveRates = useServerFn(saveCommissionRates);
  const saveBdr = useServerFn(saveQuoteBdr);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["commissions", period], queryFn: () => load({ data: period }), enabled: period.period !== "custom" || Boolean(period.from && period.to) });
  const d = q.data;
  const [draft, setDraft] = useState<CommissionRates | null>(null);
  const [deal, setDeal] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  useEffect(() => { if (d && !draft) setDraft(d.rates); }, [d, draft]);
  const refresh = () => qc.invalidateQueries({ queryKey: ["commissions"] });

  const submitRates = async () => {
    if (!draft) return;
    try { await saveRates({ data: { rates: draft, reason } }); toast.success("Commission rates updated"); setReason(""); refresh(); }
    catch (e) { toast.error((e as Error).message); }
  };
  const earned = d?.people.reduce((s, p) => s + p.earnedCents, 0) ?? 0;
  const pending = d?.people.reduce((s, p) => s + p.pendingCents, 0) ?? 0;

  const rows = (d?.rows ?? []) as CommissionTrackerRow[];
  const quarterEnd = payoutDueDate(new Date().toISOString());
  const total = (status: string) => rows.filter(r => r.status === status && r.payoutDue === quarterEnd).reduce((sum, r) => sum + r.amountCents, 0);
  const payout = (items: CommissionTrackerRow[]) => {
    const row = nextPayout(items);
    return row ? <span>{row.payoutDue} · {money(row.amountCents)}<span className="block text-xs text-muted-foreground">{row.status === "expected" ? "Expected: awaiting client payment" : "Scheduled"}</span></span> : <span className="text-muted-foreground"> · </span>;
  };
  return (
    <div className="mx-auto max-w-none space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Commissions</h1>
          <p className="text-sm text-muted-foreground">Earned once the client pays the invoice. When a higher title runs and closes a deal, the lower levels stack to them.</p>
        </div>
        <PeriodFilter value={period} onChange={setPeriod} />
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Earned (paid invoices)" value={money(earned)} />
        <Stat label="Pending (awaiting payment)" value={money(pending)} />
        <Stat label={`Next payout · ${quarterEnd}`} value={money(total("scheduled"))} hint={`Scheduled · ${money(total("expected"))} Expected: awaiting client payment`} />
        <Stat label="People with commission" value={d?.people.filter((p) => p.userId).length ?? 0} />
      </div>

      <Panel title="By person">
        <Table>
          <TableHeader><TableRow><TableHead>Person</TableHead><TableHead className="text-right">Earned</TableHead><TableHead className="text-right">Pending</TableHead><TableHead>Next payout</TableHead></TableRow></TableHeader>
          <TableBody>
            {(d?.people ?? []).map((p) => (
              <TableRow key={p.userId ?? "none"}><TableCell>{p.name}</TableCell><TableCell className="text-right">{money(p.earnedCents)}</TableCell><TableCell className="text-right">{money(p.pendingCents)}</TableCell><TableCell>{payout(rows.filter(r => r.userId === p.userId))}</TableCell></TableRow>
            ))}
            {!q.isLoading && !d?.people.length && <TableRow><TableCell colSpan={4} className="text-muted-foreground">No commissions yet. They appear once a signed quote is invoiced.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Panel>

      <PayoutCalendar rows={rows as any} sows={(d?.quotes ?? []).map(qt => ({ id: qt.id, label: qt.label, client: qt.client, signedAt: qt.signedAt, signedAmountCents: qt.signedAmountCents, receivedAmountCents: qt.receivedAmountCents, committedAmountCents: qt.committedAmountCents }))} onOpenDeal={setDeal} />

      {d && <CommissionCostControls data={d} onChange={refresh} />}
      <ScheduledPayments />

      <CommissionTracker rows={rows} canRecord={Boolean(d?.canRecordPayout)} onChange={refresh} />

      <Panel title="Deals">
        <Table><TableHeader><TableRow><TableHead>Deal</TableHead><TableHead className="text-right">Signed amount</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Committed</TableHead><TableHead>Next payout</TableHead></TableRow></TableHeader><TableBody>
          {(d?.quotes ?? []).filter(qt => rows.some(r => r.quoteId === qt.id)).map(qt => <TableRow key={qt.id}><TableCell><Button variant="link" onClick={() => setDeal(qt.id)}>{qt.label}</Button></TableCell><TableCell className="text-right">{money(qt.signedAmountCents ?? 0)}</TableCell><TableCell className="text-right">{money(qt.receivedAmountCents ?? 0)}</TableCell><TableCell className="text-right">{money(qt.committedAmountCents ?? 0)}</TableCell><TableCell>{payout(rows.filter(r => r.quoteId === qt.id))}</TableCell></TableRow>)}
        </TableBody></Table>
      </Panel>
      <Dialog open={Boolean(deal)} onOpenChange={open => { if (!open) setDeal(null); }}>
        <DialogContent className="max-h-[90vh] max-w-6xl overflow-auto"><DialogHeader><DialogTitle>{d?.quotes.find(qt => qt.id === deal)?.label ?? "Deal payout schedule"}</DialogTitle><DialogDescription>Expected payouts become scheduled only once the client pays. Finance records payouts manually.</DialogDescription></DialogHeader>
          <CommissionTracker key={deal} rows={rows.filter(r => r.quoteId === deal)} canRecord={Boolean(d?.canRecordPayout)} onChange={refresh} />
        </DialogContent>
      </Dialog>

      {d && d.quotes.length > 0 && (
        <Panel title="BDR on signed deals">
          <div className="space-y-2">
            {d.quotes.map((qt) => (
              <div key={qt.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{qt.label}</span>
                <select className="rounded-md border bg-background px-2 py-1" value={qt.bdrUserId ?? ""}
                  onChange={async (e) => { try { await saveBdr({ data: { quoteId: qt.id, bdrId: e.target.value || null } }); toast.success("BDR saved"); refresh(); } catch (err) { toast.error((err as Error).message); } }}>
                  <option value="">No BDR</option>
                  {d.bdrs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Panel title="Commission rates">
        <div className="grid gap-3 sm:grid-cols-3">
          {RATE_FIELDS.map((f) => (
            <label key={f.key} className="space-y-1 text-sm">
              <span className="text-muted-foreground">{f.label}</span>
              <div className="flex items-center gap-1">
                <Input type="number" step="0.5" min={0} max={50} disabled={!d?.canEdit} value={draft?.[f.key] ?? ""}
                  onChange={(e) => draft && setDraft({ ...draft, [f.key]: Number(e.target.value) })} />
                <span>%</span>
              </div>
            </label>
          ))}
        </div>
        {d?.canEdit ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <Input className="max-w-md" placeholder="Reason for the change (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button onClick={submitRates} disabled={reason.trim().length < 3}>Save new rates</Button>
          </div>
        ) : <p className="mt-3 text-sm text-muted-foreground">Only the CRO or CEO can change rates.</p>}
        {d && d.history.length > 0 && (
          <ul className="mt-4 space-y-1 text-xs text-muted-foreground">
            {d.history.map((h) => <li key={h.id}>{new Date(h.effective_at).toLocaleDateString()} - {h.setByName}: {h.reason}</li>)}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted-foreground">New rates apply to invoices paid from the change onward; earlier payments keep the rates in effect then.</p>
      </Panel>
    </div>
  );
}

function ScheduledPayments() {
  const load = useServerFn(getScheduledPayments);
  const q = useQuery({ queryKey: ["sales", "scheduled-payments"], queryFn: () => load() });
  const items = q.data?.items ?? [];
  return (
    <Panel title="Scheduled payments">
      <p className="mb-3 text-sm text-muted-foreground">Quarterly and annual payments from signed statements of work. On each due date the client is invoiced and the rep is notified automatically. Commission is earned once the client pays; payouts stay manual.</p>
      <Table>
        <TableHeader><TableRow><TableHead>Client</TableHead><TableHead>Service</TableHead><TableHead>Schedule</TableHead><TableHead>Next due</TableHead><TableHead>Rep</TableHead><TableHead className="text-right">Signed amount</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Committed</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
        <TableBody>
          {items.map((i: any) => (
            <TableRow key={i.id}>
              <TableCell>{i.client}</TableCell>
              <TableCell>{i.service}</TableCell>
              <TableCell className="capitalize">{i.frequency}</TableCell>
              <TableCell>{i.waitingForSignature ? <Badge variant="outline">Waiting for signed SOW</Badge> : i.dueOn}</TableCell>
              <TableCell>{i.rep}</TableCell>
              <TableCell className="text-right">{money(i.signedAmountCents ?? 0)}</TableCell>
              <TableCell className="text-right">{money(i.receivedAmountCents ?? 0)}</TableCell>
              <TableCell className="text-right">{money(i.committedAmountCents ?? 0)}</TableCell>
              <TableCell className="text-right">{money(i.amountCents)}</TableCell>
            </TableRow>
          ))}
          {q.isError && <TableRow><TableCell colSpan={9} className="text-destructive">Scheduled payments could not be loaded.</TableCell></TableRow>}
          {!q.isLoading && !q.isError && !items.length && <TableRow><TableCell colSpan={9} className="text-muted-foreground">No quarterly or annual payments scheduled yet.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </Panel>
  );
}
