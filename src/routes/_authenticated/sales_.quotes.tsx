import { SearchablePeoplePicker } from "@/components/ui/searchable-people-picker";
import { SalesDealDocsTabs } from "@/components/sales-deal-docs-tabs";
import { DealPicker } from "@/components/sales/deal-picker";
import { getAboutHarmoniousText, getSalesDocumentOptions } from "@/lib/sales-documents.functions";
import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { BILLING_FREQUENCIES } from "@/lib/invoice-schedule-model";
import { changeQuoteBilling, changeRoasWhiteGloveBilling, hasRoasWhiteGloveCadences, defaultQuoteBilling, normalizeQuoteBilling, recurringQuoteRate } from "@/lib/quote-billing";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SPV_TXN_KEY_PREFIX, feeGroup, FEE_GROUP_LABEL, type FeeGroup } from "@/lib/spv-transaction-pricing";
import { SERVICE_LADDERS, adminQuoteKey, ADMIN_QUOTE_KEY_PREFIX, type LadderProduct } from "@/lib/service-ladders";
import { standardInclusions } from "@/lib/service-inclusions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addQuoteClientContact, createQuoteClient, draftQuoteFromSow, getQuoteCatalog, listSalesQuotes, listSowsForQuote, saveSalesQuote } from "@/lib/sales-hub.functions";
import { QUOTE_STATUS_LABEL } from "@/lib/sales-model";
import type { QuoteLineInput } from "@/lib/sales-model";
import { Panel, money } from "@/components/sales/sales-ui";
import { BookkeepingConfigurator } from "@/components/sales/bookkeeping-configurator";
import { getBookkeepingConfiguration } from "@/lib/bookkeeping.functions";
import { BOOKKEEPING_KEY, type BookkeepingInput } from "@/lib/bookkeeping-model";
import { BOOKKEEPING_OPTIONS } from "@/lib/bookkeeping-options";
import { Switch } from "@/components/ui/switch";
import { FoundationConfigurator } from "@/components/sales/foundation-configurator";
import { isFoundationKey, type ComponentKey } from "@/lib/foundation-admin-model";
import { isQuoteSectionShown, quoteLockFacts, quoteSectionBody, quoteSectionDef, sanitizeQuoteSections } from "@/lib/quote-sections-model";
import type { Section } from "@/lib/sales-documents-model";
import { customQuoteLine, isCustomServiceKey, priceCustomLine, releaseOf } from "@/lib/custom-service-model";
import { CustomServiceForm } from "@/components/sales/custom-service-form";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/sales_/quotes")({
  head: () => ({
    meta: [
      { title: "Quotes | Harmonious Sales" },
      { name: "description", content: "Build quotes from the Harmonious rate card, get approval and turn them into SOW and MSA agreements." },
      { property: "og:title", content: "Quotes | Harmonious Sales" },
      { property: "og:description", content: "Draft, approve, send and sign quotes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: QuotesPage,
});

function QuotesPage() {
  const load = useServerFn(listSalesQuotes);
  const q = useQuery({ queryKey: ["sales-quotes"], queryFn: () => load() });
  const [building, setBuilding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const all = (q.data?.quotes ?? []) as any[];
  const archivedCount = all.filter((r) => r.archived_at).length;
  const shown = all.filter((r) => showArchived ? !!r.archived_at : !r.archived_at);
  return (
    <main className="mx-auto max-w-none space-y-6 px-4 py-10">
      <SalesDealDocsTabs />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-3xl">Quotes</h1><p className="mt-1 text-sm text-muted-foreground">Draft → Approval → Sent → Signed. Approved quotes become SOW (and MSA) drafts in the existing agreement flow. To build a quote, proposal, MSA and SOW in one place, use <Link to="/sales/documents" className="underline">Proposals &amp; RFPs</Link>.</p></div>
        {q.data?.canDraft && <Button onClick={() => setBuilding(true)}>New quote</Button>}
      </div>
      {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
      {building && <QuoteBuilder onCancel={() => setBuilding(false)} />}
      {q.data?.canDraft && <FromSow />}
      <Panel title={showArchived ? "Archived quotes" : "All quotes"}>
        {(archivedCount > 0 || showArchived) && <div className="mb-3"><Button size="sm" variant="ghost" onClick={() => setShowArchived(!showArchived)}>{showArchived ? "Back to active quotes" : `Show archived (${archivedCount})`}</Button></div>}
        <Table>
          <TableHeader><TableRow><TableHead>Quote</TableHead><TableHead>Client</TableHead><TableHead>Fund</TableHead><TableHead>Owner</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
          <TableBody>
            {shown.map((r: any) => (
              <TableRow key={r.id}>
                <TableCell><Link to="/sales/quotes/$id" params={{ id: r.id }} className="font-medium text-foreground hover:underline">Q-{r.quote_number} v{r.version} · {r.title}</Link></TableCell>
                <TableCell>{r.clientName ?? "-"}</TableCell>
                <TableCell>{r.fundName ?? "-"}</TableCell>
                <TableCell>{r.ownerName}</TableCell>
                <TableCell><Badge variant={r.status === "signed" ? "default" : "secondary"}>{QUOTE_STATUS_LABEL[r.status] ?? r.status}</Badge>{r.needs_exec_approval && r.status === "pending_approval" && <Badge variant="outline" className="ml-1">CEO/CRO</Badge>}</TableCell>
                <TableCell className="text-right">{money(r.total_cents)}</TableCell>
              </TableRow>
            ))}
            {q.data && !q.data.quotes.length && <TableRow><TableCell colSpan={6} className="text-muted-foreground">No quotes yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Panel>
    </main>
  );
}

function FromSow() {
  const nav = useNavigate();
  const [clientId, setClientId] = useState<string | null>(null);
  const [sowId, setSowId] = useState<string | null>(null);
  const cat = useServerFn(getQuoteCatalog);
  const c = useQuery({ queryKey: ["quote-catalog", null], queryFn: () => cat({ data: { clientId: null } }) });
  const sowFn = useServerFn(listSowsForQuote);
  const sows = useQuery({ queryKey: ["quote-sows", clientId], enabled: !!clientId, queryFn: () => sowFn({ data: { clientId: clientId! } }) });
  const draft = useServerFn(draftQuoteFromSow);
  const m = useMutation({ mutationFn: () => draft({ data: { sowId: sowId! } }), onSuccess: (r) => { toast.success("Quote drafted from SOW"); nav({ to: "/sales/quotes/$id", params: { id: r.id } }); }, onError: (e: Error) => toast.error(e.message) });
  return (
    <Panel title="Draft a quote from an SOW">
      <div className="flex flex-wrap gap-2">
        <SearchablePeoplePicker value={clientId ?? ""} onValueChange={(v) => { setClientId(v); setSowId(null); }}>
          <SelectTrigger className="w-64"><SelectValue placeholder="Client" /></SelectTrigger>
          <SelectContent>{(c.data?.clients ?? []).map((cl: any) => <SelectItem key={cl.id} value={cl.id}>{cl.legal_name}</SelectItem>)}</SelectContent>
        </SearchablePeoplePicker>
        <Select value={sowId ?? ""} onValueChange={setSowId} disabled={!clientId}>
          <SelectTrigger className="w-72"><SelectValue placeholder={clientId && sows.data && !sows.data.length ? "No SOWs for this client" : "SOW"} /></SelectTrigger>
          <SelectContent>{(sows.data ?? []).map((s: any) => <SelectItem key={s.id} value={s.id}>{s.title} · {s.status}</SelectItem>)}</SelectContent>
        </Select>
        <Button onClick={() => m.mutate()} disabled={!sowId || m.isPending}>Draft quote</Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Services are copied from the SOW and re-checked against the current rate card.</p>
    </Panel>
  );
}

type Line = QuoteLineInput;

/** Product first, then only the levels valid for that product. */
function AdminLevelPicker({ onAdd, lines }: { onAdd: (key: string) => void; lines: any[] }) {
  const [product, setProduct] = useState<LadderProduct | "">("");
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <Select value="" onValueChange={onAdd}>
        <SelectTrigger className="w-72"><SelectValue placeholder="Harmonized SPV (by raise)" /></SelectTrigger>
        <SelectContent>{lines.filter((l) => String(l.serviceKey).startsWith(SPV_TXN_KEY_PREFIX)).map((l) => <SelectItem key={l.serviceKey} value={l.serviceKey}>{l.label} · ${(l.baselineCents / 100).toLocaleString("en-US")}</SelectItem>)}</SelectContent>
      </Select>
      <Select value={product} onValueChange={(v) => setProduct(v as LadderProduct)}>
        <SelectTrigger className="w-56"><SelectValue placeholder="Administration product" /></SelectTrigger>
        <SelectContent>{(Object.keys(SERVICE_LADDERS) as LadderProduct[]).map((p) => <SelectItem key={p} value={p}>{SERVICE_LADDERS[p].label}</SelectItem>)}</SelectContent>
      </Select>
      <Select value="" onValueChange={onAdd} disabled={!product}>
        <SelectTrigger className="w-72"><SelectValue placeholder="Service level" /></SelectTrigger>
        <SelectContent>{product ? SERVICE_LADDERS[product].levels.map((l) => {
          const line = lines.find((x) => x.serviceKey === adminQuoteKey(product, l.level));
          return line ? <SelectItem key={l.level} value={line.serviceKey}>{l.name} · {line.baselineCents ? `$${(line.baselineCents / 100).toLocaleString("en-US")}` : (line as any).priceMissing ? "Not quoted yet" : "Included"}</SelectItem> : null;
        }) : null}</SelectContent>
      </Select>
    </div>
  );
}

export function QuoteBuilder({ onCancel, initial }: { onCancel: () => void; initial?: { id: string; title: string; clientId: string | null; contactId?: string | null; billingContactId?: string | null; offeringId?: string | null; dealId?: string | null; validUntil: string | null; notes: string | null; expectedUpdatedAt?: string; sections?: unknown; lines: Line[] } }) {
  const qc = useQueryClient();
  const [dealId, setDealId] = useState<string>(initial?.dealId ?? "");
  const optFn = useServerFn(getSalesDocumentOptions);
  const opts = useQuery({ queryKey: ["sales-document-options"], queryFn: () => optFn() });
  const nav = useNavigate();
  const [clientId, setClientId] = useState<string | null>(initial?.clientId ?? null);
  const [offeringId, setOfferingId] = useState<string | null>(initial?.offeringId ?? null);
  const [signerId, setSignerId] = useState<string | null>(initial?.contactId ?? null);
  const [payerId, setPayerId] = useState<string | null>(initial?.billingContactId ?? null);
  const [newClient, setNewClient] = useState<string | null>(null);
  const [newContact, setNewContact] = useState<{ for: "sign" | "pay"; name: string; email: string } | null>(null);
  const createClientFn = useServerFn(createQuoteClient);
  const addContactFn = useServerFn(addQuoteClientContact);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [validUntil, setValidUntil] = useState(initial?.validUntil ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [sections, setSections] = useState<Section[]>(() => sanitizeQuoteSections(initial?.sections ?? null));
  const [lines, setLines] = useState<Line[]>(initial?.lines ?? []);
  const [openDetails, setOpenDetails] = useState<number | null>(null);
  const [showBookkeeping, setShowBookkeeping] = useState(false);
  const [showFoundation, setShowFoundation] = useState(false);
  const [foundationStart, setFoundationStart] = useState<ComponentKey | null>(null);
  const [writingCustom, setWritingCustom] = useState(false);
  const loadBookkeeping = useServerFn(getBookkeepingConfiguration);
  const bookkeeping = useQuery({ queryKey: ["bookkeeping-proposed-configuration"], queryFn: () => loadBookkeeping(), enabled: showBookkeeping });
  const cat = useServerFn(getQuoteCatalog);
  const c = useQuery({ queryKey: ["quote-catalog", clientId], queryFn: () => cat({ data: { clientId } }) });
  const save = useServerFn(saveSalesQuote);
  const m = useMutation({
    mutationFn: () => save({ data: { id: initial?.id ?? null, title, clientId, contactId: signerId, billingContactId: payerId, offeringId, dealId: dealId || null, validUntil: validUntil || null, notes: notes || null, expectedUpdatedAt: initial?.expectedUpdatedAt, sections, lines } }),
    onSuccess: (r) => { toast.success("Quote saved"); qc.invalidateQueries(); onCancel(); nav({ to: "/sales/quotes/$id", params: { id: r.id } }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const aboutFn = useServerFn(getAboutHarmoniousText);
  const about = useQuery({ queryKey: ["about-harmonious-text"], queryFn: () => aboutFn() });
  const clientName = (c.data?.clients ?? []).find((x: any) => x.id === clientId)?.legal_name ?? null;
  const facts = quoteLockFacts({ organization: clientName, contactName: null, lines });
  const displayLines = lines.map(l => {
    if (isCustomServiceKey(l.serviceKey)) {
      const svc = (c.data?.customServices ?? []).find((x: any) => x.serviceKey === l.serviceKey);
      const release = svc ? releaseOf(svc) : null;
      if (!release || !(l.unitCents > 0)) return { ...l, baselineUnitCents: l.unitCents };
      return { ...l, baselineUnitCents: priceCustomLine(l, l.label, release).baselineUnitCents };
    }
    const rate = c.data?.lines.find((r: any) => r.serviceKey === l.serviceKey);
    return rate && !l.bookkeeping ? normalizeQuoteBilling(l, rate) : l;
  });
  const total = displayLines.reduce((s, l) => s + Math.round(l.quantity * l.unitCents), 0);
  const baseline = displayLines.reduce((s, l) => s + Math.round(l.quantity * l.baselineUnitCents), 0);
  const belowBaseline = displayLines.some(l => l.unitCents < l.baselineUnitCents);
  const add = (key: string) => {
    const it = c.data?.lines.find((l: any) => l.serviceKey === key);
    if (it) { const std = standardInclusions(it.serviceKey); const billingFrequency = defaultQuoteBilling(it); const added = normalizeQuoteBilling({ serviceKey: it.serviceKey, label: it.label, quantity: 1, unitCents: it.baselineCents, baselineUnitCents: it.baselineCents, billingFrequency, details: std ? { included: std.included, excluded: std.excluded } : undefined }, it); setLines([...lines, { ...added, unitCents: added.baselineUnitCents }]); }
  };
  const addCustom = (id: string) => {
    const svc = (c.data?.customServices ?? []).find((x: any) => x.id === id);
    if (svc && !lines.some((l) => l.serviceKey === svc.serviceKey)) setLines([...lines, customQuoteLine(svc)]);
  };
  const hasCustom = lines.some((l) => isCustomServiceKey(l.serviceKey) && !releaseOf((c.data?.customServices ?? []).find((x: any) => x.serviceKey === l.serviceKey) ?? {}));
  return (
    <Panel title={initial ? "Edit quote" : "New quote"}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Input placeholder="Quote title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <SearchablePeoplePicker value={clientId ?? "none"} onValueChange={(v) => { if (v === "__new") { setNewClient(""); return; } setClientId(v === "none" ? null : v); setOfferingId(null); setSignerId(null); setPayerId(null); setLines(previous => previous.filter(l => !l.bookkeeping && !(l.foundation && l.foundation.clientEntityId))); setShowFoundation(false); }}>
          <SelectTrigger aria-label="Client"><SelectValue placeholder="Client" /></SelectTrigger>
          <SelectContent><SelectItem value="none">Choose client…</SelectItem><SelectItem value="__new">+ Add new client</SelectItem>{(c.data?.clients ?? []).map((cl: any) => <SelectItem key={cl.id} value={cl.id}>{cl.legal_name}</SelectItem>)}</SelectContent>
        </SearchablePeoplePicker>
        <Select value={offeringId ?? "none"} onValueChange={(v) => setOfferingId(v === "none" ? null : v)} disabled={!clientId}>
          <SelectTrigger aria-label="Fund"><SelectValue placeholder="Fund" /></SelectTrigger>
          <SelectContent><SelectItem value="none">{clientId && !(c.data?.funds ?? []).length ? "No funds for this client" : "No fund (client-wide)"}</SelectItem>{(c.data?.funds ?? []).map((o: any) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
        </Select>
        <Input type="date" aria-label="Valid until" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
      </div>
      {newClient !== null && <div className="mt-3 flex flex-wrap items-end gap-2">
        <div className="min-w-64 flex-1 space-y-1 text-sm"><span>New client name</span><Input autoFocus value={newClient} onChange={(e) => setNewClient(e.target.value)} placeholder="Legal name" /></div>
        <Button size="sm" disabled={newClient.trim().length < 2} onClick={async () => { try { const r = await createClientFn({ data: { name: newClient } }); await qc.invalidateQueries({ queryKey: ["quote-catalog"] }); setClientId(r.id); setOfferingId(null); setSignerId(null); setPayerId(null); setNewClient(null); toast.success(r.reused ? `Using existing client ${r.name}` : `Added ${r.name}`); } catch (e) { toast.error((e as Error).message); } }}>Add client</Button>
        <Button size="sm" variant="ghost" onClick={() => setNewClient(null)}>Cancel</Button>
      </div>}
      {clientId && <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {(["sign", "pay"] as const).map((who) => {
          const value = who === "sign" ? signerId : payerId;
          const set = who === "sign" ? setSignerId : setPayerId;
          return <div key={who} className="space-y-1 text-sm"><span>{who === "sign" ? "Who signs" : "Who receives and pays the invoice"}</span>
            <Select value={value ?? "none"} onValueChange={(v) => { if (v === "__new") { setNewContact({ for: who, name: "", email: "" }); return; } set(v === "none" ? null : v); }}>
              <SelectTrigger aria-label={who === "sign" ? "Signer" : "Payer"}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">{who === "sign" ? "Choose signer…" : "Same as signer"}</SelectItem><SelectItem value="__new">+ Add new contact</SelectItem>{(c.data?.contacts ?? []).map((p: any) => <SelectItem key={p.id} value={p.id}>{p.full_name} · {p.email}</SelectItem>)}</SelectContent>
            </Select></div>;
        })}
      </div>}
      {clientId && newContact && <div className="mt-3 flex flex-wrap items-end gap-2">
        <div className="space-y-1 text-sm"><span>Full name</span><Input value={newContact.name} onChange={(e) => setNewContact({ ...newContact, name: e.target.value })} /></div>
        <div className="space-y-1 text-sm"><span>Email</span><Input type="email" value={newContact.email} onChange={(e) => setNewContact({ ...newContact, email: e.target.value })} /></div>
        <Button size="sm" disabled={newContact.name.trim().length < 2 || !newContact.email.includes("@")} onClick={async () => { try { const r = await addContactFn({ data: { clientId, fullName: newContact.name, email: newContact.email } }); await qc.invalidateQueries({ queryKey: ["quote-catalog", clientId] }); (newContact.for === "sign" ? setSignerId : setPayerId)(r.id); setNewContact(null); toast.success(`Added ${r.full_name}`); } catch (e) { toast.error((e as Error).message); } }}>Add {newContact.for === "sign" ? "signer" : "payer"}</Button>
        <Button size="sm" variant="ghost" onClick={() => setNewContact(null)}>Cancel</Button>
      </div>}
      <div className="mt-3 max-w-xl space-y-1 text-sm"><span>Deal</span>
        <DealPicker deals={opts.data?.deals ?? []} value={dealId} clientId={clientId} contactId={signerId} defaultTitle={title}
          onChange={(d) => { setDealId(d?.id ?? ""); if (d?.client_id && !clientId) setClientId(d.client_id); }} /></div>
      <AdminLevelPicker onAdd={add} lines={c.data?.lines ?? []} />
      <div className="mt-4">
        <Button variant="outline" onClick={() => setShowBookkeeping(v => !v)}>{showBookkeeping ? "Close bookkeeping" : "Configure Bookkeeping"}</Button>
        {<Button variant="outline" className="ml-2" onClick={() => setShowFoundation(v => !v)}>{showFoundation ? "Close Foundation Administration" : "Configure Foundation Administration"}</Button>}
        {showFoundation && <FoundationConfigurator key={foundationStart ?? "default"} initialComponent={foundationStart} clientId={clientId} rateCents={(key) => { const r = c.data?.lines.find((x: any) => x.serviceKey === key); return r && Number(r.baselineCents) > 0 ? Number(r.baselineCents) : null; }} onAdd={(line) => { setLines(previous => [...previous, line]); setShowFoundation(false); }} onClose={() => { setShowFoundation(false); setFoundationStart(null); }} />}
        {showBookkeeping && bookkeeping.error && <p className="mt-2 text-sm text-destructive">{(bookkeeping.error as Error).message}</p>}
        {showBookkeeping && bookkeeping.data && <BookkeepingConfigurator configuration={bookkeeping.data.configuration} versionId={bookkeeping.data.versionId} clientId={clientId} onAdd={(input, invoiceCents) => { setLines(previous => [...previous, { serviceKey: BOOKKEEPING_KEY, label: `Bookkeeping · ${BOOKKEEPING_OPTIONS[input.option].name}`, quantity: 1, unitCents: invoiceCents, baselineUnitCents: invoiceCents, billingFrequency: input.billing, firstBillOn: input.effectiveOn, bookkeeping: input }]); setShowBookkeeping(false); }} />}
        <Select value="" onValueChange={add}><SelectTrigger className="w-72"><SelectValue placeholder="Add a service from the rate card" /></SelectTrigger>
          <SelectContent>{(c.data?.lines ?? []).filter((l: any) => !String(l.serviceKey).startsWith(ADMIN_QUOTE_KEY_PREFIX) && !String(l.serviceKey).startsWith(SPV_TXN_KEY_PREFIX)).map((l: any) => <SelectItem key={l.serviceKey} value={l.serviceKey}>{l.label} · {money(l.baselineCents)}</SelectItem>)}</SelectContent></Select>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Select value="" onValueChange={addCustom}><SelectTrigger className="w-72" aria-label="Add a custom service"><SelectValue placeholder={(c.data?.customServices ?? []).length ? "Add a custom service" : "No custom services yet"} /></SelectTrigger>
            <SelectContent>{(c.data?.customServices ?? []).map((x: any) => <SelectItem key={x.id} value={x.id}>{x.name}{releaseOf(x) ? ` · standard ${money(x.listPriceCents)}` : x.suggestedPriceCents ? ` · suggested ${money(x.suggestedPriceCents)}` : ""}</SelectItem>)}</SelectContent></Select>
          <Button type="button" variant="outline" onClick={() => setWritingCustom(true)}>Write a new custom service</Button>
        </div>
        <Dialog open={writingCustom} onOpenChange={setWritingCustom}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader><DialogTitle>New custom service</DialogTitle></DialogHeader>
            <CustomServiceForm onCancel={() => setWritingCustom(false)} onSaved={async (r) => {
              setWritingCustom(false);
              const fresh: any = await qc.fetchQuery({ queryKey: ["quote-catalog", clientId], queryFn: () => cat({ data: { clientId } }) });
              const svc = (fresh?.customServices ?? []).find((x: any) => x.id === r.id);
              if (svc) setLines((prev) => prev.some((l) => l.serviceKey === svc.serviceKey) ? prev : [...prev, customQuoteLine(svc)]);
            }} />
          </DialogContent>
        </Dialog>
      </div>
      <Table className="mt-3">
        <TableHeader><TableRow><TableHead>Service</TableHead><TableHead className="w-24">Qty</TableHead><TableHead className="w-36">Price ($)</TableHead><TableHead className="w-32">Billed</TableHead><TableHead className="w-36">First bill</TableHead><TableHead className="text-right">Rate card</TableHead><TableHead className="text-right">Line</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>
          {(["one_time", "annual", "event"] as FeeGroup[]).flatMap((g) => {
            const rows = displayLines.map((l, i) => ({ l, i })).filter(({ l }) => {
              const rate = c.data?.lines.find((x: any) => x.serviceKey === l.serviceKey);
              if (l.foundation || isCustomServiceKey(l.serviceKey)) return ((l.billingFrequency ?? "one_time") === "one_time" ? "one_time" : "annual") === g;
              return (rate && recurringQuoteRate(rate) ? "annual" : feeGroup(l.serviceKey, rate?.pricingModel)) === g;
            });
            if (!rows.length) return [];
            const sub = rows.reduce((s, { l }) => s + l.quantity * l.unitCents, 0);
            return [<TableRow key={`h-${g}`}><TableCell colSpan={6} className="bg-muted/40 text-xs font-semibold uppercase tracking-wide">{g === "annual" ? "Recurring fees" : FEE_GROUP_LABEL[g]}</TableCell><TableCell className="bg-muted/40 text-right text-xs font-semibold">{money(sub)}</TableCell><TableCell className="bg-muted/40" /></TableRow>,
              ...rows.flatMap(({ l, i }) => [
            <TableRow key={i}>
              <TableCell>{l.label}{isFoundationKey(l.serviceKey) && !l.foundation && <><span className="ml-2 text-xs text-muted-foreground">Details collected at onboarding</span><Button type="button" size="sm" variant="ghost" className="ml-1 h-7 px-2 text-xs" onClick={() => { setLines(lines.filter((_, j) => j !== i)); setFoundationStart(l.serviceKey.split(":")[1] as ComponentKey); setShowFoundation(true); }}>Add details now (optional)</Button></>}</TableCell>
              <TableCell><Input disabled={!!l.bookkeeping || !!l.foundation} inputMode="decimal" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: Number(e.target.value) || 0 } : x)))} /></TableCell>
              <TableCell><Input disabled={!!l.bookkeeping || !!l.foundation} inputMode="decimal" value={l.unitCents / 100} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitCents: Math.round((Number(e.target.value) || 0) * 100) } : x)))} /></TableCell>
              <TableCell><Select disabled={!!l.bookkeeping || !!l.foundation} value={l.billingFrequency ?? "one_time"} onValueChange={(value) => {
                const frequency = BILLING_FREQUENCIES.find(f => f.id === value)?.id;
                if (!frequency) return;
                const rate = c.data?.lines.find((r: any) => r.serviceKey === l.serviceKey);
                setLines(lines.map((x, j) => j === i ? rate ? hasRoasWhiteGloveCadences(offeringId, l.serviceKey) ? changeRoasWhiteGloveBilling(l, rate, frequency) : changeQuoteBilling(l, rate, frequency) : { ...x, billingFrequency: frequency } : x));
              }}><SelectTrigger aria-label={`Billing frequency for ${l.label}`}><SelectValue /></SelectTrigger><SelectContent>{BILLING_FREQUENCIES.filter(f => {
                const rate = c.data?.lines.find((r: any) => r.serviceKey === l.serviceKey);
                return !rate || !recurringQuoteRate(rate) || f.id === "quarterly" || f.id === "annual" || f.id === l.billingFrequency || f.id === "monthly" && hasRoasWhiteGloveCadences(offeringId, l.serviceKey);
              }).map(f => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}</SelectContent></Select></TableCell>
              <TableCell><Input disabled={!!l.bookkeeping || !!l.foundation} type="date" aria-label="First billing date" value={l.firstBillOn ?? ""} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, firstBillOn: e.target.value || null } : x)))} /></TableCell>
              <TableCell className="text-right text-muted-foreground">{isCustomServiceKey(l.serviceKey) ? (() => {
                const svc = (c.data?.customServices ?? []).find((x: any) => x.serviceKey === l.serviceKey);
                const release = svc ? releaseOf(svc) : null;
                if (!release) return <Badge variant="outline">Custom · needs CEO or CRO</Badge>;
                if ((l.billingFrequency ?? release.listBilling) !== release.listBilling) return <Badge variant="outline">Different billing · needs CEO or CRO</Badge>;
                return <>{money(release.listPriceCents)}{l.unitCents < release.listPriceCents && <Badge variant="destructive" className="ml-1">Discount</Badge>}</>;
              })() : l.foundation && !c.data?.lines.some((x: any) => x.serviceKey === l.serviceKey && Number(x.baselineCents) > 0) ? <Badge variant="outline">Negotiated · needs CEO or CRO</Badge> : <>{money(l.baselineUnitCents)}{l.unitCents < l.baselineUnitCents && <Badge variant="destructive" className="ml-1">Discount</Badge>}</>}</TableCell>
              <TableCell className="text-right">{money(l.quantity * l.unitCents)}{l.billingFrequency && l.billingFrequency !== "one_time" && <span className="block text-xs text-muted-foreground">per {l.billingFrequency === "annual" ? "year" : l.billingFrequency === "quarterly" ? "quarter" : "month"}</span>}</TableCell>
              <TableCell className="whitespace-nowrap">
                <Button size="sm" variant="ghost" onClick={() => setOpenDetails(openDetails === i ? null : i)}>{l.details ? "Details ✓" : "Details"}</Button>
                <Button size="sm" variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</Button>
              </TableCell>
            </TableRow>,
            ...(openDetails === i ? [<TableRow key={`d-${i}`}><TableCell colSpan={8} className="bg-muted/20">
              <div className="grid gap-3 py-1 sm:grid-cols-3">
                <div><Label>Extra scope detail (optional)</Label><Textarea rows={3} value={l.details?.scope ?? ""} placeholder="Anything specific to this engagement" onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, details: { ...x.details, scope: e.target.value } } : x))} /></div>
                <div><Label>What is included (one per line)</Label><Textarea rows={3} value={(l.details?.included ?? []).join("\n")} placeholder="Monthly NAV report&#10;Investor portal access" onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, details: { ...x.details, included: e.target.value.split("\n") } } : x))} /></div>
                <div><Label>Explicitly not included (one per line)</Label><Textarea rows={3} value={(l.details?.excluded ?? []).join("\n")} placeholder="Audit representation&#10;Tax advice" onChange={(e) => setLines(lines.map((x, j) => j === i ? { ...x, details: { ...x.details, excluded: e.target.value.split("\n") } } : x))} /></div>
              </div>
              <p className="text-xs text-muted-foreground">This wording appears under the service on the proposal and the Statement of Work the client signs.</p>
            </TableCell></TableRow>] : []),
          ])];
          })}
        </TableBody>
      </Table>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">Rate card {money(baseline)} · Quote <span className="font-semibold text-foreground">{money(total)}</span>{belowBaseline && " · below rate card: needs CEO or CRO approval"}{lines.some(l => l.foundation) && " · Foundation Administration pricing needs CEO or CRO approval and can't be sent until released"}{hasCustom && " · custom services have no rate card price and need CEO or CRO approval"}</span>
        <Input className="max-w-sm" placeholder="Notes for the approver" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      <div className="mt-4 rounded-lg border bg-card p-4">
        <h3 className="font-heading font-semibold">Sections shown to the client</h3>
        <p className="mt-1 text-xs text-muted-foreground">Every part of the quote has a switch. Switching one off hides it from the client, the wording is kept, nothing is deleted.</p>
        <div className="mt-3 space-y-2">
          {sections.map((s, i) => {
            const def = quoteSectionDef(s.key);
            const shown = isQuoteSectionShown(s);
            const preview = (def?.generated ? quoteSectionBody(s, facts, about.data?.body ?? null) : s.key === "notes" ? notes : s.body).trim();
            return (
              <div key={s.key} className={`rounded-lg border p-3 ${shown ? "" : "opacity-60"}`}>
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0"><span className="font-medium">{s.title}</span><span className="ml-2 text-xs text-muted-foreground">{def?.hint}</span></span>
                  <Switch aria-label={`Show ${s.title} to the client`} checked={shown} onCheckedChange={(v) => setSections(sections.map((x, j) => (j === i ? { ...x, included: v } : x)))} />
                </label>
                {shown && (s.key === "timeline" || s.key === "next") ? (
                  <Textarea rows={3} className="mt-2" placeholder={`What the client should see under ${s.title.toLowerCase()}`} value={s.body} onChange={(e) => setSections(sections.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
                ) : shown ? (
                  <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{preview || "Nothing written yet."}</p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-4 flex gap-2"><Button onClick={() => m.mutate()} disabled={m.isPending || !lines.length}>Save draft</Button><Button variant="ghost" onClick={onCancel}>Cancel</Button></div>
    </Panel>
  );
}
