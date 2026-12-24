import { versionLabel } from "@/lib/version-label";
import { invalidateFund } from "@/lib/fund-query-keys";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fundTemplateDocumentUrlFn, listFundTemplateDocumentsFn, refillTemplateDocumentFn, removeFundTemplateDocumentFn, reviewGeneratedDocumentFn } from "@/lib/fund-doc-templates.functions";
import { fundSigningContextFn, sendTemplateDocToSignatoryFn, templateDocSendStatusFn } from "@/lib/fund-file-signing.functions";
import { activateDocumentVersionFn } from "@/lib/fund-setup-canonical.functions";
import { fmtDate } from "./shared";

const ROLE: Record<string, string> = { investor: "Investor", fund_signatory: "Fund manager" };

/** Harmonious template documents on this fund: review the filled document, or delete a draft that hasn't gone out. */
export function TemplateDocumentsCard({ fundId }: { fundId: string }) {
  const qc = useQueryClient();
  const list = useServerFn(listFundTemplateDocumentsFn);
  const del = useServerFn(removeFundTemplateDocumentFn);
  const activate = useServerFn(activateDocumentVersionFn);
  const reviewDraft = useServerFn(reviewGeneratedDocumentFn);
  const decision = useMutation({
    mutationFn: (input: { documentId: string; version: number; decision: "approve" | "return"; note?: string }) => reviewDraft({ data: input }),
    onSuccess: () => { toast.success("Review recorded"); void invalidateFund(qc, fundId); },
    onError: (e: Error) => toast.error(e.message),
  });
  const useVersion = useMutation({
    mutationFn: (d: any) => activate({ data: { documentId: d.id, version: d.version, scope: "new_only" } }),
    onSuccess: () => { toast.success("Ready to send"); void invalidateFund(qc, fundId); },
    onError: (e: Error) => toast.error(e.message),
  });
  const refillFn = useServerFn(refillTemplateDocumentFn);
  const refill = useMutation({
    mutationFn: (d: any) => refillFn({ data: { offeringId: fundId, documentId: d.id } }),
    onSuccess: (r: any) => {
      if (r.open?.length) toast.warning(`New version made. Still missing: ${r.open.join(", ")}`);
      else toast.success("New version made with every blank filled in. Review it, then approve.");
      void qc.invalidateQueries({ queryKey: ["fund-template-docs", fundId] });
      void invalidateFund(qc, fundId);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const q = useQuery({ queryKey: ["fund-template-docs", fundId], queryFn: () => list({ data: { offeringId: fundId } }) as Promise<any[]> });
  const [review, setReview] = useState<any | null>(null);
  const [sendFor, setSendFor] = useState<any | null>(null);
  const rm = useMutation({
    mutationFn: (d: any) => del({ data: { offeringId: fundId, documentId: d.id } }),
    onSuccess: () => { toast.success("Deleted"); void invalidateFund(qc, fundId); },
    onError: (e: Error) => toast.error(e.message),
  });
  const statusFn = useServerFn(templateDocSendStatusFn);
  const sq = useQuery({ queryKey: ["template-doc-sends", fundId], queryFn: () => statusFn({ data: { fundId } }) });
  const docs = q.data ?? [];
  if (!q.isLoading && docs.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Harmonious fund template documents</CardTitle>
        <CardDescription>Review each filled document before it goes out. Drafts can be deleted until they're approved or sent.</CardDescription>
      </CardHeader>
      <CardContent>
        {q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : (
          <div className="divide-y rounded-md border">
            {docs.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{d.title}</p>
                  <p className="text-xs text-muted-foreground">
                    Made {fmtDate(d.usedAt)} · {d.signers.length ? `Signs: ${d.signers.map((r: string, i: number) => `${i + 1}. ${ROLE[r] ?? r}`).join(", ")}` : "No signatures"}
                  </p>
                  {(() => { const st = sq.data?.[d.title]; return st ? <p className="text-xs font-medium text-primary">{st.status === "signed" ? "Signed" : "Sent"} · {st.signer ?? "Fund manager"}{st.sentAt ? ` · ${fmtDate(st.sentAt)}` : ""}{st.status === "sent" ? " · waiting to sign" : ""}</p> : null; })()}
                  {d.reviewState && <p className="text-xs text-muted-foreground">v{versionLabel(d.version)} · {d.reviewState === "approved" ? `Approved ${fmtDate(d.approvedAt)}` : d.reviewState === "returned" ? "Returned, new version required" : "Awaiting independent review"}</p>}
                  {d.generationIssues?.length > 0 && <p className="text-xs text-destructive">Missing: {d.generationIssues.join(", ")}. Add these in Details, Fund details, then choose Fill in again.</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {d.isActive && <Badge variant="outline">In use</Badge>}
                  <Button size="sm" variant="outline" disabled={!d.versionId} onClick={() => setReview(d)}>Review</Button>
                  {d.generationIssues?.length > 0 && <Button size="sm" disabled={refill.isPending} onClick={() => { if (confirm(`Make a new version of ${d.title} using the fund's current details? The current version stays as it is until the new one is approved.`)) refill.mutate(d); }}>{refill.isPending ? "Filling in…" : "Fill in again"}</Button>}
                  {d.canReview && <><Button size="sm" variant="outline" disabled={decision.isPending || d.generationIssues?.length > 0} onClick={() => { if (confirm(`Approve ${d.title} v${d.version}?`)) decision.mutate({ documentId: d.id, version: d.version, decision: "approve" }); }}>Approve draft</Button><Button size="sm" variant="ghost" disabled={decision.isPending} onClick={() => { const note = window.prompt("Reason for returning this draft"); if (note?.trim()) decision.mutate({ documentId: d.id, version: d.version, decision: "return", note }); }}>Return</Button></>}
                  {d.isActive && d.signers.length > 0 && d.signers.every((r: string) => r === "fund_signatory") && sq.data?.[d.title]?.status !== "signed" && <Button size="sm" onClick={() => setSendFor(d)}>{sq.data?.[d.title] ? "Resend" : "Send for signature"}</Button>}
                  {!d.isActive && d.version && <Button size="sm" disabled={useVersion.isPending || (d.reviewState && d.reviewState !== "approved") || (d.signers.length > 0 && d.signingStatus !== "confirmed")} onClick={() => useVersion.mutate(d)}>Use this version</Button>}
                  {d.canDelete && <Button size="sm" variant="ghost" disabled={rm.isPending} onClick={() => { if (confirm(`Delete "${d.title}"? It hasn't been sent, and it stays in Audit History.`)) rm.mutate(d); }}>Delete</Button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
      {sendFor && <SendToManagerDialog fundId={fundId} doc={sendFor} onClose={() => setSendFor(null)} />}
      {review && <ReviewDialog fundId={fundId} doc={review} onClose={() => setReview(null)} />}
    </Card>
  );
}

/** Shrinks full-size pages to fit the screen (like a PDF on a phone) instead of squeezing the text. */
function fitPages(el: HTMLElement) {
  const wrapper = el.querySelector<HTMLElement>(".docx-wrapper");
  const page = wrapper?.querySelector<HTMLElement>("section.docx");
  if (!wrapper || !page) return;
  wrapper.style.zoom = "1";
  const scale = Math.min(1, (el.clientWidth - 8) / (page.offsetWidth + 32));
  wrapper.style.zoom = String(scale);
}

function ReviewDialog({ fundId, doc, onClose }: { fundId: string; doc: any; onClose: () => void }) {
  const getUrl = useServerFn(fundTemplateDocumentUrlFn);
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const { url } = await getUrl({ data: { offeringId: fundId, versionId: doc.versionId } });
        if (off) return;
        setUrl(url);
        const bytes = await (await fetch(url)).arrayBuffer();
        if (!/\.docx$/i.test(doc.fileName ?? "")) { setState("ready"); return; }
        const { renderAsync } = await import("docx-preview");
        if (off || !box.current) return;
        await renderAsync(bytes, box.current, undefined, { inWrapper: true, ignoreLastRenderedPageBreak: false });
        fitPages(box.current);
        setState("ready");
      } catch { if (!off) setState("error"); }
    })();
    const onResize = () => box.current && fitPages(box.current);
    window.addEventListener("resize", onResize);
    return () => { off = true; window.removeEventListener("resize", onResize); };
  }, [doc.versionId]);
  const isDocx = /\.docx$/i.test(doc.fileName ?? "");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1rem)] max-w-5xl overflow-hidden p-3 sm:p-6">
        <DialogHeader>
          <DialogTitle>{doc.title}</DialogTitle>
          <DialogDescription>Filled in from the fund's details. {url && <a href={url} className="underline" target="_blank" rel="noreferrer">Download</a>}</DialogDescription>
        </DialogHeader>
        {state === "loading" && <p className="text-sm text-muted-foreground">Opening the document…</p>}
        {state === "error" && <p className="text-sm text-destructive">Couldn't open the document. Try Download instead.</p>}
        {isDocx ? <div ref={box} className="document-surface max-h-[75vh] overflow-auto rounded-md border" /> : url && state === "ready" && <iframe title={doc.title} src={url} className="h-[75vh] w-full rounded-md border bg-white" />}
      </DialogContent>
    </Dialog>
  );
}

/** Manager-only documents (like the Operating Agreement): pick the fund manager who signs. Investors are not asked. */
function SendToManagerDialog({ fundId, doc, onClose }: { fundId: string; doc: any; onClose: () => void }) {
  const ctx = useServerFn(fundSigningContextFn);
  const send = useServerFn(sendTemplateDocToSignatoryFn);
  const q = useQuery({ queryKey: ["fund-signing-ctx", fundId], queryFn: () => ctx({ data: { fundId } }) as Promise<any> });
  const [uid, setUid] = useState("");
  const m = useMutation({
    mutationFn: () => send({ data: { fundId, documentId: doc.id, managerUserId: uid } }),
    onSuccess: (r) => { toast.success(`Sent to ${r.name} to sign`); onClose(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const managers = (q.data?.managers ?? []) as { userId: string; name: string; email: string | null }[];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Send "{doc.title}" for signature</DialogTitle>
          <DialogDescription>Only the fund manager signs this document. Investors are not asked to sign it. Use Review first to check the filled document.</DialogDescription>
        </DialogHeader>
        {q.isLoading ? <p className="text-sm text-muted-foreground">Loading fund managers…</p> : (
          <div className="space-y-2">
            {managers.map((p) => (
              <label key={p.userId} className="flex items-center gap-2 rounded-md border p-2 text-sm">
                <input type="radio" name="mgr" checked={uid === p.userId} onChange={() => setUid(p.userId)} />
                <span>{p.name}{p.email ? <span className="text-muted-foreground"> · {p.email}</span> : " (no email)"}</span>
              </label>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!uid || m.isPending} onClick={() => m.mutate()}>{m.isPending ? "Sending…" : "Send"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
