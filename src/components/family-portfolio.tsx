import { Suspense, useState } from 'react';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { AlertTriangle, Plus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { listMyFamilies, createWealthFamily, addWealthFamilyMember, respondToFamilyInvitation, setMyFamilySharing, removeWealthFamilyMember, changeWealthFamilyLead, getWealthFamilyView, saveHoldingForFamilyMember } from '@/lib/family-portfolio.functions';
import { RELATIONSHIPS, RELATIONSHIP_LABELS, SHARING, SHARING_LABELS, STATUS_LABELS, type Relationship, type Sharing } from '@/lib/family-portfolio';
import { ADD_CHOICES } from '@/lib/what-i-own';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const money = (c: number | null, currency = 'USD') => c === null ? 'No value yet' : new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(c / 100);
const today = () => new Date().toISOString().slice(0, 10);
const HOLDING_CHOICES = ADD_CHOICES.flatMap(c => c.form === 'holding' ? [c] : []);
type View = Awaited<ReturnType<typeof getWealthFamilyView>>;
type Member = View['members'][number];

/** Families on the What I own page. Nothing about another adult shows unless they chose to share it. */
export function FamilyPortfolio() {
  const load = useServerFn(listMyFamilies), create = useServerFn(createWealthFamily), respond = useServerFn(respondToFamilyInvitation), qc = useQueryClient();
  const { data } = useSuspenseQuery({ queryKey: ['wealth-families'], queryFn: () => load() });
  const [name, setName] = useState(''), [busy, setBusy] = useState(false), [chosen, setChosen] = useState<string | null>(null);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['wealth-families'] }), qc.invalidateQueries({ queryKey: ['wealth-family'] })]);
  const run = async (work: () => Promise<unknown>, done: string) => { setBusy(true); try { await work(); await refresh(); toast.success(done); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const familyId = data.families.find(f => f.id === chosen)?.id ?? data.families[0]?.id ?? null;
  return <section aria-label="Family" className="space-y-5 rounded-xl border bg-card p-5 text-base sm:p-6">
    <div className="flex flex-wrap items-center gap-3"><Users className="size-6 text-primary" /><h2 className="text-2xl font-semibold">Family</h2></div>
    {data.invitations.map(i => <div key={i.memberId} role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
      <p className="text-lg">{i.invitedBy} invited you to join <strong>{i.familyName}</strong>. Nothing of yours is shared unless you switch it on.</p>
      <div className="flex gap-2"><Button disabled={busy} onClick={() => void run(() => respond({ data: { memberId: i.memberId, accept: true } }), `You joined ${i.familyName}`)}>Join</Button><Button variant="outline" disabled={busy} onClick={() => void run(() => respond({ data: { memberId: i.memberId, accept: false } }), 'Invitation declined')}>Decline</Button></div>
    </div>)}
    {!data.families.length ? <form className="space-y-3" onSubmit={e => { e.preventDefault(); void run(async () => { await create({ data: { name } }); setName(''); }, 'Family created'); }}>
      <p className="text-lg text-muted-foreground">See what your family owns together. Add your spouse or partner, children and parents. Each adult decides what the family can see, and nothing is shared until they switch it on.</p>
      <div className="flex flex-wrap items-end gap-3"><Label className="grid gap-1.5 text-base font-medium">Family name<Input required maxLength={120} value={name} onChange={e => setName(e.target.value)} placeholder="For example: The Smith family" className="w-72 max-w-full" /></Label><Button type="submit" size="lg" disabled={busy}>Start a family</Button></div>
    </form> : null}
    {data.families.length > 1 ? <div className="max-w-sm space-y-1.5"><Label className="text-base">Which family?</Label><Select value={familyId ?? ''} onValueChange={setChosen}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{data.families.map(f => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}</SelectContent></Select></div> : null}
    {familyId ? <Suspense fallback={<p className="py-6 text-muted-foreground">Loading your family…</p>}><FamilyPanel key={familyId} familyId={familyId} refresh={refresh} /></Suspense> : null}
  </section>;
}

function FamilyPanel({ familyId, refresh }: { familyId: string; refresh: () => Promise<unknown> }) {
  const load = useServerFn(getWealthFamilyView), share = useServerFn(setMyFamilySharing), add = useServerFn(addWealthFamilyMember), remove = useServerFn(removeWealthFamilyMember), lead = useServerFn(changeWealthFamilyLead);
  const { data: v } = useSuspenseQuery({ queryKey: ['wealth-family', familyId], queryFn: () => load({ data: { familyId } }) });
  const [busy, setBusy] = useState(false), [view, setView] = useState('all');
  const [sharing, setSharing] = useState<Sharing>(v.me.sharing), [leadMayEdit, setLeadMayEdit] = useState(v.me.leadMayEdit);
  const [form, setForm] = useState({ name: '', relationship: 'spouse' as Exclude<Relationship, 'self'>, email: '' });
  const [itemFor, setItemFor] = useState<Member | null>(null);
  const run = async (work: () => Promise<unknown>, done: string) => { setBusy(true); try { await work(); await refresh(); toast.success(done); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const holders = [...new Set(v.members.flatMap(m => m.items.map(i => i.holder)).filter(h => !/^You\b/.test(h)))].sort();
  const shown = v.members.filter(m => view === 'all' || view.startsWith('h:') || view === `m:${m.id}`);
  const itemsOf = (m: Member) => view.startsWith('h:') ? m.items.filter(i => i.holder === view.slice(2)) : m.items;
  const changed = sharing !== v.me.sharing || leadMayEdit !== v.me.leadMayEdit;
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><div className="flex flex-wrap items-center gap-2"><h3 className="text-xl font-semibold">{v.family.name}</h3>{v.family.isLead ? <Badge variant="outline">You are the family lead</Badge> : null}</div>
        {!v.totals.length ? <p className="mt-2 text-3xl font-semibold">Nothing shared yet</p> : v.totals.map(t => <div key={t.currency} className="mt-2"><p className="break-words text-3xl font-semibold tabular-nums">{money(t.netCents, t.currency)}{v.totals.length > 1 ? <span className="ml-2 text-lg font-normal text-muted-foreground">{t.currency}</span> : null}</p><p className="text-lg text-muted-foreground">Family net worth from what members share. Owns {money(t.ownCents, t.currency)}, owes {money(t.oweCents, t.currency)}.</p></div>)}
      </div>
      <div className="space-y-1.5"><Label className="text-base">Show</Label><Select value={view} onValueChange={setView}><SelectTrigger className="w-64 max-w-full" aria-label="Show"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Whole family</SelectItem>{v.members.filter(m => m.visibility !== 'nothing').map(m => <SelectItem key={m.id} value={`m:${m.id}`}>{m.isMe ? 'Just me' : m.name}</SelectItem>)}{holders.map(h => <SelectItem key={h} value={`h:${h}`}>Held by {h}</SelectItem>)}</SelectContent></Select></div>
    </div>
    {v.notSharing.length ? <p className="text-muted-foreground">Not included because they have not switched sharing on: {v.notSharing.join(', ')}.</p> : null}
    {v.possibleDoubles.length ? <div role="status" className="rounded-md border border-destructive/40 bg-destructive/5 p-4"><p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 shrink-0 text-destructive" />Some items may be counted twice</p><ul className="mt-1 list-disc pl-5">{v.possibleDoubles.map(d => <li key={d.name}>{d.name}: recorded by {d.members.join(' and ')}. If it is one shared item, each person should record only their own share.</li>)}</ul></div> : null}

    <ul className="divide-y rounded-lg border">{shown.map(m => { const items = itemsOf(m); return <li key={m.id} className="space-y-2 p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="break-words text-lg font-medium">{m.name}{m.isMe ? ' (you)' : ''}</p>{m.isLead ? <Badge variant="secondary">Family lead</Badge> : null}</div>
          <p className="text-sm text-muted-foreground">{RELATIONSHIP_LABELS[m.relationship]} · {m.status === 'active' ? (m.isMe ? `You share: ${SHARING_LABELS[v.me.sharing].label.toLowerCase()}` : m.visibility === 'nothing' ? 'Not sharing' : m.visibility === 'totals' ? 'Sharing totals only' : 'Sharing everything') : STATUS_LABELS[m.status]}</p></div>
        <div className="shrink-0 text-right">{m.worth.map(w => <p key={w.currency} className="text-lg tabular-nums">{money(w.netCents, w.currency)}</p>)}</div>
      </div>
      {items.length ? <ul className="space-y-1 pl-1">{items.map(i => <li key={i.key} className={`grid grid-cols-[minmax(0,1fr)_auto] gap-3 ${i.counted ? '' : 'text-muted-foreground'}`}><span className="min-w-0 break-words">{i.name} <span className="text-sm text-muted-foreground">· {i.group} · held by {i.holder.replace(/^You\b/, m.isMe ? 'you' : m.name)}</span></span><span className="tabular-nums">{i.counted ? money(i.valueCents, i.currency) : 'Not counted'}</span></li>)}{view.startsWith('h:') ? null : m.debts.map(d => <li key={`d:${d.name}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><span className="min-w-0 break-words">{d.name} <span className="text-sm text-muted-foreground">· owed</span></span><span className="tabular-nums">−{money(d.amount_cents, d.currency)}</span></li>)}</ul> : null}
      {v.family.isLead && !m.isMe ? <div className="flex flex-wrap gap-2 pt-1">
        {m.leadCanEdit ? <Button size="sm" variant="outline" onClick={() => setItemFor(m)}><Plus className="mr-1 size-4" />Add an item for {m.name}</Button> : null}
        {m.status === 'active' ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm(`Make ${m.name} the family lead? You will stay in the family as a member.`)) void run(() => lead({ data: { familyId, memberId: m.id } }), `${m.name} is now the family lead`); }}>Make family lead</Button> : null}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm(`Remove ${m.name} from ${v.family.name}? Their own records are not changed.`)) void run(() => remove({ data: { familyId, memberId: m.id } }), `${m.name} removed from the family`); }}>Remove</Button>
      </div> : null}
    </li>; })}</ul>

    <form className="space-y-3 rounded-lg border p-4" onSubmit={e => { e.preventDefault(); void run(() => share({ data: { familyId, sharing, leadMayEdit: v.family.isLead ? false : leadMayEdit } }), 'Your sharing choice is saved'); }}>
      <h4 className="text-lg font-semibold">What I share with this family</h4>
      <RadioGroup value={sharing} onValueChange={x => setSharing(x as Sharing)} className="grid gap-2">{SHARING.map(s => <Label key={s} className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-base font-normal"><RadioGroupItem value={s} className="mt-1" /><span><span className="block font-medium">{SHARING_LABELS[s].label}</span><span className="block text-sm text-muted-foreground">{SHARING_LABELS[s].detail}</span></span></Label>)}</RadioGroup>
      {!v.family.isLead ? <Label className="flex cursor-pointer items-start gap-3 text-base font-normal"><Checkbox checked={leadMayEdit} onCheckedChange={x => setLeadMayEdit(x === true)} className="mt-1" /><span>Let the family lead add and correct my records for me</span></Label> : null}
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || !changed}>Save my choice</Button>{changed ? <Button type="button" variant="ghost" onClick={() => { setSharing(v.me.sharing); setLeadMayEdit(v.me.leadMayEdit); }}>Undo</Button> : null}</div>
    </form>

    {v.family.isLead ? <form className="space-y-3 rounded-lg border p-4" onSubmit={e => { e.preventDefault(); void run(async () => { await add({ data: { familyId, name: form.name, relationship: form.relationship, email: form.email.trim() || null } }); setForm({ name: '', relationship: 'spouse', email: '' }); }, form.email.trim() ? 'Added. They will see the invitation on their own page when they sign in.' : 'Family member added'); }}>
      <h4 className="text-lg font-semibold">Add a family member</h4>
      <div className="grid gap-3 sm:grid-cols-3">
        <Label className="grid gap-1.5 text-base font-medium">Name<Input required maxLength={160} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Label>
        <div className="grid gap-1.5"><Label className="text-base font-medium" htmlFor="family-relationship">Relationship</Label><Select value={form.relationship} onValueChange={x => setForm({ ...form, relationship: x as typeof form.relationship })}><SelectTrigger id="family-relationship"><SelectValue /></SelectTrigger><SelectContent>{RELATIONSHIPS.map(r => <SelectItem key={r} value={r}>{RELATIONSHIP_LABELS[r]}</SelectItem>)}</SelectContent></Select></div>
        <Label className="grid gap-1.5 text-base font-medium">Email (optional)<Input type="email" maxLength={254} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></Label>
      </div>
      <p className="text-sm text-muted-foreground">Leave the email blank for a child or anyone who will not sign in. With an email, the person is invited and must join before anything of theirs can be shared.</p>
      <Button type="submit" disabled={busy}>Add to family</Button>
    </form> : <Button variant="outline" disabled={busy} onClick={() => { if (window.confirm(`Leave ${v.family.name}? Your own records are not changed, and the family will no longer see them.`)) void run(() => remove({ data: { familyId, memberId: v.me.memberId } }), 'You left the family'); }}>Leave this family</Button>}
    {itemFor ? <LeadItemDialog familyId={familyId} member={itemFor} onClose={() => setItemFor(null)} refresh={refresh} /> : null}
  </div>;
}

function LeadItemDialog({ familyId, member, onClose, refresh }: { familyId: string; member: Member; onClose: () => void; refresh: () => Promise<unknown> }) {
  const save = useServerFn(saveHoldingForFamilyMember);
  const [f, setF] = useState({ kind: HOLDING_CHOICES[0]!.key, name: '', value: '', currency: 'USD', asOf: today(), note: '' }), [busy, setBusy] = useState(false);
  const submit = async () => {
    const choice = HOLDING_CHOICES.find(c => c.key === f.kind) ?? HOLDING_CHOICES[0]!;
    const valueCents = f.value.trim() === '' ? null : Math.round(Number(f.value.replace(/[$,\s]/g, '')) * 100);
    if (valueCents !== null && (!Number.isFinite(valueCents) || valueCents < 0)) { toast.error('Enter the value as a number.'); return; }
    setBusy(true);
    try { await save({ data: { familyId, memberId: member.id, name: f.name, assetClass: choice.assetClass, currency: f.currency, valueCents, asOf: f.asOf, sourceNote: f.note } }); await refresh(); toast.success(`Added to ${member.name}'s records`); onClose(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={o => { if (!o) onClose(); }}><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg"><DialogHeader><DialogTitle className="text-xl">Add an item for {member.name}</DialogTitle><DialogDescription className="text-base">{member.name} allowed the family lead to add records. It is saved as their record, and their history shows you added it.</DialogDescription></DialogHeader>
    <form className="grid gap-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <div className="grid gap-1.5"><Label className="text-base font-medium" htmlFor="lead-item-kind">What is it?</Label><Select value={f.kind} onValueChange={x => setF({ ...f, kind: x })}><SelectTrigger id="lead-item-kind"><SelectValue /></SelectTrigger><SelectContent>{HOLDING_CHOICES.map(c => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}</SelectContent></Select></div>
      <Label className="grid gap-1.5 text-base font-medium">Name<Input required maxLength={160} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Label>
      <div className="grid gap-4 sm:grid-cols-2"><Label className="grid gap-1.5 text-base font-medium">Value<Input inputMode="decimal" value={f.value} onChange={e => setF({ ...f, value: e.target.value })} placeholder="Leave blank if unknown" /></Label><Label className="grid gap-1.5 text-base font-medium">Value date<Input required type="date" max={today()} value={f.asOf} onChange={e => setF({ ...f, asOf: e.target.value })} /></Label></div>
      <Label className="grid gap-1.5 text-base font-medium">Where the value comes from<Input required minLength={3} maxLength={900} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></Label>
      <Button type="submit" size="lg" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
    </form></DialogContent></Dialog>;
}
