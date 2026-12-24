import { SearchablePeoplePicker } from "@/components/ui/searchable-people-picker";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { invalidateFund } from "@/lib/fund-query-keys";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DOC_TEMPLATES, STARTER_NOTICE, SIDE_LETTER_ITEMS, sideLetterItemsComplete } from "@/lib/fund-doc-templates";
import { deleteFundFileFn, generateFundDocFn, investorGridFn, listFundFilesFn, setSignatureBoxesFn, uploadFundFileFn } from "@/lib/fund-tabs.functions";
import { assignFundFileToInvestorFn, fundFileAssignmentAccessFn, readFundFileForAssignmentFn } from "@/lib/prior-signed-documents.functions";
import { suggestedInvestorForDocumentNames, suggestedInvestorForFile } from "@/lib/fund-file-assignment";
import { TemplateDocumentsCard } from "./template-documents-card";
import { listTemplatesFn, templateAutofillCheckFn, useTemplateInFundFn, fundDocumentGenerationAccessFn } from "@/lib/fund-doc-templates.functions";
import { FundTypeDocumentsCard } from "./fund-type-documents-card";
import { fileToBase64, fmtDate } from "./shared";
import { StandardFormsCard } from "./standard-forms-card";
import { PortfolioCompanyDdqCard } from "./portfolio-company-ddq-card";
import { SubscriptionPacketCard } from "./subscription-packet-card";
import { ArchivedDocuments } from "./archived-documents";
import { OfferingDocumentsSetup } from "@/components/offering-documents-setup";
import { fundSigningContextFn, sendFileForSignatureFn, remindFileSignerFn, designateFundReplacementFn } from "@/lib/fund-file-signing.functions";
import { listSetupDocumentsFn } from '@/lib/fund-setup-canonical.functions';
import { SigningTracker } from "./signing-tracker";
import { SignatureCenter } from "@/components/signature-center";
import { useRouterState } from "@tanstack/react-router";

const STATUS: Record<string, string> = { draft: "Draft", out_for_signature: "Out for signature", signed: "Signed" };

export function DocumentsTab({ fundId }: { fundId: string }) {
  const qc = useQueryClient();
  const onOps = useRouterState({ select: (st) => st.location.pathname.startsWith("/ops") });
  const access = useServerFn(fundDocumentGenerationAccessFn);
  const permission = useQuery({ queryKey: ["fund-document-generation-access", fundId], queryFn: () => access({ data: { offeringId: fundId } }) });
  const canGenerate = Boolean(permission.data?.templates || permission.data?.starter);
  const listOfferingDocs = useServerFn(listSetupDocumentsFn);
  const offeringDocs = useQuery({ queryKey: ['replacement-documents', fundId], enabled: canGenerate, queryFn: () => listOfferingDocs({ data: { offeringId: fundId } }) });
  const designate = useServerFn(designateFundReplacementFn);
  const [replacement, setReplacement] = useState<any | null>(null);
  const [replacementDocument, setReplacementDocument] = useState('');
  const replacementSave = useMutation({
    mutationFn: () => designate({ data: { fundId, fileId: replacement.id, documentId: replacementDocument } }),
    onSuccess: (r) => { toast.success(r.promoted ? 'Signed agreement is now the main copy for new investors.' : 'Replacement will become the main copy after signing.'); setReplacement(null); void invalidateFund(qc, fundId); },
    onError: (e: Error) => toast.error(e.message),
  });
  const list = useServerFn(listFundFilesFn);
  const upload = useServerFn(uploadFundFileFn);
  const del = useServerFn(deleteFundFileFn);
  const q = useQuery({ queryKey: ["fund-files", fundId], queryFn: () => list({ data: { fundId } }) });
  const refresh = () => { void invalidateFund(qc, fundId); };
  const [busy, setBusy] = useState(false);
  const [gen, setGen] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<any | null>(null);
  const [assigning, setAssigning] = useState<any | null>(null);
  const assignmentAccess = useServerFn(fundFileAssignmentAccessFn);
  const assignmentPermission = useQuery({ queryKey: ["fund-file-assignment-access"], queryFn: () => assignmentAccess(), staleTime: 60_000 });
  const [mode, setMode] = useState<"pick" | null>(null);
  const [preview, setPreview] = useState<{ title: string; body: string } | null>(null);
  const listTpl = useServerFn(listTemplatesFn);
  const applyTpl = useServerFn(useTemplateInFundFn);
  const tpl = useQuery({ queryKey: ["harmonious-templates"], queryFn: () => listTpl() as Promise<any>, retry: false, enabled: mode === "pick" });
  const [made, setMade] = useState<{ title: string; signing: any; autofill: any } | null>(null);
  const useTpl = useMutation({
    mutationFn: (t: any) => applyTpl({ data: { templateId: t.id, version: t.currentApproved, offeringId: fundId } }).then((r: any) => ({ ...r, title: t.title })),
    onSuccess: (r: any) => { setMode(null); setMade({ title: r.title, signing: r.signing, autofill: r.autofill }); void invalidateFund(qc, fundId); },
    onError: (e: Error) => toast.error(e.message),
  });
  const checkFn = useServerFn(templateAutofillCheckFn);
  const [checking, setChecking] = useState<any | null>(null);
  const check = useQuery({ queryKey: ["tpl-check", fundId, checking?.id], enabled: !!checking, retry: false, queryFn: () => checkFn({ data: { templateId: checking.id, version: checking.currentApproved, offeringId: fundId } }) });
  const ROLE: Record<string, string> = { investor: "Investor", fund_signatory: "Fund manager (fund signatory)" };

  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { toast.error("Files must be 20 MB or smaller."); return; }
    setBusy(true);
    try {
      await upload({ data: { fundId, title: file.name.replace(/\.[^.]+$/, ""), category: "uploaded", fileName: file.name, contentType: file.type || "application/octet-stream", base64: await fileToBase64(file) } });
      toast.success("Uploaded"); refresh();
    } catch (e: any) { toast.error(e?.message ?? "Upload failed."); } finally { setBusy(false); }
  };
  const rm = useMutation({ mutationFn: (id: string) => del({ data: { fundId, id } }), onSuccess: () => { toast.success("Deleted"); refresh(); }, onError: (e: Error) => toast.error(e.message) });

  const files = q.data ?? [];
  const sigCtxFn = useServerFn(fundSigningContextFn);
  const sendSigFn = useServerFn(sendFileForSignatureFn);
  const sig = useQuery({ queryKey: ["fund-signing", fundId], queryFn: () => sigCtxFn({ data: { fundId } }) });
  const remindFn = useServerFn(remindFileSignerFn);
  const remind = useMutation({
    mutationFn: async (id: string) => {
      try { return await remindFn({ data: { signatureId: id } }); }
      catch (e: any) {
        if (!/24 hours/.test(e?.message ?? "")) throw e;
        const reason = window.prompt("A reminder was already sent today. Super Admins can send another — enter a reason (it's logged):");
        if (!reason?.trim()) throw e;
        return await remindFn({ data: { signatureId: id, overrideReason: reason.trim() } });
      }
    },
    onSuccess: (r: any) => { toast.success(`Reminder sent to ${r.recipientEmail}.`); qc.invalidateQueries({ queryKey: ["fund-signing", fundId] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const [sendFor, setSendFor] = useState<any | null>(null);
  const [mgr, setMgr] = useState("");
  type Order = "investor_first" | "manager_first" | "manager_only" | "investor_only";
  const [order, setOrder] = useState<Order>("investor_first");
  const [signMode, setSignMode] = useState<"full" | "signature_page">("full");
  const [invIds, setInvIds] = useState<string[]>([]);
  const needsInv = order !== "manager_only", needsMgr = order !== "investor_only";
  const send = useMutation({
    mutationFn: () => sendSigFn({ data: { fundId, fileId: sendFor.id, order, mode: signMode, onboardingIds: needsInv ? invIds : [], managerUserId: needsMgr ? mgr || undefined : undefined } }),
    onSuccess: (r: any) => {
      toast.success(`Sent ${r.sent} signing request${r.sent === 1 ? "" : "s"}.${r.skipped?.length ? ` Skipped: ${r.skipped.map((x: any) => `${x.name} (${x.reason})`).join(", ")}.` : ""}`);
      setSendFor(null); setInvIds([]); setMgr(""); refresh(); qc.invalidateQueries({ queryKey: ["fund-signing", fundId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const openSend = (f: any) => {
    setSendFor(f);
    setOrder(f.doc_type === "operating_agreement" || f.template_key === "operating_agreement" ? "manager_only" : (f.signing_order ?? "investor_first"));
    setSignMode(f.signing_mode ?? "full");
    setInvIds([]);
  };
  const ORDER_LABEL: Record<Order, string> = { investor_first: "Investor first, then fund manager", manager_first: "Fund manager first, then investor", manager_only: "Fund manager only", investor_only: "Investor only" };
  const groups = [
    { title: "Fund documents", keys: DOC_TEMPLATES.filter((t) => t.category === "fund_document") },
    { title: "Side letters", keys: DOC_TEMPLATES.filter((t) => t.category === "side_letter") },
    { title: "Agreements", keys: DOC_TEMPLATES.filter((t) => t.category === "agreement") },
  ];
  return (
    <div className="space-y-5">
      <SignatureCenter surface={onOps ? "ops" : "client"} offeringId={fundId} />
      <OfferingDocumentsSetup offeringId={fundId} onChanged={refresh} />
      <SigningTracker fundId={fundId} files={files} signing={sig.data} loading={q.isPending || sig.isPending} error={q.isError || sig.isError} />
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">Documents</CardTitle>
            <CardDescription>Upload or delete files any time until they're signed. Signed documents are kept permanently.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <label>
              <input type="file" className="hidden" disabled={busy} onChange={(e) => { onUpload(e.target.files?.[0]); e.target.value = ""; }} />
              <Button asChild size="sm" variant="outline" disabled={busy}><span>{busy ? "Loading…" : "Load file"}</span></Button>
            </label>
            {canGenerate && <Button size="sm" onClick={() => setMode("pick")}>Generate from template</Button>}
          </div>
        </CardHeader>
        <CardContent>
          {q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : files.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No documents yet.</p> : (
            <div className="divide-y rounded-md border">
              {files.map((f: any) => (
                <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{f.url ? <a href={f.url} target="_blank" rel="noreferrer" className="hover:underline">{f.title}</a> : f.body ? <button type="button" className="text-left hover:underline" onClick={() => setPreview({ title: f.title, body: f.body })}>{f.title}</button> : f.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {f.template_key ? "Generated from template" : f.file_name} · {fmtDate(f.created_at)}
                      {f.signature_boxes?.length ? ` · ${f.signature_boxes.length} signature box${f.signature_boxes.length === 1 ? "" : "es"}` : ""}
                    </p>
                    {(sig.data?.signatures ?? []).filter((x: any) => x.file_id === f.id).map((x: any) => (
                      <p key={x.id} className="text-xs text-muted-foreground">{x.signing_order}. {x.signer_role === "investor" ? "Investor" : "Fund manager"} {x.signer_name}: {x.status === "signed" ? `signed ${fmtDate(x.signed_at)}` : x.status === "sent" ? "link sent, waiting" : "waits for the earlier signer"}{x.lastRemindedAt ? ` · last reminded ${fmtDate(x.lastRemindedAt)}` : ""}{x.status !== "signed" && (x.status === "sent" || (sig.data?.signatures ?? []).filter((y: any) => y.file_id === f.id && y.signing_order < x.signing_order).every((y: any) => y.status === "signed")) && <button type="button" className="ml-2 text-primary underline-offset-2 hover:underline disabled:opacity-50" disabled={remind.isPending} onClick={() => remind.mutate(x.id)}>Send reminder</button>}</p>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {permission.data?.staff && f.template_key === 'operating_agreement' && f.signing_order === 'manager_only' && f.url && <Button size="sm" variant="outline" onClick={() => { setReplacement(f); setReplacementDocument(''); }}>Use as replacement</Button>}
                    {assignmentPermission.data?.allowed && f.status === "signed" && f.storage_path && !f.assigned_document_id && <Button size="sm" variant="outline" onClick={() => setAssigning(f)}>Assign to investor</Button>}
                    {f.status !== "signed" && f.body && <Button size="sm" variant="outline" onClick={() => openSend(f)}>{f.status === "out_for_signature" ? "Resend" : "Send for signature"}</Button>}
                    <Badge variant={f.status === "signed" ? "default" : "outline"}>{STATUS[f.status] ?? f.status}</Badge>
                    {f.assigned_document_id && <Badge variant="outline">Assigned</Badge>}
                    {f.status !== "signed" && <Button size="sm" variant="outline" onClick={() => setBoxes(f)}>Signature boxes</Button>}
                    {f.status === "draft" && <Button size="sm" variant="ghost" disabled={rm.isPending} onClick={() => { if (confirm(`Delete "${f.title}"?`)) rm.mutate(f.id); }}>Delete</Button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <SubscriptionPacketCard fundId={fundId} />

      <FundTypeDocumentsCard fundId={fundId} />

      <TemplateDocumentsCard fundId={fundId} />

      <StandardFormsCard fundId={fundId} onGenerated={refresh} />

      <PortfolioCompanyDdqCard />

      {replacement && <Dialog open onOpenChange={(open) => !open && setReplacement(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Designate replacement</DialogTitle><DialogDescription>{replacement.title} · New investors only. Existing sent and signed copies stay unchanged.</DialogDescription></DialogHeader>
          <Label htmlFor="replacement-document">Main agreement to replace</Label>
          <Select value={replacementDocument} onValueChange={setReplacementDocument}>
            <SelectTrigger id="replacement-document"><SelectValue placeholder="Choose agreement" /></SelectTrigger>
            <SelectContent>{(offeringDocs.data?.documents ?? []).filter((d) => d.category === 'operating_agreement').map((d) => <SelectItem key={d.id} value={d.id}>{d.title}</SelectItem>)}</SelectContent>
          </Select>
          {offeringDocs.isError && <p className="text-sm text-destructive">Agreements could not be loaded.</p>}
          <DialogFooter><Button variant="outline" onClick={() => setReplacement(null)}>Cancel</Button><Button disabled={!replacementDocument || replacementSave.isPending} onClick={() => replacementSave.mutate()}>{replacement.status === 'signed' ? 'Make main copy' : 'Make main after signing'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>}

      {sendFor && (
        <Dialog open onOpenChange={(o) => !o && setSendFor(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>Send for signature</DialogTitle><DialogDescription>{order === "manager_only" ? `Only the fund manager signs "${sendFor.title}". Investors are not asked to sign it.` : order === "investor_only" ? `Each investor gets a signature page filled in from their records. When every page is signed, "${sendFor.title}" is marked Signed.` : `Each investor gets one signature page with a fund manager block and an investor block, filled in from their records. When every page is signed, "${sendFor.title}" is marked Signed.`}</DialogDescription></DialogHeader>
            <div className="space-y-3">
              {sendFor.body && (
                <Button type="button" size="sm" variant="outline" className="w-full" onClick={() => setPreview({ title: sendFor.title, body: sendFor.body })}>
                  View document before sending
                </Button>
              )}
              <div className="space-y-1"><Label>Signing order</Label>
                <Select value={order} onValueChange={(v) => setOrder(v as Order)}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{(Object.keys(ORDER_LABEL) as Order[]).map((k) => <SelectItem key={k} value={k}>{ORDER_LABEL[k]}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-1"><Label>What they sign</Label>
                <Select value={signMode} onValueChange={(v) => setSignMode(v as "full" | "signature_page")}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="full">Full document with signature page</SelectItem>
                    <SelectItem value="signature_page">Signature page only (document shown to read)</SelectItem>
                  </SelectContent></Select></div>
              {needsInv && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between"><Label>Investors</Label>
                    <button type="button" className="text-xs text-primary hover:underline" onClick={() => { const all = (sig.data?.investors ?? []).filter((i: any) => i.email).map((i: any) => i.onboardingId); setInvIds(invIds.length === all.length ? [] : all); }}>{invIds.length && invIds.length === (sig.data?.investors ?? []).filter((i: any) => i.email).length ? "Clear" : "Select all"}</button></div>
                  <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
                    {(sig.data?.investors ?? []).map((i: any) => (
                      <label key={i.onboardingId} className={`flex items-center gap-2 text-sm ${i.email ? "" : "opacity-50"}`}>
                        <input type="checkbox" disabled={!i.email} checked={invIds.includes(i.onboardingId)} onChange={(e) => setInvIds(e.target.checked ? [...invIds, i.onboardingId] : invIds.filter((x) => x !== i.onboardingId))} />
                        {i.name}{i.email ? "" : " (no email)"}
                      </label>
                    ))}
                    {!sig.data?.investors?.length && <p className="text-xs text-muted-foreground">No investors on this fund yet.</p>}
                  </div>
                </div>
              )}
              {needsMgr && (
                <div className="space-y-1"><Label>Fund manager</Label>
                  <SearchablePeoplePicker value={mgr} onValueChange={setMgr}><SelectTrigger><SelectValue placeholder="Choose a fund manager" /></SelectTrigger>
                    <SelectContent>{(sig.data?.managers ?? []).map((m: any) => <SelectItem key={m.userId} value={m.userId} disabled={!m.email}>{m.name}</SelectItem>)}</SelectContent></SearchablePeoplePicker>
                  {!sig.data?.managers?.length && <p className="text-xs text-muted-foreground">This fund has no fund manager with a login yet.</p>}</div>
              )}
            </div>
            <DialogFooter><Button disabled={(needsMgr && !mgr) || (needsInv && !invIds.length) || send.isPending} onClick={() => send.mutate()}>{send.isPending ? "Sending…" : needsInv && invIds.length > 1 ? `Send to ${invIds.length} investors` : "Send"}</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}


      {canGenerate && mode === "pick" && (
        <Dialog open onOpenChange={(o) => !o && setMode(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader><DialogTitle>Generate from template</DialogTitle><DialogDescription>{STARTER_NOTICE}</DialogDescription></DialogHeader>
            <div className="grid gap-4 sm:grid-cols-3">
              {groups.map((g) => (
                <div key={g.title} className="space-y-2">
                  <p className="text-sm font-medium">{g.title}</p>
                  {permission.data?.starter && g.keys.map((t) => <Button key={t.key} variant="outline" size="sm" className="w-full justify-start whitespace-normal text-left h-auto py-2" onClick={() => { setMode(null); setGen(t.key); }}>{t.title}</Button>)}
                </div>
              ))}
            </div>
            {permission.data?.templates && (tpl.data?.templates ?? []).some((t: any) => t.currentApproved) && (
              <div className="space-y-2 border-t pt-4">
                <p className="text-sm font-medium">Harmonious fund templates</p>
                <p className="text-xs text-muted-foreground">Filled in from the fund's details, with the signature block set up for you.</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(tpl.data?.templates ?? []).filter((t: any) => t.currentApproved).map((t: any) => (
                    <Button key={t.id} variant="outline" size="sm" className="h-auto w-full justify-start whitespace-normal py-2 text-left" disabled={useTpl.isPending} onClick={() => { setMode(null); setChecking(t); }}>{useTpl.isPending && useTpl.variables?.id === t.id ? "Creating…" : t.title}</Button>
                  ))}
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
      {permission.data?.templates && checking && (
        <Dialog open onOpenChange={(o) => !o && setChecking(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader><DialogTitle>{checking.title}</DialogTitle><DialogDescription>These blanks are filled from this fund's details. Anything missing can be added under Details → Fund details, or left blank for review.</DialogDescription></DialogHeader>
            {check.isLoading ? <p className="text-sm text-muted-foreground">Checking the template…</p> : check.error ? <p className="text-sm text-destructive">{(check.error as Error).message}</p> : (
              <div className="space-y-3 text-sm">
                <div><p className="font-medium">Have it ({check.data?.filled.length ?? 0})</p><p className="text-xs text-muted-foreground">{check.data?.filled.join(", ") || "None"}</p></div>
                <div><p className="font-medium">Missing ({check.data?.open.length ?? 0})</p><p className="text-xs text-muted-foreground">{check.data?.open.join(", ") || "Nothing. Every blank will be filled."}</p>
                  {!!check.data?.open.length && <p className="mt-1 text-xs text-muted-foreground">Investor amount, signature and date blanks are completed at signing.</p>}</div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setChecking(null)}>Cancel</Button>
              <Button disabled={useTpl.isPending || check.isLoading} onClick={() => useTpl.mutate(checking, { onSettled: () => setChecking(null) })}>{useTpl.isPending ? "Creating…" : "Use fund template"}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {made && (
        <Dialog open onOpenChange={(o) => !o && setMade(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader><DialogTitle>{made.title}</DialogTitle><DialogDescription>{permission.data?.staff ? "Added to the fund's offering documents." : "Draft created. Another fund manager or authorized Harmonious reviewer must approve this version before signing."}</DialogDescription></DialogHeader>
            <div className="space-y-3 text-sm">
              {made.signing?.roles?.length ? (
                <div>
                  <p className="font-medium">Signature block</p>
                  <ol className="mt-1 list-decimal pl-5">{made.signing.roles.map((r: string) => <li key={r}>{ROLE[r] ?? r}</li>)}</ol>
                  <p className="mt-1 text-xs text-muted-foreground">{made.signing.configured ? "Signing boxes configured. Approval and availability are recorded separately." : `Not set up yet: ${made.signing.message ?? "check the signing setup."}`}</p>
                </div>
              ) : <p className="text-muted-foreground">No signatures needed for this document.</p>}
              {made.autofill && <p className="text-xs text-muted-foreground">Filled {made.autofill.filled.length} field{made.autofill.filled.length === 1 ? "" : "s"} from the fund.{made.autofill.open.length ? ` Still blank: ${made.autofill.open.join(", ")}.` : ""}</p>}
            </div>
            <DialogFooter><Button onClick={() => setMade(null)}>Done</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {permission.data?.starter && gen && <GenerateDialog fundId={fundId} templateKey={gen} onClose={() => setGen(null)} onCreated={(doc) => { setGen(null); refresh(); setPreview(doc); }} />}
      {preview && (
        <Dialog open onOpenChange={(o) => !o && setPreview(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader><DialogTitle>{preview.title}</DialogTitle><DialogDescription>Saved as a draft in Documents.</DialogDescription></DialogHeader>
            <div className="max-h-[60vh] overflow-y-auto rounded-md border bg-background p-6 font-serif text-sm leading-relaxed whitespace-pre-wrap">{preview.body}</div>
            <DialogFooter><Button onClick={() => setPreview(null)}>Done</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {assigning && <AssignDocumentDialog fundId={fundId} file={assigning} investors={sig.data?.investors ?? []} onClose={() => setAssigning(null)} onAssigned={() => { setAssigning(null); refresh(); }} />}
      <ArchivedDocuments fundId={fundId} />
      {boxes && <BoxesDialog fundId={fundId} file={boxes} onClose={() => { setBoxes(null); refresh(); }} />}
    </div>
  );
}

const ASSIGNMENT_KINDS = [
  { value: "subscription_agreement", label: "Subscription Agreement or top-up addendum" },
  { value: "side_letter", label: "Side letter" },
  { value: "operating_agreement", label: "Operating / Partnership Agreement" },
  { value: "ppm_acknowledgment", label: "PPM acknowledgment" },
  { value: "other", label: "Other signed document" },
] as const;
type AssignmentKind = (typeof ASSIGNMENT_KINDS)[number]["value"];

function AssignDocumentDialog({ fundId, file, investors, onClose, onAssigned }: {
  fundId: string;
  file: { id: string; title: string; file_name: string | null; category: string; created_at: string };
  investors: { onboardingId: string; name: string; email: string | null }[];
  onClose: () => void;
  onAssigned: () => void;
}) {
  const grid = useServerFn(investorGridFn);
  const assign = useServerFn(assignFundFileToInvestorFn);
  const readFile = useServerFn(readFundFileForAssignmentFn);
  const investorQuery = useQuery({ queryKey: ["fund-file-assignment-investors", fundId], queryFn: () => grid({ data: { fundId } }) });
  const scan = useQuery({
    queryKey: ["fund-file-assignment-read", fundId, file.id],
    queryFn: () => readFile({ data: { fundId, fileId: file.id } }),
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const choices = (investorQuery.data ?? []) as { id: string; name: string; profileName: string | null; email: string | null }[];
  const suggestedId = suggestedInvestorForFile(file.file_name || file.title, choices);
  const documentSuggestedId = suggestedInvestorForDocumentNames(scan.data?.names ?? [], choices);
  const documentDate = scan.data?.documentDate ?? null;
  const [onboardingId, setOnboardingId] = useState("");
  const [investorTouched, setInvestorTouched] = useState(false);
  const [kind, setKind] = useState<AssignmentKind>(file.category === "side_letter" ? "side_letter" : "subscription_agreement");
  const [title, setTitle] = useState(file.title as string);
  const [signedOn, setSignedOn] = useState(String(file.created_at ?? "").slice(0, 10) || new Date().toISOString().slice(0, 10));
  const [dateUnconfirmed, setDateUnconfirmed] = useState(true);
  const [dateTouched, setDateTouched] = useState(false);
  useEffect(() => {
    if (!investorTouched && !onboardingId && suggestedId) setOnboardingId(suggestedId);
  }, [investorTouched, onboardingId, suggestedId]);
  useEffect(() => {
    if (!investorTouched && !onboardingId && !suggestedId && documentSuggestedId) setOnboardingId(documentSuggestedId);
  }, [documentSuggestedId, investorTouched, onboardingId, suggestedId]);
  useEffect(() => {
    if (!dateTouched && documentDate) {
      setSignedOn(documentDate);
      setDateUnconfirmed(false);
    }
  }, [dateTouched, documentDate]);
  const selected = choices.find((investor) => investor.id === onboardingId);
  const assignedName = selected?.profileName || selected?.name || investors.find((investor) => investor.onboardingId === onboardingId)?.name;
  const suggestionMessage = !investorTouched && onboardingId && onboardingId === documentSuggestedId && !suggestedId
    ? "Suggested from a printed name in the document. Check the investor before saving."
    : !investorTouched && suggestedId && onboardingId === suggestedId
      ? "Suggested from the file name. Check the investor before saving."
      : null;
  const mutation = useMutation({
    mutationFn: () => assign({ data: { fundId, fileId: file.id, onboardingId, kind, title, signedOn, dateUnconfirmed } }),
    onSuccess: () => { toast.success(`Assigned to ${assignedName ?? "the investor"}. No email was sent.`); onAssigned(); },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && !mutation.isPending && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Assign to investor</DialogTitle>
          <DialogDescription>Add a previously signed copy to one investor's record. The original stays in Fund Documents, and no email is sent.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="assign-investor">Investor</Label>
            <SearchableSelect
              id="assign-investor"
              aria-label="Investor for signed document"
              value={onboardingId}
              onValueChange={(value) => { setInvestorTouched(true); setOnboardingId(value); }}
              placeholder="Choose an investor"
              disabled={investorQuery.isPending || mutation.isPending}
              options={choices.map((investor) => ({
                value: investor.id,
                label: investor.profileName ? `${investor.profileName} · ${investor.name}` : investor.name,
                detail: investor.email,
                keywords: [investor.name, investor.profileName ?? ""],
              }))}
            />
            {suggestionMessage && <p className="text-xs text-muted-foreground">{suggestionMessage}</p>}
            {investorQuery.isPending && <p className="text-xs text-muted-foreground">Loading this fund's investors…</p>}
            {investorQuery.isError && <p className="text-sm text-destructive">Investors could not be loaded. Close this window and try again.</p>}
            {!investorQuery.isPending && !investorQuery.isError && !choices.length && <p className="text-sm text-muted-foreground">This fund has no investors to assign yet.</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="assign-kind">Document type</Label>
            <Select value={kind} onValueChange={(value) => setKind(value as AssignmentKind)}>
              <SelectTrigger id="assign-kind"><SelectValue /></SelectTrigger>
              <SelectContent>{ASSIGNMENT_KINDS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1"><Label htmlFor="assign-title">Document name</Label><Input id="assign-title" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} /></div>
          <div className="space-y-1">
            <Label htmlFor="assign-signed-on">Signed or document date</Label>
            <Input id="assign-signed-on" type="date" value={signedOn} max={new Date().toISOString().slice(0, 10)} onChange={(event) => { setDateTouched(true); setSignedOn(event.target.value); }} />
            {scan.isPending && <p role="status" className="text-xs text-muted-foreground">Reading the document for its signing date…</p>}
            {scan.isError && <div className="rounded-md bg-muted p-2 text-xs">
              <p>We could not read the date automatically. Enter the date shown on the document.</p>
              <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" disabled={scan.isFetching} onClick={() => void scan.refetch()}>Try reading again</Button>
            </div>}
            {scan.isSuccess && documentDate && <p className="text-xs text-muted-foreground">Date read from the document. Check it before saving.</p>}
            {scan.isSuccess && !documentDate && <p className="text-xs text-muted-foreground">No signing date was clearly readable. The upload date is shown as a starting point; enter the date on the document if it is different.</p>}
            {scan.data?.signed === false && <p className="text-xs text-destructive">No signature was clearly detected. Check the document before saving.</p>}
            <div className="flex items-start gap-2 pt-1">
              <Checkbox id="assign-date-unconfirmed" checked={dateUnconfirmed} onCheckedChange={(checked) => setDateUnconfirmed(checked === true)} />
              <Label htmlFor="assign-date-unconfirmed" className="font-normal leading-5">This date is not confirmed. Show that it still needs checking.</Label>
            </div>
          </div>
          <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">This records signed paperwork only. It does not mark funds as received or change identity verification.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={mutation.isPending} onClick={onClose}>Cancel</Button>
          <Button disabled={!onboardingId || !title.trim() || !signedOn || mutation.isPending || (scan.isPending && !dateTouched)} onClick={() => mutation.mutate()}>{mutation.isPending ? "Assigning…" : "Assign signed copy"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GenerateDialog({ fundId, templateKey, onClose, onCreated }: { fundId: string; templateKey: string; onClose: () => void; onCreated: (doc: { title: string; body: string }) => void }) {
  const isSideLetter = templateKey === "sl_combined" || SIDE_LETTER_ITEMS.some((item) => item.key === templateKey);
  const key = isSideLetter ? "sl_combined" : templateKey;
  const t = DOC_TEMPLATES.find((x) => x.key === key);
  const gen = useServerFn(generateFundDocFn);
  const [values, setValues] = useState<Record<string, string>>(() => isSideLetter && templateKey !== "sl_combined" ? { [`include_${templateKey}`]: "true" } : {});
  const m = useMutation({ mutationFn: () => gen({ data: { fundId, templateKey: key, values } }), onSuccess: (r: any) => { toast.success("Draft created in Documents"); onCreated({ title: r.title, body: r.body }); }, onError: (e: Error) => toast.error(e.message) });
  if (!t) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{t.title}</DialogTitle><DialogDescription>{STARTER_NOTICE}</DialogDescription></DialogHeader>
        <div className="space-y-3">
          {t.fields.map((f) => (
            <div key={f.key} className="space-y-1"><Label>{f.label}</Label><Input value={values[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} /></div>
          ))}
          {isSideLetter && <fieldset className="space-y-3">
            <legend className="mb-2 text-sm font-medium">Items in this side letter</legend>
            {SIDE_LETTER_ITEMS.map((item) => {
              const selected = values[`include_${item.key}`] === "true";
              return <div key={item.key} className="space-y-2">
                <div className="flex items-center gap-2">
                  <Checkbox id={`include-${item.key}`} checked={selected} onCheckedChange={(checked) => setValues({ ...values, [`include_${item.key}`]: checked === true ? "true" : "false" })} />
                  <Label htmlFor={`include-${item.key}`}>{item.label}</Label>
                </div>
                {selected && <div className="space-y-1 pl-6">
                  <Label htmlFor={`term-${item.key}`}>{item.field.label}</Label>
                  {item.key === "sl_information_rights" ? <Textarea id={`term-${item.key}`} value={values[item.field.key] ?? ""} placeholder={item.field.placeholder} onChange={(e) => setValues({ ...values, [item.field.key]: e.target.value })} /> : <Input id={`term-${item.key}`} value={values[item.field.key] ?? ""} placeholder={item.field.placeholder} onChange={(e) => setValues({ ...values, [item.field.key]: e.target.value })} />}
                </div>}
              </div>;
            })}
          </fieldset>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={m.isPending || (isSideLetter && !sideLetterItemsComplete(values))} onClick={() => m.mutate()}>Create draft</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BoxesDialog({ fundId, file, onClose }: { fundId: string; file: any; onClose: () => void }) {
  const save = useServerFn(setSignatureBoxesFn);
  const [rows, setRows] = useState<{ signer: string; role: string; label: string }[]>(file.signature_boxes?.length ? file.signature_boxes : [{ signer: "", role: "Investor", label: "Signature" }]);
  const upd = (i: number, k: string, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const m = useMutation({ mutationFn: () => save({ data: { fundId, id: file.id, boxes: rows.filter((r) => r.signer.trim()) } }), onSuccess: () => { toast.success("Signature boxes saved"); onClose(); }, onError: (e: Error) => toast.error(e.message) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>Signature boxes: {file.title}</DialogTitle><DialogDescription>Who signs, in what role. Harmonious places these when the document goes out for signature.</DialogDescription></DialogHeader>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
              <Input placeholder="Signer name" value={r.signer} onChange={(e) => upd(i, "signer", e.target.value)} />
              <Select value={r.role} onValueChange={(v) => upd(i, "role", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{["Investor", "Manager / GP", "Authorized signatory", "Harmonious", "Counterparty"].map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent>
              </Select>
              <Input placeholder="Label (Signature, Initials, Date)" value={r.label} onChange={(e) => upd(i, "label", e.target.value)} />
              <Button variant="ghost" size="sm" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setRows([...rows, { signer: "", role: "Investor", label: "Signature" }])}>Add box</Button>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={m.isPending} onClick={() => m.mutate()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
