import { invalidateFund } from "@/lib/fund-query-keys";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown, ChevronUp, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { guidedSetupFn, staffSaveSetupFn } from "@/lib/fund-setup-guided.functions";
import { submitFundInfoFn } from "@/lib/fund-manager-submissions.functions";
import { FUND_TYPES, structureForFundType } from "@/lib/fund-setup-canonical";
import { sectionApplies, type FundStructure } from "@/lib/fund-setup-model";
import { BankBox, EditSheet, EinBox, SummaryBox } from "@/components/fund-setup-boxes";
import { fieldSectionComplete } from "@/lib/fund-setup-complete";
import { fundEinFn } from "@/lib/fund-tabs.functions";
import { History } from "@/components/fund-manager-setup-loader";
import { FundSignatoriesCard } from "@/components/fund-signatories-card";
import { OfferingDocumentsSetup } from "@/components/offering-documents-setup";
import { FORM_SECTIONS, changedBySection, type FieldDef } from "@/lib/fund-setup-form-model";

import { FundOriginControl } from "@/components/fund-origin-control";
import { FormationEvidenceSection } from "@/components/fund-setup-extras";
import { FundW9Card } from "@/components/fund-w9-card";
import { FundTeamAccessBox } from "@/components/fund-team-access-box";
import { FundInitialContact } from "@/components/fund-initial-contact";
import { FundDocumentsHub } from "@/components/fund-documents-hub";
import { Link } from "@tanstack/react-router";
import { FundClassSummary } from "@/components/fund-class-summary";
import { FundQuestionSectionCard } from "@/components/fund-question-section-card";
import { RequestAnswersHere, questionsLabel, requestCheckLabel, useSetupRequestCheck } from "@/components/setup-request-check";
import type { SetupPlace } from "@/lib/setup-request-check";
import { EconomicsCard } from "@/components/fund-setup-canonical";
import { fundSetupDetailsFn, getFundSetupOverview, saveFundSetupDetailsFn } from "@/lib/fund-setup-canonical.functions";
import { setupDetailsKey } from "@/components/fund-setup-more-details";
import { Textarea } from "@/components/ui/textarea";
import { clientNotesEdit } from "@/lib/fund-setup-form-model";
import { SeriesMasterFirstEntryHint, SeriesMasterJurisdiction, useSeriesMaster } from "@/components/series-master-jurisdiction";

type Mode = "staff" | "manager";

/**
 * One Fund Setup page for Harmonious staff and fund managers.
 * Mode only changes where Save goes: staff write to the fund record; managers submit for Harmonious review.
 * Every save is still authorized on the server.
 */
export function FundSetupForm({ offeringId, mode, staffExtras, workspace = false, formationAction }: { offeringId: string; mode: Mode; staffExtras?: React.ReactNode; workspace?: boolean; formationAction?: React.ReactNode }) {
  const qc = useQueryClient();
  const load = useServerFn(guidedSetupFn);
  const staffSave = useServerFn(staffSaveSetupFn);
  const submit = useServerFn(submitFundInfoFn);
  const loadDetails = useServerFn(fundSetupDetailsFn);
  const saveDetails = useServerFn(saveFundSetupDetailsFn);
  const detailsQuery = useQuery({ queryKey: setupDetailsKey(offeringId), queryFn: () => loadDetails({ data: { offeringId } }) });
  const q = useQuery({ queryKey: ["fund-setup-form", offeringId], queryFn: () => load({ data: { offeringId } }) });
  const d: any = q.data;
  const prior = useMemo<Record<string, string>>(() => ({ ...(d?.onFile?.fees_team ?? {}), ...(d?.onFile?.fund_details ?? {}) }), [d]);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({ basic: true, details: true, investment: true, jurisdiction: true });
  const [busy, setBusy] = useState(false);
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const isStaff = mode === "staff" && !!d?.isStaff;
  const notesPrior = detailsQuery.data?.details.client_notes ?? "";
  const detailPrior = (k: string) => String((detailsQuery.data?.details as Record<string, unknown> | undefined)?.[k] ?? "");
  // Setup-detail text kept inside a step's own Edit panel (one Edit per card).
  const STEP_TEXT: Record<string, [string, string]> = { basic: ["client_notes", "Notes from the client"], jurisdiction: ["series_master", "Series master details"] };
  const canEditNotes = isStaff && detailsQuery.data?.canEdit === true;
  const seriesMaster = useSeriesMaster(offeringId);
  const { check } = useSetupRequestCheck(offeringId);

  if (q.isPending) return <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">Loading setup…</div>;
  if (q.isError) return <div role="alert" className="rounded-xl border bg-card p-6 text-sm">{(q.error as Error).message}</div>;

  const showTargetAsset = sectionApplies(structureForFundType(prior["fundType"]) as FundStructure, "investment");
  const v = (k: string) => vals[k] ?? prior[k] ?? "";
  const set = (k: string, x: string) => setVals((s) => ({ ...s, [k]: x }));
  const stepOf = (s: string) => (d.steps as any[]).find((x) => x.step === s);
  const waiting = (s: string) => !isStaff && !d.directSetupEdits && stepOf(s)?.status === "waiting_harmonious";
  const returned = (s: string) => (d.items as any[]).find((i) => i.section === s && i.status !== "withdrawn")?.status === "returned" ? (d.items as any[]).find((i) => i.section === s && i.status !== "withdrawn") : null;
  const changes = changedBySection(vals, prior);
  const dirty = Object.keys(changes).length > 0 || (canEditNotes && (clientNotesEdit(vals, notesPrior) !== null || clientNotesEdit({ client_notes: vals["series_master"] as string }, detailPrior("series_master")) !== null && vals["series_master"] !== undefined));
  const refresh = () => { void invalidateFund(qc, offeringId); };

  // Saves all changes, or only one form section's fields when `keys` is given.
  const save = async (keys?: string[], label?: string) => {
    const picked = keys ? Object.fromEntries(Object.entries(vals).filter(([k]) => keys.includes(k))) : vals;
    const todo = changedBySection(picked, prior);
    const textEdits: Record<string, string> = {};
    if (canEditNotes) for (const [k] of Object.values(STEP_TEXT)) { const e = clientNotesEdit({ client_notes: picked[k] as string }, detailPrior(k)); if (picked[k] !== undefined && e !== null) textEdits[k] = e; }
    const notes = Object.keys(textEdits).length ? textEdits : null;
    if (!Object.keys(todo).length && notes === null) { toast.message("Nothing changed"); return false; }
    setBusy(true);
    const failed: string[] = [];
    const savedKeys: string[] = [];
    let reviewed = false;
    for (const [section, payload] of Object.entries(todo)) {
      try {
        if (isStaff) await staffSave({ data: { offeringId, section: section as any, payload } });
        else { const r: any = await submit({ data: { offeringId, section: section as any, payload } }); if (!r?.applied) reviewed = true; }
        savedKeys.push(...Object.keys(payload));
      } catch (e: any) { failed.push(e?.message ?? "Could not save"); }
    }
    if (notes !== null) {
      try {
        await saveDetails({ data: { offeringId, details: notes } });
        savedKeys.push(...Object.keys(notes));
        await qc.invalidateQueries({ queryKey: setupDetailsKey(offeringId) });
      } catch (e: any) { failed.push(e?.message ?? "Could not save client notes"); }
    }
    if (failed.length) toast.error(failed[0] ?? "Could not save");
    else toast.success(`${label ? `${label}: ` : ""}${isStaff || !reviewed ? "Saved to the fund record" : "Sent to Harmonious for review"}`);
    setVals((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !savedKeys.includes(k))));
    refresh();
    setBusy(false);
    return failed.length === 0;
  };

  const statusFor = (fields: FieldDef[], section?: string) => {
    if (section && waiting(section)) return <Chip tone="wait">Waiting on review</Chip>;
    const req = fields.filter((f) => f.required && !v(f.key).trim()).length;
    return req ? <Chip tone="miss">Missing {req}</Chip> : <Chip tone="done">Done</Chip>;
  };

  const renderField = (f: FieldDef) => {
    if (f.key === "jurisdiction" && seriesMaster?.jurisdiction) return <SeriesMasterJurisdiction offeringId={offeringId} master={seriesMaster} canChange={isStaff} />;
    const locked = !!f.section && waiting(f.section);
    const cls = "peer h-14 w-full rounded-xl border border-input bg-background px-4 pt-5 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-ring/30 disabled:opacity-60";
    const label = <span className="pointer-events-none absolute left-4 top-2 text-[11px] font-medium text-muted-foreground">{f.label}{f.required && " *"}</span>;
    if (f.multiline) return (
      <label className="relative block">
        <textarea className={`${cls.replace("h-14", "min-h-28")} resize-y py-4 pt-6`} rows={4} placeholder={f.placeholder} value={v(f.key)} disabled={locked || f.disabled} onChange={(e) => set(f.key, e.target.value)} />
        {label}
      </label>
    );
    if (f.options) return (
      <label className="relative block">
        <select className={`${cls} appearance-none pr-10`} value={v(f.key)} disabled={locked || f.disabled} onChange={(e) => set(f.key, e.target.value)}>
          <option value="">Select…</option>
          {(f.key === "fundType" ? FUND_TYPES.map((t) => [t, t] as const) : f.options).map(([val, l]) => <option key={val} value={val}>{l}</option>)}
        </select>
        {label}<ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      </label>
    );
    return <label className="relative block"><input className={cls} type={f.type ?? "text"} placeholder={f.placeholder} value={f.disabled ? f.fixed ?? "" : v(f.key)} disabled={locked || f.disabled} onChange={(e) => set(f.key, e.target.value)} />{label}</label>;
  };

  const fieldSection = (id: string) => {
    const s = FORM_SECTIONS.find((x) => x.id === id);
    if (!s) return null;
    const ret = returned("fund_details");
    const keys = [...s.fields.map((f) => f.key), ...(STEP_TEXT[id] && canEditNotes ? [STEP_TEXT[id]![0]] : [])];
    const changed = keys.some((k) => k in vals && (vals[k] ?? "") !== (k === STEP_TEXT[id]?.[0] ? detailPrior(k) : prior[k] ?? ""));
    const required = s.fields.filter((f) => f.required && !f.disabled).map((f) => f.key);
    const filled = s.fields.filter((f) => !f.disabled && String(prior[f.key] ?? "").trim()).length;
    const editable = s.fields.filter((f) => !f.disabled).length;
    const display = (f: FieldDef) => f.disabled ? f.fixed ?? "" : (f.options ? ((f.key === "fundType" ? FUND_TYPES.map((t) => [t, t] as const) : f.options).find(([val]) => val === prior[f.key])?.[1] ?? prior[f.key]) : prior[f.key]) ?? "";
    const saveBar = (after?: () => void) => (
      <div className="flex justify-end gap-2 pt-1">
        {changed && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setVals((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !keys.includes(k))))}>Cancel</Button>}
        <Button size="sm" disabled={!changed || busy} onClick={async () => { if (await save(keys, s.title)) after?.(); }}>{busy ? "Saving…" : isStaff || d.directSetupEdits ? "Save" : "Submit"}</Button>
      </div>
    );
    const fromRequest = <RequestAnswersHere offeringId={offeringId} places={[id as SetupPlace]} skipKeys={STEP_TEXT[id] ? [`d:${STEP_TEXT[id]![0]}`] : []} onSaved={refresh} />;
    const st = STEP_TEXT[id];
    const notesField = st && (detailsQuery.isPending ? <p className="text-sm text-muted-foreground">Loading {st[1].toLowerCase()}…</p> : detailsQuery.isError ? <p role="alert" className="text-sm text-destructive">{st[1]} could not be loaded.</p> : canEditNotes ? <label className="block space-y-2 text-sm"><span>{st[1]}</span><Textarea rows={4} maxLength={2000} value={vals[st[0]] ?? detailPrior(st[0])} disabled={busy} onChange={(e) => set(st[0], e.target.value)} /></label> : <div className="text-sm"><p className="text-xs text-muted-foreground">{st[1]}</p><p className="whitespace-pre-wrap break-words">{detailPrior(st[0]) || "Not given"}</p></div>);
    const fields = <div className="space-y-3">{s.fields.map((f) => <div key={f.key}>{renderField(f)}{f.key === "jurisdiction" && seriesMaster && !seriesMaster.jurisdiction && <SeriesMasterFirstEntryHint master={seriesMaster} />}</div>)}{notesField}</div>;
    const summaryRows: [string, React.ReactNode][] = s.fields.map((f) => [f.label, display(f)]);
    if (st) summaryRows.push([st[1], detailsQuery.isPending ? "Loading…" : detailsQuery.isError ? <span role="alert">{st[1]} could not be loaded.</span> : <span className="whitespace-pre-wrap">{detailPrior(st[0]) || "Not given"}</span>]);
    if (!ret && !waiting(s.fields[0]?.section ?? "") && fieldSectionComplete(required, prior, changed && editingSection !== id)) {
      return (
        <div key={id} className="[&:has(>[data-class-summary])>[data-fees-defaults]]:hidden">
          {id === "fees" && <FundClassSummary offeringId={offeringId} onEdit={() => setEditingSection(id)} />}
          <div data-fees-defaults={id === "fees" || undefined}>
          <SummaryBox title={s.title} rows={summaryRows} onEdit={() => setEditingSection(id)} footer={fromRequest} />
          </div>
          <EditSheet open={editingSection === id} onOpenChange={(o) => { if (!o) { setVals((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !keys.includes(k)))); setEditingSection(null); } }} title={s.title}>
            {!isStaff && !d.directSetupEdits && <p className="text-sm text-muted-foreground">An investor has signed or sent capital. Changes need Harmonious review.</p>}
            {fields}{saveBar(() => setEditingSection(null))}
          </EditSheet>
        </div>
      );
    }
    return (
      <>
      <SetupSection open={open} setOpen={setOpen} id={s.id} title={s.title} action={(id === "basic" || id === "jurisdiction") ? <Button size="sm" variant="outline" aria-label={`Edit ${s.title}`} onClick={() => { setOpen((cur) => ({ ...cur, [id]: false })); setEditingSection(id); }}><Pencil className="h-4 w-4" aria-hidden />Edit</Button> : undefined} status={<span className="flex items-center gap-2"><span className="hidden text-xs text-muted-foreground sm:inline">{filled} of {editable} filled in</span>{statusFor(s.fields, s.fields[0]?.section)}</span>}>
        {id === "basic" && ret && <p className="rounded-lg bg-muted p-3 text-sm">Harmonious returned this: {ret.review_note ?? "please review and resubmit."}</p>}
        {fields}{saveBar()}
        {fromRequest}
      </SetupSection>
      {(id === "basic" || id === "jurisdiction") && <EditSheet open={editingSection === id} onOpenChange={(isOpen) => { if (!isOpen) { setEditingSection(null); setOpen((cur) => ({ ...cur, [id]: true })); } }} title={s.title}>
        {!isStaff && !d.directSetupEdits && <p className="text-sm text-muted-foreground">An investor has signed or sent capital. Changes need Harmonious review.</p>}
        {fields}{saveBar(() => { setEditingSection(null); setOpen((cur) => ({ ...cur, [id]: true })); })}
      </EditSheet>}
      </>
    );
  };

  const allDone = d.launchPercent >= 100;

  return (
    <div className="space-y-4 bg-background">
      <FundOriginControl offeringId={offeringId} origin={d.fundOrigin} editable={isStaff} leadingAction={formationAction} />
      {fieldSection("basic")}
      {fieldSection("details")}
      {showTargetAsset && fieldSection("investment")}
      {fieldSection("jurisdiction")}
      <FormationEvidenceSection offeringId={offeringId} kinds={["formation", "certificate"]} />
      <EinBox offeringId={offeringId} onChanged={refresh} footer={<RequestAnswersHere offeringId={offeringId} places={["ein"]} />} />
      <FundW9Card offeringId={offeringId} />
      {fieldSection("offering")}
      <ManagerTerms offeringId={offeringId} onChanged={refresh} />

      <SetupSection open={open} setOpen={setOpen} id="team" title="Team & Signatory" status={<Chip tone={stepOf("team")?.status === "done" ? "done" : "miss"}>{stepOf("team")?.statusLabel ?? ""}</Chip>}>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          <li className="rounded-xl border bg-background px-4 py-3"><span className="block text-xs text-muted-foreground">Fund manager</span>{d.managerName ?? "Not assigned"}</li>
          <li className="rounded-xl border bg-background px-4 py-3"><span className="block text-xs text-muted-foreground">Administrator</span>{d.administrator}</li>
        </ul>
        {isStaff && <FundInitialContact offeringId={offeringId} />}
        <FundSignatoriesCard offeringId={offeringId} onChanged={refresh} />
        {!isStaff && workspace && <FundTeamAccessBox fundId={offeringId} />}
        <RequestAnswersHere offeringId={offeringId} places={["team"]} onSaved={refresh} />
      </SetupSection>

      <BankBox offeringId={offeringId} isStaff={isStaff} onChanged={refresh} footer={<RequestAnswersHere offeringId={offeringId} places={["bank"]} onSaved={refresh} />} />
      {!!(d.items as any[]).some((i) => i.section === "bank") && <History items={(d.items as any[]).filter((i) => i.section === "bank")} isStaff={isStaff} viewerId={d.viewerId} onChange={refresh} />}

      <SetupSection open={open} setOpen={setOpen} id="questions" title="Investor questions" status={check ? <Chip tone={check.questions.next ? "miss" : "done"}>{questionsLabel(check.questions)}</Chip> : null}>
        <p className="text-sm text-muted-foreground">Extra questions investors answer during onboarding, beyond the standard questionnaire.</p>
        <FundQuestionSectionCard offeringId={offeringId} />
      </SetupSection>

      <SetupSection open={open} setOpen={setOpen} id="documents" title="Documents" status={<Chip tone={stepOf("document")?.status === "done" ? "done" : "miss"}>{stepOf("document")?.statusLabel ?? ""}</Chip>}>
        {isStaff ? <OfferingDocumentsSetup offeringId={offeringId} onChanged={refresh} /> : workspace ? <Button asChild variant="outline"><Link to="/manager/fund/$fundId/documents" params={{ fundId: offeringId }}>Manage fund documents</Link></Button> : <FundDocumentsHub fundId={offeringId} staff={false} />}
        <RequestAnswersHere offeringId={offeringId} places={["documents"]} onSaved={refresh} />
        <History items={(d.items as any[]).filter((i) => i.section === "document" || i.section === "fund_details" || i.section === "fees_team")} isStaff={isStaff} viewerId={d.viewerId} onChange={refresh} />
      </SetupSection>

      {!allDone && <SetupSection open={open} setOpen={setOpen} id="launch" title="Review & Launch" status={<Chip tone={d.launchPercent >= 100 ? "done" : "miss"}>{d.launchPercent}%</Chip>}>
        <ul className="space-y-1 text-sm">
          {(d.steps as any[]).filter((s) => s.step !== "launch").map((s) => <li key={s.step} className="flex justify-between gap-3 border-b py-2 last:border-0"><span className="capitalize">{s.step === "fees_team" ? "Fees & terms" : String(s.step).replace(/_/g, " ")}</span><span className="text-muted-foreground">{s.statusLabel}</span></li>)}
          {check && <li className="flex justify-between gap-3 border-b py-2 last:border-0"><span>Investor questions</span><span className="text-muted-foreground">{questionsLabel(check.questions)}</span></li>}
          {check?.hasRequest && <li className="flex justify-between gap-3 border-b py-2 last:border-0"><span>Fund request answers</span><span className="text-muted-foreground">{requestCheckLabel(check)}</span></li>}
        </ul>
        {!!check?.summary.toDo.length && <div className="rounded-xl border bg-background p-3"><p className="text-sm font-medium">Still to do so nothing is missed</p><ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">{check.summary.toDo.slice(0, 12).map((t) => <li key={t}>{t}</li>)}</ul></div>}
        <p className="text-sm text-muted-foreground">Launch becomes available once the required fund details, reviews and signing setup are complete.</p>
      </SetupSection>}

      {isStaff && staffExtras && (
        (() => { const forUs = (d.steps as any[]).filter((s) => s.status === "waiting_harmonious"); return (
        <SetupSection open={open} setOpen={setOpen} id="staff" title="Harmonious only" status={<Chip tone={forUs.length ? "miss" : "done"}>{forUs.length ? `${forUs.length} for Harmonious` : "Nothing needed"}</Chip>}>
          <div className="rounded-xl border bg-background p-4">
            <h4 className="text-sm font-semibold">Waiting on Harmonious</h4>
            {forUs.length ? <ul className="mt-2 space-y-2 text-sm">{forUs.map((s) => (
              <li key={s.step} className="flex flex-wrap justify-between gap-2 border-b pb-2 last:border-0">
                <span><span className="capitalize">{s.step === "fees_team" ? "Fees & terms" : String(s.step).replace(/_/g, " ")}</span>{s.missing?.length ? <span className="block text-xs text-muted-foreground">Missing: {(s.missing as string[]).join(", ")}</span> : null}</span>
                <a className="text-primary underline" href={`#setup-form-${s.step === "document" ? "documents" : s.step}`}>Go to step</a>
              </li>))}</ul>
              : <p className="mt-1 text-sm text-muted-foreground">Nothing needed from Harmonious right now.</p>}
          </div>
          {staffExtras}
        </SetupSection>); })()
      )}
    </div>
  );
}

function Chip({ tone, children }: { tone: "done" | "miss" | "wait"; children: React.ReactNode }) {
  const c = tone === "done" ? "bg-accent/15 text-foreground" : tone === "wait" ? "bg-muted text-muted-foreground" : "bg-destructive/10 text-destructive";
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${c}`}>{children}</span>;
}

function ManagerTerms({ offeringId, onChanged }: { offeringId: string; onChanged: () => void }) {
  const load = useServerFn(getFundSetupOverview);
  const q = useQuery({ queryKey: ["fund-setup-canonical", offeringId], queryFn: () => load({ data: { offeringId } }) });
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading fees & terms…</p>;
  if (!q.data || q.isError) return <p role="alert" className="text-sm text-destructive">Fees & terms could not be loaded.</p>;
  return <EconomicsCard d={q.data} offeringId={offeringId} onSaved={onChanged} footer={<RequestAnswersHere offeringId={offeringId} places={["fees"]} onSaved={onChanged} />} />;
}

function SetupSection({ id, title, status, action, children, open, setOpen }: { id: string; title: string; status?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; open: Record<string, boolean>; setOpen: React.Dispatch<React.SetStateAction<Record<string, boolean>>> }) {
  const isOpen = !!open[id];
  return (
    <section id={`setup-form-${id}`} className="scroll-mt-24 rounded-2xl border bg-card">
      <div className="flex flex-wrap items-center gap-3 pr-5">
        <Button type="button" variant="ghost" className="h-auto min-w-0 flex-1 justify-start whitespace-normal rounded-none py-4 pl-5 text-left" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [id]: !isOpen }))}>
          <span className="flex h-7 w-7 items-center justify-center rounded-md border">{isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</span>
          <h3 className="flex-1 font-heading text-base font-semibold text-primary">{title}</h3>
          {status}
        </Button>
        {action}
      </div>
      {isOpen && <div className="space-y-3 px-5 pb-5">{children}</div>}
    </section>
  );
}

function EinStatus({ fundId }: { fundId: string }) {
  const load = useServerFn(fundEinFn);
  const q = useQuery({ queryKey: ["fund-ein", fundId, false], queryFn: () => load({ data: { fundId, reveal: false } }) });
  const st = q.data?.status;
  return st === "recorded" ? <Chip tone="done">Done</Chip> : st === "in_review" ? <Chip tone="wait">Waiting on review</Chip> : <Chip tone="miss">Needed</Chip>;
}
