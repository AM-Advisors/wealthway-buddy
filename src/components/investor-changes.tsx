import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  transferHolderChoicesFn, cancelSignatureUpdateFn, decideTransferFn, fundInvestorChangesFn, investorSavedDetailsFn, requestSignatureUpdateFn, requestTransferFn,
} from "@/lib/investor-changes.functions";
import {
  partyName, changedDetails, DETAIL_LABELS, DETAIL_MODE_COPY, DETAIL_MODES, detailEditable, detailFields, detailsProblem, EMPTY_DETAILS, signatureRequestProblem,
  SIGNATURE_STATUS_LABELS, startingDetails, transferAmounts, transferOutcome, transferProblem, TRANSFER_STATUS_LABELS,
  type DetailMode, type PartyDetails, type TransferKind,
} from "@/lib/investor-changes-model";
import { PROFILE_TYPES, type ProfileType } from "@/lib/investor-record-model";

import { transferTemplateText, templateProblem, type TransferTemplate } from "@/lib/transfer-template";
import { TransferPaperworkInput } from "./transfer-paperwork";
import { paperworkProblem, type TransferPaperwork, type TransferReading } from "@/lib/transfer-paperwork";
import { managerUploadUrlFn } from "@/lib/investor-extras.functions";

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
const toCents = (v: string) => { const n = Number(v.replace(/[$,\s]/g, "")); return Number.isFinite(n) && v.trim() ? Math.round(n * 100) : null; };
const day = (iso: string | null) => iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : "";
const TYPE_LABELS: Record<ProfileType, string> = { individual: "Individual", joint: "Joint", entity: "Company or organization", trust: "Trust", ira: "IRA or retirement account" };
function TransferPaperworkEvidence({ onboardingId, paperwork }: { onboardingId: string; paperwork: { documentId: string; fileName: string; requirements: { label: string; source: string; answer: string }[] } }) {
  const open = useServerFn(managerUploadUrlFn);
  return <div className="mt-2 space-y-1"><Button variant="link" size="sm" onClick={() => { void open({ data: { onboardingId, id: paperwork.documentId } }).then((r) => { window.open(r.url, "_blank", "noopener,noreferrer"); }).catch(() => toast.error("Couldn't open the paperwork.")); }}>Open {paperwork.fileName}</Button>{paperwork.requirements.map((r, i) => <p key={i} className="text-sm">{r.label}: {r.answer} · {r.source}</p>)}</div>;
}
export const investorChangesKey = (fundId: string) => ["fund-investor-changes", fundId] as const;

/** The four ways to supply details, as one clear choice. */
export function DetailModeChoice({ value, onChange, purpose, name }: { value: DetailMode; onChange: (m: DetailMode) => void; purpose: "transfer" | "signature"; name: string }) {
  return (
    <RadioGroup value={value} onValueChange={(v) => onChange(v as DetailMode)} aria-label="How the details are supplied" className="gap-2">
      {DETAIL_MODES.map((m) => (
        <label key={m} htmlFor={`${name}-${m}`} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${value === m ? "border-primary bg-primary/5" : ""}`}>
          <RadioGroupItem id={`${name}-${m}`} value={m} className="mt-1" />
          <span><span className="block text-base font-medium">{DETAIL_MODE_COPY[m].label}</span><span className="block text-sm text-muted-foreground">{DETAIL_MODE_COPY[m][purpose]}</span></span>
        </label>
      ))}
    </RadioGroup>
  );
}

/** One details form for every choice: fields lock or open by the choice made. */
export function PartyDetailsForm({ mode, purpose, value, onChange, name, allEditable }: { mode: DetailMode; purpose: "transfer" | "signature"; value: PartyDetails; onChange: (d: PartyDetails) => void; name: string; allEditable?: boolean }) {
  const fields = allEditable ? detailFields("entered", purpose).filter((f) => f !== "type") : detailFields(mode, purpose);
  if (!fields.length) return null;
  const editable = (f: keyof PartyDetails) => allEditable || detailEditable(mode, purpose, f);
  const wide = new Set<keyof PartyDetails>(["legalName", "addressLine1", "addressLine2", "email"]);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) => {
        if (f === "legalName" && value.type === "individual" && !allEditable) return null;
        if (f === "signerTitle" && value.type === "individual") return null;
        const id = `${name}-${f}`;
        return (
          <div key={f} className={wide.has(f) ? "sm:col-span-2" : ""}>
            <Label htmlFor={id}>{DETAIL_LABELS[f]}</Label>
            {f === "type" ? (
              <Select value={value.type} onValueChange={(v) => onChange({ ...value, type: v as ProfileType })} disabled={!editable(f)}>
                <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                <SelectContent>{PROFILE_TYPES.map((t) => <SelectItem key={t} value={t}>{TYPE_LABELS[t]}</SelectItem>)}</SelectContent>
              </Select>
            ) : (
              <Input id={id} value={value[f]} readOnly={!editable(f)} aria-readonly={!editable(f)} className={editable(f) ? "" : "bg-muted text-muted-foreground"}
                type={f === "email" ? "email" : "text"} onChange={(e) => onChange({ ...value, [f]: e.target.value })} />
            )}
          </div>
        );
      })}
    </div>
  );
}

type FundChanges = Awaited<ReturnType<typeof fundInvestorChangesFn>>;

function useFundChanges(fundId: string, enabled: boolean) {
  const load = useServerFn(fundInvestorChangesFn);
  return useQuery({ queryKey: investorChangesKey(fundId), queryFn: () => load({ data: { offeringId: fundId } }), enabled });
}
function useSavedDetails(onboardingId: string, enabled: boolean) {
  const load = useServerFn(investorSavedDetailsFn);
  return useQuery({ queryKey: ["investor-saved-details", onboardingId], queryFn: () => load({ data: { onboardingId } }), enabled });
}

/** Transfer all or part of one investor's membership to another holder. Saved for one approval; nothing moves until then. */
export function MembershipTransferDialog({ fundId, onboardingId, investorName, open, onOpenChange, onSaved }: { fundId: string; onboardingId: string; investorName: string; open: boolean; onOpenChange: (o: boolean) => void; onSaved?: () => void }) {
  const qc = useQueryClient();
  const changes = useFundChanges(fundId, open);
  const savedQ = useSavedDetails(onboardingId, open);
  const save = useServerFn(requestTransferFn);
  const [paperwork, setPaperwork] = useState<TransferPaperwork | null>(null);
  const [readingBusy, setReadingBusy] = useState(false);
  const skipModeReset = useRef(false);
  const [kind, setKind] = useState<TransferKind>("full");
  const [commitment, setCommitment] = useState("");
  const [funded, setFunded] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("");
  const [recipient, setRecipient] = useState<"new" | "existing">("new");
  const [toId, setToId] = useState("");
  const [mode, setMode] = useState<DetailMode>("saved");
  const [details, setDetails] = useState<PartyDetails>(EMPTY_DETAILS);
  const [confirmedNew, setConfirmedNew] = useState(false);
  const [busy, setBusy] = useState(false);
  const [holderId, setHolderId] = useState("");
  const [holderSearch, setHolderSearch] = useState("");
  const holderLoad = useServerFn(transferHolderChoicesFn);
  const holders = useQuery({ queryKey: ["transfer-holder-choices", fundId, holderSearch], queryFn: () => holderLoad({ data: { offeringId: fundId, search: holderSearch } }), enabled: open && holderSearch.trim().length >= 2 });
  const holderQ = useSavedDetails(holderId, open && Boolean(holderId));
  const [paperworkSource, setPaperworkSource] = useState<"upload" | "template">("upload");
  const [templatePayer, setTemplatePayer] = useState<TransferTemplate["payer"] | "">("");
  const [templateConfirmed, setTemplateConfirmed] = useState(false);
  const [templateEvidence, setTemplateEvidence] = useState("");
  const saved = holderQ.data?.details ?? null;
  // Each choice opens the form its own way: saved details for the first two, blank for the others.
  useEffect(() => { if (skipModeReset.current) { skipModeReset.current = false; return; } setDetails(startingDetails(mode, saved ?? EMPTY_DETAILS)); }, [mode, saved]);

  const from = { commitmentCents: savedQ.data?.commitmentCents ?? null, requestedCents: savedQ.data?.requestedCents ?? null, fundedCents: savedQ.data?.fundedCents ?? 0 };
  const move = transferAmounts({ kind, from, commitmentCents: toCents(commitment), fundedCents: funded.trim() ? toCents(funded) : null });
  const others = (changes.data?.investors ?? []).filter((i) => i.onboardingId !== onboardingId);
  const target = others.find((i) => i.onboardingId === toId);
  const problem = !savedQ.data ? null
    : transferProblem({ kind, from, ...move, effectiveDate, reason, fromOnboardingId: onboardingId, toOnboardingId: recipient === "existing" ? toId || null : null, openTransfer: (changes.data?.transfers ?? []).some((t) => t.fromOnboardingId === onboardingId && t.status === "requested") })
      ?? (recipient === "existing" ? (toId ? null : "Choose the investor who receives the transfer.") : detailsProblem(mode, "transfer", details, saved));
  const paperworkIssue = paperworkSource === "template" ? templateProblem("template", templatePayer ? { payer: templatePayer, confirmed: templateConfirmed } : null) ?? (templateEvidence.trim().length < 3 ? "Record where signed consent and required attachments are filed." : null) : paperworkProblem(paperwork);
  const usePaperwork = (r: TransferReading) => {
    const fields = Object.fromEntries(r.fields.map((f) => [f.key, f.value]));
    if (recipient === "new") {
      if (mode !== "entered") skipModeReset.current = true;
      setMode("entered");
      setDetails((d) => ({ ...d, ...Object.fromEntries(Object.entries(fields).filter(([k]) => k in EMPTY_DETAILS && k !== "type")), ...(fields["type"] && PROFILE_TYPES.includes(fields["type"] as ProfileType) ? { type: fields["type"] as ProfileType } : {}) }));
    }
    if (fields["kind"] === "partial" || fields["kind"] === "full") setKind(fields["kind"]);
    if (fields["commitment"]) { if (fields["kind"] !== "full") setKind("partial"); setCommitment(fields["commitment"]); }
    if (fields["funded"]) setFunded(fields["funded"]);
    if (fields["effectiveDate"] && /^\d{4}-\d{2}-\d{2}$/.test(fields["effectiveDate"])) setEffectiveDate(fields["effectiveDate"]);
    if (fields["reason"]) setReason(fields["reason"]);
  };
  const outcome = transferOutcome(from, target ?? { commitmentCents: 0, requestedCents: null, fundedCents: 0 }, move);

  const submit = async () => {
    if (problem || paperworkIssue || readingBusy || busy) return;
    setBusy(true);
    try {
      const r = await save({ data: { ...(paperworkSource === "upload" && paperwork ? { paperwork } : {}), paperworkSource, ...(templatePayer && paperworkSource === "template" ? { template: { payer: templatePayer, confirmed: templateConfirmed }, templateEvidence } : {}), ...(holderId && recipient === "new" ? { holderOnboardingId: holderId } : {}), fromOnboardingId: onboardingId, kind, commitmentCents: kind === "partial" ? move.commitmentCents : null, fundedCents: kind === "partial" ? move.fundedCents : null, effectiveDate, reason, ...(recipient === "existing" ? { toOnboardingId: toId } : { detailsMode: mode, details, confirmedNew }) } });
      toast.success(r.invitationSent === false ? "Transfer saved for approval. The invitation email did not send; resend it from the investor list." : r.invitationSent ? "Transfer saved for approval and the new holder was invited." : "Transfer saved for approval.");
      void qc.invalidateQueries({ queryKey: investorChangesKey(fundId) });
      onSaved?.(); onOpenChange(false);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>Transfer membership from {investorName}</DialogTitle><DialogDescription>Record a transfer of all or part of this investor's interest to another holder. Nothing changes until the transfer is approved, and no money moves.</DialogDescription></DialogHeader>
        {savedQ.isLoading ? <p className="text-base text-muted-foreground">Loading this investor's details…</p> : savedQ.error ? <p className="text-base text-destructive">{(savedQ.error as Error).message}</p> : (
          <div className="space-y-6 text-base">
            <section className="space-y-3"><h3 className="text-lg font-semibold">Paperwork</h3>
              <RadioGroup aria-label="Transfer paperwork choice" value={paperworkSource} onValueChange={v => { setPaperworkSource(v as "upload" | "template"); setTemplateConfirmed(false); }}>
                <label className="flex gap-2"><RadioGroupItem value="upload" />Upload their paperwork</label>
                <label className="flex gap-2"><RadioGroupItem value="template" />Use the Harmonious template · $1,500</label>
              </RadioGroup>
              {paperworkSource === "upload" ? <TransferPaperworkInput onboardingId={onboardingId} value={paperwork} onChange={setPaperwork} onUse={usePaperwork} onBusy={setReadingBusy} /> : <>
                <p>Using the Harmonious template costs $1,500. The fee goes to billing review after transfer approval. Nothing is charged automatically.</p><Button variant="outline" onClick={async () => { const text = transferTemplateText({ fund: changes.data?.fundName ?? "", from: investorName, to: recipient === "existing" ? target?.name ?? "Receiving holder" : partyName(details) || "Receiving holder", kind, ...move, date: effectiveDate, reason }); const bytes = await (await import("@/lib/record-pdf")).buildRecordPdf({ title: "Membership transfer draft", sections: [{ heading: "Harmonious template", lines: text.split("\n\n") }], footer: "Draft only. Complete fund and party details and signatures." }); const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: "application/pdf" })); const a = document.createElement("a"); a.href = url; a.download = "harmonious-membership-transfer-draft.pdf"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000); }}>Download template draft</Button>
                <Label htmlFor="template-payer">Who pays?</Label><Select value={templatePayer} onValueChange={v => { setTemplatePayer(v as TransferTemplate["payer"]); setTemplateConfirmed(false); }}><SelectTrigger id="template-payer"><SelectValue placeholder="Choose each time" /></SelectTrigger><SelectContent><SelectItem value="client">The fund's client</SelectItem><SelectItem value="transferor">The transferring investor</SelectItem><SelectItem value="new_holder">The new holder</SelectItem></SelectContent></Select>
                <Label htmlFor="template-evidence">Where are signed consent and required attachments filed?</Label><Textarea id="template-evidence" value={templateEvidence} onChange={e => { setTemplateEvidence(e.target.value); setTemplateConfirmed(false); }} />
                <label className="flex gap-2"><Checkbox checked={templateConfirmed} onCheckedChange={v => setTemplateConfirmed(v === true)} />I confirm the $1,500 template fee and selected payer.</label>
              </>}
            </section>
            <section onChangeCapture={() => { if (paperwork?.reviewed) setPaperwork({ ...paperwork, reviewed: false }); }} className="space-y-3" aria-labelledby="transfer-amount">
              <h3 id="transfer-amount" className="text-lg font-semibold">1. How much is transferring</h3>
              <p className="text-sm text-muted-foreground">{investorName} holds {usd(savedQ.data?.holdingCents ?? 0)}, with {usd(Number(from.fundedCents ?? 0))} received by the fund.</p>
              <RadioGroup value={kind} onValueChange={(v) => setKind(v as TransferKind)} className="grid gap-2 sm:grid-cols-2" aria-label="Full or partial transfer">
                {([["full", "Full transfer", "Everything this investor holds"], ["partial", "Partial transfer", "Part of what this investor holds"]] as const).map(([v, l, h]) => (
                  <label key={v} htmlFor={`transfer-kind-${v}`} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${kind === v ? "border-primary bg-primary/5" : ""}`}>
                    <RadioGroupItem id={`transfer-kind-${v}`} value={v} className="mt-1" /><span><span className="block font-medium">{l}</span><span className="block text-sm text-muted-foreground">{h}</span></span>
                  </label>))}
              </RadioGroup>
              {kind === "partial" && <div className="grid gap-3 sm:grid-cols-2">
                <div><Label htmlFor="transfer-commitment">Commitment to transfer ($)</Label><Input id="transfer-commitment" inputMode="decimal" value={commitment} onChange={(e) => setCommitment(e.target.value)} placeholder="100,000" /></div>
                <div><Label htmlFor="transfer-funded">Money received to move ($)</Label><Input id="transfer-funded" inputMode="decimal" value={funded} onChange={(e) => setFunded(e.target.value)} placeholder={(move.fundedCents / 100).toLocaleString("en-US")} /><p className="mt-1 text-sm text-muted-foreground">Leave blank to move the matching share: {usd(move.fundedCents)}.</p></div>
              </div>}
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label htmlFor="transfer-date">Effective date</Label><Input id="transfer-date" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} /></div>
              </div>
              <div><Label htmlFor="transfer-reason">Reason</Label><Textarea id="transfer-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: moved to the investor's family trust" rows={2} /></div>
            </section>

            <section onChangeCapture={() => { if (paperwork?.reviewed) setPaperwork({ ...paperwork, reviewed: false }); }} className="space-y-3" aria-labelledby="transfer-holder">
              <h3 id="transfer-holder" className="text-lg font-semibold">2. Who receives it</h3>
              <RadioGroup value={recipient} onValueChange={(v) => setRecipient(v as "new" | "existing")} className="grid gap-2 sm:grid-cols-2" aria-label="Who receives the transfer">
                {([["new", "A new holder"], ["existing", "An investor already in this fund"]] as const).map(([v, l]) => (
                  <label key={v} htmlFor={`transfer-recipient-${v}`} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${recipient === v ? "border-primary bg-primary/5" : ""}`}>
                    <RadioGroupItem id={`transfer-recipient-${v}`} value={v} /><span className="font-medium">{l}</span>
                  </label>))}
              </RadioGroup>
              {recipient === "existing" ? (
                <div><Label htmlFor="transfer-to">Investor</Label><SearchableSelect id="transfer-to" aria-label="Investor who receives the transfer" placeholder="Choose an investor…" value={toId} onValueChange={setToId} options={others.map((i) => ({ value: i.onboardingId, label: `${i.name} · holds ${usd(i.holdingCents)}` }))} /></div>
              ) : (<>
                <DetailModeChoice value={mode} onChange={setMode} purpose="transfer" name="transfer-mode" />
                {mode === "saved" || mode === "edited" ? <div><Label htmlFor="transfer-holder-search">Search the new holder by name or email</Label><Input id="transfer-holder-search" value={holderSearch} onChange={e => setHolderSearch(e.target.value)} /><Label htmlFor="transfer-holder-record">New holder's saved record</Label><SearchableSelect id="transfer-holder-record" value={holderId} onValueChange={setHolderId} placeholder="Search holders you may already view" options={(holders.data?.holders ?? []).filter(h => h.onboardingId !== onboardingId).map(h => ({ value: h.onboardingId, label: h.name }))} />{holders.error ? <p role="alert">{(holders.error as Error).message}</p> : !holderId ? <p className="text-sm">No record selected. Choose a holder, enter their details, or have them start from the beginning.</p> : null}</div> : null}
                <p className="text-sm">Saved details belong to the selected new holder only. Edits do not change their login or verification; shared personal changes need Harmonious review.</p>
                <PartyDetailsForm mode={mode} purpose="transfer" value={details} onChange={setDetails} name="transfer-details" />
                {(mode === "edited" || mode === "entered") && <label className="flex items-start gap-2 text-sm"><Checkbox checked={confirmedNew} onCheckedChange={(v) => setConfirmedNew(v === true)} className="mt-0.5" /><span>This is a different person from anyone already on file with a similar name or email.</span></label>}
              </>)}
            </section>

            <section className="rounded-lg border bg-muted/40 p-3" aria-labelledby="transfer-after">
              <h3 id="transfer-after" className="font-semibold">After approval</h3>
              <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                <div><dt className="text-sm text-muted-foreground">{investorName}</dt><dd>{usd(outcome.from.commitmentCents)} commitment · {usd(outcome.from.fundedCents)} received</dd></div>
                <div><dt className="text-sm text-muted-foreground">{recipient === "existing" ? target?.name ?? "Receiving investor" : "New holder"}</dt><dd>{usd(outcome.to.commitmentCents)} commitment · {usd(outcome.to.fundedCents)} received</dd></div>
              </dl>
            </section>
            {problem || paperworkIssue ? <p role="status" className="text-base text-destructive">{problem || paperworkIssue}</p> : null}
          </div>
        )}
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={submit} disabled={Boolean(problem || paperworkIssue) || readingBusy || busy || !savedQ.data}>{busy ? "Saving…" : "Save transfer for approval"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Ask an investor to sign a fund document again when something on it isn't aligned. */
export function SignatureUpdateDialog({ fundId, onboardingId, investorName, open, onOpenChange, onSaved }: { fundId: string; onboardingId: string; investorName: string; open: boolean; onOpenChange: (o: boolean) => void; onSaved?: () => void }) {
  const qc = useQueryClient();
  const changes = useFundChanges(fundId, open);
  const savedQ = useSavedDetails(onboardingId, open);
  const send = useServerFn(requestSignatureUpdateFn);
  const [documentId, setDocumentId] = useState("");
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<DetailMode>("saved");
  const [details, setDetails] = useState<PartyDetails>(EMPTY_DETAILS);
  const [busy, setBusy] = useState(false);
  const saved = savedQ.data?.details ?? null;
  useEffect(() => { if (saved) setDetails(mode === "entered" ? { ...startingDetails(mode, saved), type: saved.type } : startingDetails(mode, saved)); }, [mode, saved]);
  const documents = changes.data?.documents ?? [];
  const openForDocument = (changes.data?.signatureRequests ?? []).some((s) => s.onboardingId === onboardingId && s.documentId === documentId && s.status === "open");
  const problem = saved ? signatureRequestProblem({ documentId: documentId || null, reason, mode, details, openForDocument }) : null;
  const changed = useMemo(() => saved && (mode === "edited" || mode === "entered") ? changedDetails(saved, details) : [], [saved, details, mode]);

  const submit = async () => {
    if (problem || busy) return;
    setBusy(true);
    try {
      const r = await send({ data: { onboardingId, documentId, reason, detailsMode: mode, ...(mode === "edited" || mode === "entered" ? { details } : {}) } });
      toast.success(r.emailed ? "Request sent. The investor was emailed and will see it on their investment page." : "Request saved. The investor will see it on their investment page; no email could be sent.");
      void qc.invalidateQueries({ queryKey: investorChangesKey(fundId) });
      onSaved?.(); onOpenChange(false);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>Request an updated signature from {investorName}</DialogTitle><DialogDescription>Use this when something on a signed fund document isn't aligned. The earlier signed copy stays on file exactly as it was signed.</DialogDescription></DialogHeader>
        {savedQ.isLoading || changes.isLoading ? <p className="text-base text-muted-foreground">Loading…</p> : savedQ.error || changes.error ? <p className="text-base text-destructive">{((savedQ.error ?? changes.error) as Error).message}</p> : (
          <div className="space-y-6 text-base">
            <section className="space-y-3">
              <div><Label htmlFor="signature-document">Fund document</Label>
                {documents.length ? <Select value={documentId} onValueChange={setDocumentId}><SelectTrigger id="signature-document"><SelectValue placeholder="Choose a document…" /></SelectTrigger><SelectContent>{documents.map((d) => <SelectItem key={d.id} value={d.id}>{d.title}</SelectItem>)}</SelectContent></Select>
                  : <p className="text-sm text-muted-foreground">This fund has no documents that need a signature yet. Add one under Documents first.</p>}
              </div>
              <div><Label htmlFor="signature-reason">What isn't aligned</Label><Textarea id="signature-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: the address on the signed agreement is out of date" rows={2} /><p className="mt-1 text-sm text-muted-foreground">The investor sees this reason.</p></div>
            </section>
            <section className="space-y-3" aria-labelledby="signature-details">
              <h3 id="signature-details" className="text-lg font-semibold">Details for the document</h3>
              <DetailModeChoice value={mode} onChange={setMode} purpose="signature" name="signature-mode" />
              <PartyDetailsForm mode={mode} purpose="signature" value={details} onChange={setDetails} name="signature-details" />
              {changed.length ? <div className="rounded-lg border bg-muted/40 p-3"><p className="font-medium">Different from what is on file</p><ul className="mt-1 space-y-1 text-sm">{changed.map((c) => <li key={c.field}>{c.label}: <span className="text-muted-foreground">{c.from || "blank"}</span> → {c.to || "blank"}</li>)}</ul><p className="mt-2 text-sm text-muted-foreground">The investor signs these details. Their saved record changes only after Harmonious reviews the difference.</p></div> : null}
            </section>
            {problem ? <p role="status" className="text-base text-destructive">{problem}</p> : null}
          </div>
        )}
        <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button onClick={submit} disabled={Boolean(problem) || busy || !saved}>{busy ? "Sending…" : "Send request"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Transfers and updated signature requests for one fund, with the one approval a transfer needs. */
export function FundInvestorChanges({ fundId, onChanged }: { fundId: string; onChanged?: () => void }) {
  const qc = useQueryClient();
  const q = useFundChanges(fundId, true);
  const decide = useServerFn(decideTransferFn);
  const cancelSignature = useServerFn(cancelSignatureUpdateFn);
  const [confirm, setConfirm] = useState<FundChanges["transfers"][number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); await qc.invalidateQueries({ queryKey: investorChangesKey(fundId) }); onChanged?.(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  if (!q.data) return null;
  const transfers = q.data.transfers; const requests = q.data.signatureRequests;
  if (!transfers.length && !requests.length) return null;
  const openTransfers = transfers.filter((t) => t.status === "requested");
  const openRequests = requests.filter((r) => r.status === "open");
  const past = [...transfers.filter((t) => t.status !== "requested").map((t) => ({ key: `t-${t.id}`, templateFee: t.templateFee, paperwork: t.paperwork, fromOnboardingId: t.fromOnboardingId, at: t.decidedAt ?? t.requestedAt, text: `${t.kind === "full" ? "Full" : "Partial"} transfer of ${usd(t.commitmentCents)} from ${t.fromName} to ${t.toName}`, status: TRANSFER_STATUS_LABELS[t.status] ?? t.status, note: t.status === "completed" && t.selfApproved ? "Approved by the person who requested it" : t.decisionNote })),
    ...requests.filter((r) => r.status !== "open").map((r) => ({ key: `s-${r.id}`, templateFee: null, paperwork: null, fromOnboardingId: r.onboardingId, at: r.signedAt ?? r.cancelledAt ?? r.requestedAt, text: `${r.documentTitle}: updated signature from ${r.investorName}`, status: SIGNATURE_STATUS_LABELS[r.status] ?? r.status, note: r.signerName ? `Signed by ${r.signerName}` : null }))]
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return (
    <section aria-labelledby="investor-changes-title" className="space-y-3 rounded-xl border bg-card p-4">
      <h3 id="investor-changes-title" className="text-lg font-semibold">Transfers and updated signatures</h3>
      {openTransfers.length === 0 && openRequests.length === 0 ? <p className="text-base text-muted-foreground">Nothing is waiting.</p> : null}
      <ul className="space-y-3">
        {openTransfers.map((t) => (
          <li key={t.id} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 text-base">
                <p className="font-medium">{t.kind === "full" ? "Full" : "Partial"} transfer: {t.fromName} to {t.toName}</p>
                <p className="text-sm text-muted-foreground">{usd(t.commitmentCents)} commitment · {usd(t.fundedCents)} received · effective {day(t.effectiveDate)}</p>
                <p className="text-sm text-muted-foreground">Reason: {t.reason}</p>
                {t.templateFee ? <p className="text-sm">Template fee: {usd(t.templateFee.cents)} · Payer: {t.templateFee.payer} · {t.templateFee.status?.replaceAll("_", " ")}</p> : null}
                {t.paperwork ? <TransferPaperworkEvidence onboardingId={t.fromOnboardingId} paperwork={t.paperwork} /> : null}
                {t.approvalProblem ? <p className="text-sm text-destructive">{t.approvalProblem}</p> : null}
                {t.invitationSent === false ? <p className="text-sm text-destructive">The new holder's invitation did not send. Resend it from the investor list.</p> : null}
              </div>
              <div className="flex shrink-0 items-center gap-2"><Badge variant="secondary">Waiting for approval</Badge>
                <Button size="sm" disabled={busy || Boolean(t.approvalProblem)} onClick={() => setConfirm(t)}>Approve transfer</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm("Cancel this transfer? Nothing has moved. A new holder already added stays on the investor list until you remove them.")) void run(() => decide({ data: { id: t.id, decision: "cancel" } }), "Transfer cancelled"); }}>Cancel</Button>
              </div>
            </div>
          </li>))}
        {openRequests.map((r) => (
          <li key={r.id} className="rounded-lg border p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 text-base">
                <p className="font-medium">Updated signature: {r.investorName}</p>
                <p className="text-sm text-muted-foreground">Funding and acceptance are on hold until this is signed or cancelled.</p>
                <p className="text-sm text-muted-foreground">{r.documentTitle} · {DETAIL_MODE_COPY[r.detailsMode].label} · asked {day(r.requestedAt)}</p>
                <p className="text-sm text-muted-foreground">Reason: {r.reason}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2"><Badge variant="outline">Waiting for the investor</Badge>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm("Cancel this request? The investor will no longer be asked to sign.")) void run(() => cancelSignature({ data: { id: r.id } }), "Request cancelled"); }}>Cancel request</Button>
              </div>
            </div>
          </li>))}
      </ul>
      {past.length ? <div>
        <Button variant="link" className="h-auto p-0 text-base" aria-expanded={history} onClick={() => setHistory((v) => !v)}>{history ? "Hide history" : `Show history (${past.length})`}</Button>
        {history ? <ul className="mt-2 divide-y rounded-lg border text-sm">{past.map((p) => <li key={p.key} className="flex flex-wrap items-center justify-between gap-2 p-2"><span className="min-w-0">{p.text}{p.note ? <span className="text-muted-foreground"> · {p.note}</span> : null}</span><span className="shrink-0 text-muted-foreground">{p.status} · {day(p.at)}</span>{p.templateFee ? <span>Template fee: {usd(p.templateFee.cents)} · {p.templateFee.payer} · {p.templateFee.status?.replaceAll("_", " ")}</span> : null}{p.paperwork ? <TransferPaperworkEvidence onboardingId={p.fromOnboardingId} paperwork={p.paperwork} /> : null}</li>)}</ul> : null}
      </div> : null}

      <Dialog open={Boolean(confirm)} onOpenChange={(o) => { if (!o) setConfirm(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>Approve this transfer?</DialogTitle><DialogDescription>Approving moves the amounts between the two investors right away and is kept in both histories. It cannot be undone; a mistake is corrected with a new transfer back.</DialogDescription></DialogHeader>
          {confirm ? <div className="space-y-1 text-base">
            <p><span className="font-medium">{confirm.fromName}</span> to <span className="font-medium">{confirm.toName}</span></p>
            <p>{usd(confirm.commitmentCents)} commitment and {usd(confirm.fundedCents)} received, effective {day(confirm.effectiveDate)}.</p>
            {confirm.requestedByMe ? <p className="text-sm text-muted-foreground">You requested this transfer. Your approval is recorded as approving your own request.</p> : null}
          </div> : null}
          <DialogFooter><Button variant="outline" onClick={() => setConfirm(null)}>Go back</Button><Button disabled={busy} onClick={() => { const t = confirm; if (!t) return; void run(() => decide({ data: { id: t.id, decision: "approve" } }), "Transfer approved").then(() => setConfirm(null)); }}>{busy ? "Approving…" : "Approve transfer"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
