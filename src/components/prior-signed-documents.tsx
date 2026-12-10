import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { needsSignatureCheck, waitingLabel, type ExpectedSigner } from "@/lib/prior-doc-signatures";
import { sendFileForSignatureFn } from "@/lib/fund-file-signing.functions";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { confirmPriorDocSignaturesFn, prepareMissingSignatureFn, recheckPriorDocSignaturesFn, listPriorDocsFn, markOutsideSubscriptionFn, openPriorDocFn, outsideSubscriptionFn, recordPriorDocFn, setPriorDocWithdrawnFn, startPriorUploadFn } from "@/lib/prior-signed-documents.functions";

const refreshFund = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ predicate: (q) => ["fund-investor", "fund-investor-grid", "fund-readiness", "investment-readiness", "investor-record", "onboarding", "readiness-queue"].includes(String(q.queryKey[0])) });

const KINDS: Record<string, string> = {
  subscription_agreement: "Subscription Agreement",
  operating_agreement: "Operating / Partnership Agreement",
  ppm_acknowledgment: "PPM acknowledgment",
  tax_form: "Signed W-9 or W-8",
  side_letter: "Side letter",
  accreditation: "Accreditation evidence",
  capital_account_statement: "Capital account statement",
  capital_call_notice: "Capital call notice",
  distribution_notice: "Distribution notice",
  funding_confirmation: "Wire or funding confirmation (record only)",
  investment_other: "Other investment document",
  other: "Other signed document",
};
type Kind = keyof typeof KINDS & ("subscription_agreement" | "operating_agreement" | "ppm_acknowledgment" | "tax_form" | "side_letter" | "accreditation" | "capital_account_statement" | "capital_call_notice" | "distribution_notice" | "funding_confirmation" | "investment_other" | "other");
/** Investment records (statements, notices, confirmations) carry a document date, not a signature date. */
const INVESTMENT_KINDS = new Set(["capital_account_statement", "capital_call_notice", "distribution_notice", "funding_confirmation", "investment_other", "schedule_k1"]);

/** Harmonious or the fund's managers load documents an investor already completed in another system. */
export function PriorSignedDocuments({ fundId, onboardingId }: { fundId: string; onboardingId: string }) {
  const qc = useQueryClient();
  const key = ["prior-signed-docs", onboardingId];
  const list = useServerFn(listPriorDocsFn);
  const start = useServerFn(startPriorUploadFn);
  const record = useServerFn(recordPriorDocFn);
  const open = useServerFn(openPriorDocFn);
  const getOutside = useServerFn(outsideSubscriptionFn);
  const q = useQuery({ queryKey: key, queryFn: () => list({ data: { fundId, onboardingId } }) });
  const [adding, setAdding] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<Kind>("subscription_agreement");
  const [title, setTitle] = useState("");
  const [signedOn, setSignedOn] = useState("");
  const [note, setNote] = useState("");
  const [replacesId, setReplacesId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const openForm = (setup?: () => void) => {
    setAdding(true);
    setup?.();
    // Wait for the form to render, then bring it into view and focus the file picker.
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      fileRef.current?.focus();
    });
  };

  const reset = () => { setAdding(false); setFile(null); setTitle(""); setSignedOn(""); setNote(""); setReplacesId(null); };
  const save = async () => {
    if (!file || !signedOn) { toast.error(INVESTMENT_KINDS.has(kind) ? "Choose the file and the date on the document." : "Choose the file and the date it was signed."); return; }
    if (replacesId && !note.trim()) { toast.error("Give a reason for the replacement."); return; }
    setBusy(true);
    try {
      const up = await start({ data: { fundId, onboardingId, fileName: file.name } });
      const put = await supabase.storage.from("signed-documents").uploadToSignedUrl(up.path, up.token, file, { contentType: file.type || "application/pdf" });
      if (put.error) throw new Error("The file could not be uploaded.");
      await record({ data: { fundId, onboardingId, path: up.path, fileName: file.name, kind, title: title.trim() || KINDS[kind], signedOn, note: note.trim() || null, replacesId } });
      toast.success("Document saved to this investor.");
      reset();
      await qc.invalidateQueries({ queryKey: ["prior-signed-docs", onboardingId] });
      if (kind === "subscription_agreement") await refreshFund(qc);
    } catch (e) { toast.error(e instanceof Error ? e.message : "The document could not be saved."); }
    finally { setBusy(false); }
  };

  // An active signed Subscription Agreement is changed only through Replace, never loaded a second time.
  const hasActiveSub = (q.data ?? []).some((d) => d.kind === "subscription_agreement" && !d.replaced && !d.withdrawn);
  const outside = useQuery({ queryKey: ["prior-signed-docs", onboardingId, "outside"], queryFn: () => getOutside({ data: { fundId, onboardingId } }) });
  // A complete signed copy (confirmed, or loaded by Harmonious) needs no second confirmation card.
  const outsideDone = !!outside.data?.complete;
  const outsideMarked = !!outside.data?.marked;
  const kindOptions = Object.entries(KINDS).filter(([k]) => !(hasActiveSub && !replacesId && k === "subscription_agreement"));
  return (
    <div className="space-y-4">
    {!outsideDone && outsideMarked && <OutsideSubscription fundId={fundId} onboardingId={onboardingId} onLoad={(date) => openForm(() => { setKind("subscription_agreement"); setTitle("Subscription Agreement"); if (date) setSignedOn(date); })} />}
    <section className="space-y-2" aria-label="Previously signed documents">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">Signed before joining Harmonious</h4>
        {!adding && <Button size="sm" variant="outline" onClick={() => openForm(() => { if (hasActiveSub) setKind("other"); })}>{(q.data ?? []).length ? "Load another document" : "Load a completed document"}</Button>}
      </div>
      <p className="text-xs text-muted-foreground">Upload documents this investor already completed elsewhere. They are kept permanently for the record and don't change the investor's steps. Loaded one by mistake? Use Undo: the copy stays on file but no longer counts.</p>
      {q.isError ? <p className="text-destructive">{(q.error as Error).message} <Button size="sm" variant="link" onClick={() => q.refetch()}>Retry</Button></p>
        : q.isLoading ? <p className="text-muted-foreground">Loading…</p>
        : (q.data ?? []).length ? (q.data ?? []).map((d, index) => (
          <div key={d.id} className={`flex flex-wrap items-center justify-between gap-2 pb-3${index < (q.data ?? []).length - 1 ? " border-b" : ""}`}>
            <div className="min-w-0">
              <p className="break-words font-medium">{d.title}</p>
              <p className="text-xs text-muted-foreground">{d.kindLabel !== d.title ? `${d.kindLabel} · ` : ""}{(d as any).dateNeeded ? <span className="font-medium text-amber-700">Signed date needed: use Replace to add the date shown in the PDF</span> : `${INVESTMENT_KINDS.has(d.kind) ? "Dated" : "Signed"} ${d.signedOn}`} · Loaded by {d.uploadedBy}{outsideDone && d.kind === "subscription_agreement" && !d.replaced && !d.withdrawn ? " · Signed outside the platform" : ""}{d.replaced ? " · Replaced, retained copy" : ""}{d.withdrawn ? " · Undone, retained copy" : ""}</p>
              {d.note && <p className="text-xs text-muted-foreground">{d.note}</p>}
              {d.withdrawn && d.withdrawnReason && <p className="text-xs text-muted-foreground">Undo reason: {d.withdrawnReason}</p>}
              {!d.replaced && !d.withdrawn && <SignatureStatus fundId={fundId} onboardingId={onboardingId} documentId={d.id} kind={d.kind} signature={(d as any).signature} onChanged={() => { void q.refetch(); refreshFund(qc); }} />}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={async () => {
                try { const r = await open({ data: { fundId, onboardingId, documentId: d.id } }); const a = document.createElement("a"); a.href = r.url; a.download = ""; a.rel = "noreferrer"; a.click(); }
                catch (e) { toast.error(e instanceof Error ? e.message : "The document could not be opened."); }
              }}>Download</Button>
              {!d.replaced && !d.withdrawn && <Button size="sm" variant="ghost" onClick={() => openForm(() => { setReplacesId(d.id); setKind(d.kind as Kind); setTitle(d.title); if (d.signedOn) setSignedOn(d.signedOn); })}>Replace</Button>}
              {outsideDone && outsideMarked && d.kind === "subscription_agreement" && !d.replaced && !d.withdrawn && <UndoOutside fundId={fundId} onboardingId={onboardingId} />}
              {!d.replaced && !(outsideDone && outsideMarked && d.kind === "subscription_agreement" && !d.withdrawn) && <UndoDocument fundId={fundId} onboardingId={onboardingId} documentId={d.id} kind={d.kind} withdrawn={d.withdrawn} blockRestore={d.kind === "subscription_agreement" && hasActiveSub} />}
            </div>
          </div>
        )) : !adding && <p className="text-muted-foreground">No documents loaded.</p>}
      {adding && (
        <div ref={formRef} className="space-y-2 rounded-lg border p-3">
          {replacesId && <p className="text-xs text-muted-foreground">Replacing a document. The earlier copy stays on record.</p>}
          <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
            <SelectTrigger aria-label="Document type"><SelectValue /></SelectTrigger>
            <SelectContent>{kindOptions.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
          </Select>
          <Input aria-label="Document name" placeholder={KINDS[kind]} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          <label className="block text-xs text-muted-foreground">{INVESTMENT_KINDS.has(kind) ? "Date on the document" : "Date signed"}<Input type="date" value={signedOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setSignedOn(e.target.value)} /></label>
          <Input ref={fileRef} type="file" aria-label="Signed document file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <Input aria-label="Note" placeholder={replacesId ? "Reason for replacement (required)" : "Note (optional)"} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save document"}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={reset}>Cancel</Button>
          </div>
        </div>
      )}
    </section>
    </div>
  );
}

function OutsideSubscription({ fundId, onboardingId, onLoad }: { fundId: string; onboardingId: string; onLoad: (signedOn?: string | null) => void }) {
  const qc = useQueryClient();
  const get = useServerFn(outsideSubscriptionFn);
  const mark = useServerFn(markOutsideSubscriptionFn);
  const q = useQuery({ queryKey: ["prior-signed-docs", onboardingId, "outside"], queryFn: () => get({ data: { fundId, onboardingId } }) });
  const [open, setOpen] = useState(false);
  const [signedOn, setSignedOn] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const s = q.data;
  const submit = async (marked: boolean, date?: string) => {
    setBusy(true);
    try {
      await mark({ data: { fundId, onboardingId, marked, signedOn: marked ? (date ?? signedOn) : null, note: note.trim() || null } });
      toast.success(marked ? "Marked as signed outside the platform." : "Outside signing undone.");
      setOpen(false); setNote("");
      await qc.invalidateQueries({ queryKey: ["prior-signed-docs", onboardingId] });
      await refreshFund(qc);
    } catch (e) { toast.error(e instanceof Error ? e.message : "This could not be saved."); }
    finally { setBusy(false); }
  };
  if (q.isError) return <p className="text-sm text-destructive">{(q.error as Error).message} <Button size="sm" variant="link" onClick={() => q.refetch()}>Retry</Button></p>;
  if (!s) return null;
  return (
    <section className="space-y-2 rounded-lg border p-3" aria-label="Subscription Agreement signed outside the platform">
      <h4 className="font-medium">Subscription Agreement signed outside the platform</h4>
      {!s.marked ? (
        !open ? (s.copySignedOn
          ? <div className="space-y-2"><p className="text-xs text-muted-foreground">The signed copy is already on file, signed {s.copySignedOn}. Confirm to use that date.</p><div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy} onClick={() => submit(true, s.copySignedOn!)}>{busy ? "Saving…" : `Mark signed outside the platform on ${s.copySignedOn}`}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => { setSignedOn(s.copySignedOn!); setOpen(true); }}>Use a different date</Button></div></div>
          : <div className="space-y-2"><p className="text-xs text-muted-foreground">Signed in another system? Load the signed PDF with its signing date in one step. That records it as signed outside the platform.</p><Button size="sm" variant="outline" onClick={() => onLoad()}>Load the signed Subscription Agreement</Button></div>)
        : <div className="space-y-2">
          <label className="block text-xs text-muted-foreground">Date signed<Input type="date" value={signedOn} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setSignedOn(e.target.value)} /></label>
          <Input aria-label="Note" placeholder="Note (optional), e.g. where it was signed" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          <div className="flex gap-2"><Button size="sm" disabled={busy || !signedOn} onClick={() => submit(true)}>{busy ? "Saving…" : "Confirm"}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button></div>
        </div>
      ) : (
        <div className="space-y-2 text-sm">
          <p>Signed outside the platform on {s.signedOn}.</p>
          {s.complete ? <p className="text-xs text-muted-foreground">{`Signed copy loaded by ${s.copyLoadedBy === "Harmonious" ? "Harmonious" : "the fund manager"}. The Sign step counts as done; funding is unchanged.`}</p>
            : <p className="text-xs text-muted-foreground">Upload the signed copy above. Until then the Sign step stays open.</p>}
          <div className="flex flex-wrap gap-2">
            {!s.complete && <Button size="sm" onClick={() => onLoad(s.signedOn)}>Load the signed copy</Button>}
            {!open ? <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Undo</Button>
              : <><Input aria-label="Reason" placeholder="Reason for undoing (required)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /><Button size="sm" variant="outline" disabled={busy || !note.trim()} onClick={() => submit(false)}>Confirm undo</Button><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></>}
          </div>
        </div>
      )}
    </section>
  );
}

/** Inline undo for a completed outside-signed Subscription Agreement; reason still required. */
function UndoOutside({ fundId, onboardingId }: { fundId: string; onboardingId: string }) {
  const qc = useQueryClient();
  const mark = useServerFn(markOutsideSubscriptionFn);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Undo</Button>;
  return <div className="flex w-full flex-wrap items-center gap-2">
    <Input className="min-w-48 flex-1" aria-label="Reason" placeholder="Reason for undoing (required)" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
    <Button size="sm" variant="outline" disabled={busy || !note.trim()} onClick={async () => {
      setBusy(true);
      try {
        await mark({ data: { fundId, onboardingId, marked: false, signedOn: null, note: note.trim() } });
        toast.success("Outside signing undone.");
        setOpen(false); setNote("");
        await qc.invalidateQueries({ queryKey: ["prior-signed-docs", onboardingId] });
        await refreshFund(qc);
      } catch (e) { toast.error(e instanceof Error ? e.message : "This could not be saved."); }
      finally { setBusy(false); }
    }}>{busy ? "Saving…" : "Confirm undo"}</Button>
    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
  </div>;
}

/** Undo a loaded document by mistake (or restore it). Reason required; the copy is never deleted. */
function UndoDocument({ fundId, onboardingId, documentId, kind, withdrawn, blockRestore }: { fundId: string; onboardingId: string; documentId: string; kind: string; withdrawn: boolean; blockRestore: boolean }) {
  const qc = useQueryClient();
  const set = useServerFn(setPriorDocWithdrawnFn);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (withdrawn && blockRestore) return null;
  const label = withdrawn ? "Restore" : "Undo";
  if (!open) return <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>{label}</Button>;
  return <div className="flex w-full flex-wrap items-center gap-2">
    <p className="w-full text-xs text-muted-foreground">{withdrawn ? "This puts the document back in use." : `This takes the document back. The copy stays on file as a retained copy${kind === "subscription_agreement" ? " and the Sign step reopens if it relied on this copy" : ""}.`}</p>
    <Input className="min-w-48 flex-1" aria-label="Reason" placeholder={withdrawn ? "Reason for restoring (required)" : "Reason for undoing (required)"} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
    <Button size="sm" variant="outline" disabled={busy || !reason.trim()} onClick={async () => {
      setBusy(true);
      try {
        await set({ data: { fundId, onboardingId, documentId, withdrawn: !withdrawn, reason: reason.trim() } });
        toast.success(withdrawn ? "Document restored." : "Document undone. The copy stays on file.");
        setOpen(false); setReason("");
        await qc.invalidateQueries({ queryKey: ["prior-signed-docs", onboardingId] });
        await refreshFund(qc);
      } catch (e) { toast.error(e instanceof Error ? e.message : "This could not be saved."); }
      finally { setBusy(false); }
    }}>{busy ? "Saving…" : withdrawn ? "Confirm restore" : "Confirm undo"}</Button>
    <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
  </div>;
}

/** Shown under "Signed on Harmonious" when nothing was signed here, pointing to documents loaded from elsewhere. */
export function PlatformSignedEmpty({ fundId, onboardingId }: { fundId: string; onboardingId: string }) {
  const list = useServerFn(listPriorDocsFn);
  const q = useQuery({ queryKey: ["prior-signed-docs", onboardingId], queryFn: () => list({ data: { fundId, onboardingId } }) });
  const active = (q.data ?? []).filter((d) => !d.replaced && !d.withdrawn).length;
  if (active) return <p className="text-muted-foreground">Nothing has been signed on Harmonious yet. {active === 1 ? "1 document signed elsewhere is" : `${active} documents signed elsewhere are`} on file below under “Signed before joining Harmonious”.</p>;
  return <p className="text-muted-foreground">Nothing has been signed on Harmonious yet, and no documents signed elsewhere have been loaded.</p>;
}

type Sig = { state: "complete" | "waiting" | "needs_check"; missing: ExpectedSigner[]; signedOn: string | null; signingSent: boolean } | null;

/** Signatures read from the loaded copy: complete, waiting on the missing person only, or needs a check. */
function SignatureStatus({ fundId, onboardingId, documentId, kind, signature, onChanged }: { fundId: string; onboardingId: string; documentId: string; kind: string; signature: Sig; onChanged: () => void }) {
  const confirm = useServerFn(confirmPriorDocSignaturesFn);
  const recheck = useServerFn(recheckPriorDocSignaturesFn);
  const prepare = useServerFn(prepareMissingSignatureFn);
  const send = useServerFn(sendFileForSignatureFn);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (!needsSignatureCheck(kind)) return null;
  const run = async (f: () => Promise<unknown>, ok: string) => { setBusy(true); try { await f(); toast.success(ok); setNote(null); onChanged(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  if (!signature) return <div className="mt-1 flex flex-wrap items-center gap-2 text-xs"><span className="text-muted-foreground">Signatures not checked yet.</span><Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => recheck({ data: { fundId, onboardingId, documentId } }), "Signatures checked")}>{busy ? "Checking…" : "Check signatures"}</Button></div>;
  if (signature.state === "complete") return <p className="mt-1 text-xs font-medium text-primary">Completed · all signatures found{signature.signedOn ? ` · signed ${signature.signedOn}` : ""}</p>;
  return (
    <div className="mt-2 space-y-2 rounded-md border border-dashed p-2 text-xs">
      <p className="font-medium">{signature.state === "needs_check" ? "Check signatures: the copy couldn't be read clearly." : waitingLabel(signature.missing)}</p>
      {signature.signingSent && signature.state === "waiting" ? <p className="text-muted-foreground">A sign link was sent to the missing person. This completes when they sign.</p> : null}
      <div className="flex flex-wrap gap-2">
        {signature.state === "waiting" && !signature.signingSent ? <Button size="sm" disabled={busy} onClick={() => run(async () => {
          const r = await prepare({ data: { fundId, onboardingId, documentId } });
          await send({ data: { fundId, fileId: r.fileId, onboardingId, order: r.order as any, mode: "signature_page", ...(r.managerUserId ? { managerUserId: r.managerUserId } : {}) } });
        }, "Sign link sent to the missing person")}>Add signature box and send</Button> : null}
        {note === null ? <Button size="sm" variant="outline" disabled={busy} onClick={() => setNote("")}>{signature.state === "needs_check" ? "I checked: all signed" : "It's actually signed"}</Button> : null}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => recheck({ data: { fundId, onboardingId, documentId } }), "Signatures checked again")}>Read again</Button>
      </div>
      {note !== null ? <div className="flex flex-wrap gap-2">
        <Input className="min-w-48 flex-1" aria-label="What you checked" placeholder="What you checked (required), e.g. both signatures on page 14" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        <Button size="sm" disabled={busy || note.trim().length < 3} onClick={() => run(() => confirm({ data: { fundId, onboardingId, documentId, complete: true, note } }), "Marked completed")}>Confirm completed</Button>
        <Button size="sm" variant="ghost" onClick={() => setNote(null)}>Cancel</Button>
      </div> : null}
    </div>
  );
}
