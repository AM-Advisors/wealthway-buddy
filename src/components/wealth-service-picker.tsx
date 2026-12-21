import { useState } from 'react';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Link } from '@tanstack/react-router';
import { toast } from 'sonner';
import { getWealthServices, selectWealthServices } from '@/lib/wealth-services.functions';
import { WEALTH_SERVICES, type WealthServiceKey } from '@/lib/wealth-services';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';

/** Service preferences for Portfolio and Report Cards. Records interest only; starts no charge. */
export function WealthServicePicker() {
  const load = useServerFn(getWealthServices), choose = useServerFn(selectWealthServices), qc = useQueryClient();
  const { data } = useSuspenseQuery({ queryKey: ['wealth-services'], queryFn: () => load() });
  const [scope, setScope] = useState('personal'), [selection, setSelection] = useState<WealthServiceKey[] | null>(null), [busy, setBusy] = useState(false);
  const latest = data.selections.find(s => (s.offering_id ?? 'personal') === scope);
  const selected: WealthServiceKey[] = selection ?? (latest?.services ?? []).filter((k: string): k is WealthServiceKey => k === 'portfolio' || k === 'report_cards');
  const save = async () => {
    setBusy(true);
    try { await choose({ data: { offeringId: scope === 'personal' ? null : scope, services: selected } }); setSelection(null); await qc.invalidateQueries({ queryKey: ['wealth-services'] }); toast.success('Service preferences saved'); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 text-base">
    <header className="space-y-2"><h1 className="text-3xl">Portfolio and Report Card services</h1><p className="text-muted-foreground">Choose the services you want for yourself or for a fund you manage. Pricing is by approved quote. No charge or subscription is started here.</p></header>
    <div className="max-w-md space-y-2"><Label className="text-base">Who is this for?</Label><Select value={scope} onValueChange={v => { setScope(v); setSelection(null); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="personal">Me personally</SelectItem>{data.funds.map(f => <SelectItem key={f.id} value={f.id}>Fund add-on · {f.name}</SelectItem>)}</SelectContent></Select></div>
    <div className="grid gap-3 sm:grid-cols-2">{WEALTH_SERVICES.map(s => <label key={s.key} className="flex cursor-pointer items-start gap-3 rounded-md border p-4"><Checkbox checked={selected.includes(s.key)} onCheckedChange={() => setSelection(selected.includes(s.key) ? selected.filter(k => k !== s.key) : [...selected, s.key])} /><span><span className="block text-lg font-medium">{s.label}</span><span className="text-sm text-muted-foreground">{s.detail}</span></span></label>)}</div>
    <div className="flex flex-wrap items-center gap-3"><Button size="lg" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save service preferences'}</Button><Button asChild variant="outline" size="lg"><Link to="/wealth">Back to What I own</Link></Button></div>
  </main>;
}
