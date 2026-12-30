import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ApprovalButton } from '@/components/approval-button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { uploadOnboardingDocForFn, managerUploadReviewsFn, managerUploadUrlFn, managerReviewUploadFn, completeTaxFormOutsideFn, completeVerificationOutsideFn, removeInvestorUploadFn } from '@/lib/investor-extras.functions';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { INVESTOR_DOCUMENT_TYPES as KINDS, investorDocumentTypeLabel } from '@/components/investor-document-types';
import { showOutsideVerification } from '@/lib/verification-status';

/** Manager/Harmonious upload on the investor's behalf. Uploading never verifies anyone. */
export function UploadForInvestor({ onboardingId, identityStatus }: { onboardingId: string; identityStatus?: string | null }) {
  const canShowVerification = showOutsideVerification(identityStatus);
  const upload = useServerFn(uploadOnboardingDocForFn), qc = useQueryClient();
  const load = useServerFn(managerUploadReviewsFn), open = useServerFn(managerUploadUrlFn), review = useServerFn(managerReviewUploadFn), completeOutside = useServerFn(completeTaxFormOutsideFn), verifyOutside = useServerFn(completeVerificationOutsideFn), removeUpload = useServerFn(removeInvestorUploadFn);
  const [verifying, setVerifying] = useState<string | null>(null), [vf, setVf] = useState({ provider: '', checkedOn: '', reference: '', note: '' });
  const saveVerify = async (id: string) => { setBusy(true); try { await verifyOutside({ data: { id, ...vf, reference: vf.reference || null } }); toast.success('Identity and screening marked approved'); setVerifying(null); await qc.invalidateQueries(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const q = useQuery({ queryKey: ['manager-upload-reviews', onboardingId], queryFn: () => load({ data: { onboardingId } }) });
  const [reviewing, setReviewing] = useState<string | null>(null), [note, setNote] = useState('');
  const decide = async (id: string, status: 'accepted' | 'needs_followup') => {
    setBusy(true);
    try { await review({ data: { id, status, note } }); toast.success(status === 'accepted' ? 'Document approved' : 'More information requested'); setReviewing(null); setNote(''); await qc.invalidateQueries(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const remove = async (id: string, reason: string) => {
    setBusy(true);
    try { await removeUpload({ data: { id, reason } }); toast.success('File removed'); await qc.invalidateQueries(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('tax_form'), [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false);
  const send = async () => {
    if (!file) return; setBusy(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer()); let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      await upload({ data: { onboardingId, kind, fileName: file.name, contentType: file.type, base64: btoa(bin) } });
      toast.success('Document added for the investor'); setFile(null); qc.invalidateQueries();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Card><CardHeader><CardTitle className="text-xl">Investor documents &amp; tax forms</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2 text-sm">
        <select aria-label="Document type" className="h-9 rounded-md border bg-background px-2" value={kind} onChange={(e) => setKind(e.target.value as any)}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <input aria-label="File" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <Button size="sm" disabled={!file || busy} onClick={send}>{busy ? 'Uploading…' : 'Upload'}</Button>
      </CardContent>
      <CardContent className="space-y-3">
        {q.isPending && <p className="text-sm text-muted-foreground">Loading documents…</p>}
        {q.isError && <p role="alert" className="text-sm text-destructive">Documents could not be loaded.</p>}
        <ul className="divide-y">{q.data?.map((row: { id: string; fileName: string; kind: string; status: string; note: string | null; canReview: boolean; canRemove: boolean }) => <li key={row.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="min-w-0 flex-1 basis-64 break-all text-base font-medium">{row.fileName}</p><div className="flex max-w-full flex-wrap items-center gap-2"><Badge variant="secondary" className="whitespace-normal text-left">{investorDocumentTypeLabel(row.kind)}</Badge><Badge variant="outline">{row.status === 'completed_outside' ? 'Approved' : row.status === 'accepted' ? 'Approved copy' : row.status === 'needs_followup' ? 'More information needed' : 'Awaiting review'}</Badge></div></div>
          {row.note && <p className="text-sm text-muted-foreground">{row.note}</p>}
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={async () => {
            const tab = window.open('about:blank', '_blank');
            try { const result = await open({ data: { onboardingId, id: row.id } }); if (tab) { tab.opener = null; tab.location.href = result.url; } else window.location.assign(result.url); }
            catch (e) { tab?.close(); toast.error((e as Error).message); }
          }}>View document</Button>{row.canRemove ? <RemoveUploadDialog row={row} busy={busy} onRemove={remove} /> : null}{(() => { const isTax = row.kind === 'tax_form' && (row.status === 'new' || row.status === 'accepted'); const canApprove = isTax || row.canReview; if (!canApprove) return null; return <><ApprovalButton title="Approve this copy?" description={isTax ? `${row.fileName}. This counts as the investor's completed W-9 or W-8, including forms signed outside the platform.` : `${row.fileName}. This approves the uploaded copy only, not the investor's identity, accreditation or funding.`} disabled={busy} onApprove={async () => { if (isTax) { setBusy(true); try { await completeOutside({ data: { id: row.id } }); toast.success('Copy approved'); await qc.invalidateQueries(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } } else { await decide(row.id, 'accepted'); } }}>Approve copy</ApprovalButton>{row.canReview && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setReviewing(row.id); setNote(''); }}>Request more</Button>}</>; })()}{canShowVerification && row.kind === 'identification' && (row.status === 'new' || row.status === 'accepted') && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setVerifying(row.id); setVf({ provider: '', checkedOn: '', reference: '', note: '' }); }}>Mark verification completed outside platform</Button>}</div>
          {canShowVerification && verifying === row.id && <div className="space-y-3 border-t pt-3">
            <p className="text-sm text-muted-foreground">Use this when identity and screening were done by another provider. Saving marks identity (KYC) and screening (AML) approved for this investor and keeps this file as proof. Harmonious compliance staff only.</p>
            <input aria-label="Provider" placeholder="Who did the check" className="h-11 w-full rounded-md border bg-background px-3 text-base" value={vf.provider} onChange={e => setVf({ ...vf, provider: e.target.value })} />
            <label className="block text-sm">Date of check<input aria-label="Date of check" type="date" className="mt-1 h-11 w-full rounded-md border bg-background px-3 text-base" value={vf.checkedOn} onChange={e => setVf({ ...vf, checkedOn: e.target.value })} /></label>
            <input aria-label="Reference" placeholder="Reference number (optional)" className="h-11 w-full rounded-md border bg-background px-3 text-base" value={vf.reference} onChange={e => setVf({ ...vf, reference: e.target.value })} />
            <Textarea aria-label="Confirmation note" placeholder="Confirm identity and screening passed" value={vf.note} onChange={e => setVf({ ...vf, note: e.target.value })} />
            <div className="flex flex-wrap gap-2"><ApprovalButton title="Mark identity and screening approved?" description={`${row.fileName}. This records that ${vf.provider || 'the outside provider'} verified this investor and marks KYC and AML approved.`} disabled={busy || !vf.provider.trim() || !vf.checkedOn || !vf.note.trim()} onApprove={() => { void saveVerify(row.id); }}>Save and approve</ApprovalButton><Button className="min-h-11 text-base" variant="ghost" disabled={busy} onClick={() => setVerifying(null)}>Go back</Button></div>
          </div>}
          {reviewing === row.id && <div className="space-y-3 border-t pt-3">
            <Textarea aria-label="What is needed" placeholder="What does the investor need to provide?" value={note} onChange={e => setNote(e.target.value)} />
            <div className="flex flex-wrap gap-2"><Button size="sm" disabled={busy || !note.trim()} onClick={() => decide(row.id, 'needs_followup')}>Send request</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => setReviewing(null)}>Cancel</Button></div>
          </div>}
        </li>)}</ul>
      </CardContent></Card>
  );
}

/** Removal needs a written reason: the file name and the reason are kept in the investor's activity. */
function RemoveUploadDialog({ row, busy, onRemove }: { row: { id: string; fileName: string }; busy: boolean; onRemove: (id: string, reason: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  const tooShort = reason.trim().length > 0 && reason.trim().length < 8;
  const go = async () => {
    setSending(true);
    try { await onRemove(row.id, reason.trim()); setOpen(false); setReason(''); }
    finally { setSending(false); }
  };
  return <>
    <Button size="sm" variant="outline" disabled={busy} onClick={() => setOpen(true)}>Remove</Button>
    <AlertDialog open={open} onOpenChange={(value) => { if (!value) { setReason(''); setSending(false); } setOpen(value); }}>
      <AlertDialogContent className="w-[calc(100%-2rem)] rounded-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-xl">Remove {row.fileName}?</AlertDialogTitle>
          <AlertDialogDescription className="text-base leading-relaxed">This file will no longer count toward this investor's checklist or the distribution's tax evidence. The removal is recorded with your reason.</AlertDialogDescription>
        </AlertDialogHeader>
        <label className="block text-sm">Why are you removing this file?
          <Textarea aria-label="Reason for removing this file" className="mt-1 min-h-24 text-base" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: this file belongs to a different investor." />
        </label>
        {tooShort ? <p className="text-sm text-muted-foreground">Please add a little more detail, at least 8 characters.</p> : null}
        <AlertDialogFooter className="gap-2">
          <Button variant="outline" className="min-h-11 text-base" disabled={sending} onClick={() => setOpen(false)}>Go back</Button>
          <Button className="min-h-11 text-base" disabled={sending || reason.trim().length < 8} onClick={() => void go()}>{sending ? 'Removing...' : 'Remove file'}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
