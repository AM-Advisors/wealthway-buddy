import { versionLabel } from "@/lib/version-label";
import { CountersignTimingCard } from "@/components/countersign-timing-card";
import { SubscriptionSigningCard } from "@/components/subscription-signing-card";
import { invalidateFund } from "@/lib/fund-query-keys";
import { useIsSuperAdmin } from "@/lib/use-is-super-admin";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  activateDocumentVersionFn,
  approveDocumentVersionFn,
  createSetupDocumentFn,
  renameSetupDocumentFn,
  listSetupDocumentsFn,
  decideChangeRequestFn,
  requestDocumentChangeFn,
  resolveResignItemFn,
  rolloutPreviewFn,
  saveSigningConfigFn,
  setDocumentUsageFn,
  uploadDocumentVersionFn,
} from "@/lib/fund-setup-canonical.functions";
import {
  BLOCK_FIELDS,
  BLOCK_FIELD_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  DOCUMENT_USAGES,
  DOCUMENT_USAGE_LABELS,
  SIGNER_ROLES,
  SIGNER_ROLE_LABELS,
  VERSION_STATE_LABELS,
  ROLLOUT_LABELS,
  documentVersionBadge,
  placementMissingLabel,
  type RolloutScope,
  type BlockField,
  type DocumentCategory,
  type DocumentUsage,
  type SignerConfig,
  type SignerRole,
} from "@/lib/offering-document-model";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { listSendableDocumentsFn, sendDocumentsFn } from "@/lib/offering-document-send.functions";
import { OfferingDocumentPreview, OfferingDocumentViewButton } from "@/components/offering-document-preview";
import { SignatureBlockEditor } from "@/components/signature-block-editor";

const CORE: DocumentCategory[] = ["operating_agreement", "subscription_agreement", "ppm"];
const PROFILE_TYPES = ["individual", "joint", "trust", "llc", "corporation", "partnership", "ira"];

type Data = Awaited<ReturnType<typeof listSetupDocumentsFn>>;
type Doc = Data["documents"][number];

export function OfferingDocumentsSetup({ offeringId, onChanged }: { offeringId: string; onChanged?: () => void }) {
  const qc = useQueryClient();
  const load = useServerFn(listSetupDocumentsFn);
  const create = useServerFn(createSetupDocumentFn);
  const q = useQuery({ queryKey: ["offering-docs-setup", offeringId], queryFn: () => load({ data: { offeringId } }) });
  const refresh = () => {
    const refreshed = qc.invalidateQueries({ queryKey: ["offering-docs-setup", offeringId] });
    void invalidateFund(qc, offeringId);
    onChanged?.();
    return refreshed;
  };
  const [otherName, setOtherName] = useState("");
  const [coreNames, setCoreNames] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<DocumentCategory | null>(null);
  const addingRef = useRef(false);
  const [setupDocumentId, setSetupDocumentId] = useState<string | null>(null);

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading offering documents…</p>;
  if (q.error || !q.data) return <p className="text-sm text-destructive">Offering documents couldn't be loaded.</p>;
  const d = q.data;
  const add = async (category: DocumentCategory, title?: string) => {
    if (addingRef.current) return;
    addingRef.current = true;
    setAdding(category);
    try {
      const created = await create({ data: { offeringId, category, title: title ?? null } });
      setSetupDocumentId(created.id);
      if (category === "other") setOtherName("");
      await refresh();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      addingRef.current = false;
      setAdding(null);
    }
  };
  const byCategory = (c: DocumentCategory) => d.documents.find((x) => x.category === c);

  return (
    <>
    {q.data.canRelease && <SubscriptionSigningCard offeringId={offeringId} />}
    {q.data.canRelease && <CountersignTimingCard offeringId={offeringId} />}
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Offering Documents</CardTitle>
        <p className="text-sm text-muted-foreground">
          The uploaded file is the document. Each replacement becomes a new version; earlier versions and signed copies are kept.
          {!d.canEdit && " Only Harmonious can change this section."}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {CORE.map((c) => {
          const doc = byCategory(c);
          return doc ? (
            <DocumentRow key={c} doc={doc} data={d} offeringId={offeringId} onChanged={refresh} openSetup={doc.id === setupDocumentId} />
          ) : (
            <div key={c} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3">
              <span className="text-sm">{DOCUMENT_CATEGORY_LABELS[c]} <span className="text-muted-foreground">- not added</span></span>
              {d.canEdit && <span className="flex flex-wrap items-center gap-2">
                <Input aria-label={`Name for ${DOCUMENT_CATEGORY_LABELS[c]} (optional)`} className="h-9 w-64" maxLength={200} placeholder={`Name (optional), default ${DOCUMENT_CATEGORY_LABELS[c]}`} value={coreNames[c] ?? ""} onChange={(e) => setCoreNames({ ...coreNames, [c]: e.target.value })} />
                <Button size="sm" variant="outline" disabled={adding !== null} aria-busy={adding === c} onClick={() => add(c, coreNames[c]?.trim() || undefined)}>{adding === c ? <><Loader2 className="size-4 animate-spin motion-reduce:animate-none" />Adding…</> : "Add and set up"}</Button>
              </span>}
            </div>
          );
        })}
        {d.documents.filter((x) => x.category === "other").map((doc) => (
          <DocumentRow key={doc.id} doc={doc} data={d} offeringId={offeringId} onChanged={refresh} openSetup={doc.id === setupDocumentId} />
        ))}
        {d.canEdit && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="grow space-y-1">
              <Label htmlFor="other-doc">Other Offering Document</Label>
              <Input id="other-doc" placeholder="Document name, e.g. Side Letter Form" disabled={adding === "other"} value={otherName} onChange={(e) => setOtherName(e.target.value)} />
            </div>
            <Button size="sm" variant="outline" disabled={!otherName.trim() || adding !== null} aria-busy={adding === "other"} onClick={() => add("other", otherName)}>{adding === "other" ? <><Loader2 className="size-4 animate-spin motion-reduce:animate-none" />Adding…</> : "Add and set up"}</Button>
          </div>
        )}
      </CardContent>
    </Card>
    </>
  );
}

function DocumentRow({ doc, data, offeringId, onChanged, openSetup }: { doc: Doc; data: Data; offeringId: string; onChanged: () => void; openSetup: boolean }) {
  const isSuper = useIsSuperAdmin();
  const upload = useServerFn(uploadDocumentVersionFn);
  const approve = useServerFn(approveDocumentVersionFn);
  const setUsage = useServerFn(setDocumentUsageFn);
  const activate = useServerFn(activateDocumentVersionFn);
  const preview = useServerFn(rolloutPreviewFn);
  const resolveResign = useServerFn(resolveResignItemFn);
  const decide = useServerFn(decideChangeRequestFn);
  const [open, setOpen] = useState(openSetup);
  useEffect(() => {
    if (openSetup) setOpen(true);
  }, [openSetup]);
  const [busy, setBusy] = useState(false);
  const needsSigning = doc.usage === "signature";
  const [effective, setEffective] = useState("");
  const [rollout, setRollout] = useState<{ version: number; r: Awaited<ReturnType<typeof rolloutPreviewFn>> } | null>(null);
  const [showRequest, setShowRequest] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [viewVersion, setViewVersion] = useState<number | null>(null);
  const [placing, setPlacing] = useState(false);
  const latest = doc.versions[0];
  const placementReady = doc.placement.ready;
  const needsPlacement = needsSigning && !!latest && !placementReady;
  const latestBadge = latest ? documentVersionBadge({ state: latest.state, usage: doc.usage, placementReady }) : null;
  const openPlacement = () => { setOpen(true); setPlacing(true); };
  const active = doc.versions.find((v) => v.isActive);
  const previewVersion = active ?? latest;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      onChanged();
      return true;
    } catch (e: any) {
      toast.error(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const path = `${offeringId}/setup/${doc.id}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
    await run(async () => {
      const { error } = await supabase.storage.from("offering-files").upload(path, file);
      if (error) throw new Error(error.message);
      await upload({ data: { documentId: doc.id, filePath: path, fileName: file.name, fileSizeBytes: file.size, effectiveDate: effective || null } });
      // Signature documents default to Signature Required so the blocks can be added right away.
      if (!doc.usage && (doc.category === "subscription_agreement" || doc.category === "operating_agreement")) {
        await setUsage({ data: { documentId: doc.id, usage: "signature", applicability: { profileTypes: [], classKeys: [] } } });
      }
      setOpen(true);
    }, "Document uploaded: now add the signature blocks, then approve");
  };

  const startActivate = async (version: number) => {
    try {
      const r = await preview({ data: { documentId: doc.id } });
      // First version with nobody affected: finish in one click, no rollout question.
      if (!r.hasActive && !doc.resignOpen.length) {
        await run(async () => {
          const selected = doc.versions.find((v) => v.version === version);
          if (selected?.reviewState === "pending") await approve({ data: { documentId: doc.id, version } });
          return activate({ data: { documentId: doc.id, version, scope: "new_only" } });
        }, "Version is now the Fund template");
        return;
      }
      setRollout({ version, r });
    } catch (e: any) {
      toast.error(e.message);
    }
  };
  const u = doc.usageCounts;
  const signedSummary = Object.entries(u.signedByVersion).sort((a, b) => Number(b[0]) - Number(a[0])).map(([v, n]) => `${n} signed on v${v}`);
  const appliesTo = (doc.applicability.profileTypes?.length || doc.applicability.classKeys?.length)
    ? [...(doc.applicability.profileTypes ?? []), ...(doc.applicability.classKeys ?? []).map((c) => `class ${c}`)].join(", ")
    : "All investors";
  const pendingRequests = doc.changeRequests.filter((r) => r.status === "pending");

  return (
    <div className="rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">{doc.title}{data.canEdit && <RenameDocument documentId={doc.id} title={doc.title} onChanged={onChanged} />}</p>
          <p className="text-xs text-muted-foreground">
            {active ? `Fund template v${active.version} (in use)` : latest ? "Draft, not in use yet" : "Needs setup"}
            {" · "}{doc.usage ? DOCUMENT_USAGE_LABELS[doc.usage] : "Usage not chosen"}
            {" · "}{appliesTo}
          </p>
          {(signedSummary.length > 0 || u.waiting > 0) && (
            <p className="text-xs text-muted-foreground">
              {[...signedSummary, u.waiting ? `${u.waiting} waiting to sign` : null, u.individual ? `${u.individual} individual version(s)` : null].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {doc.resignOpen.length > 0 && <Badge variant="destructive">{doc.resignOpen.length} re-sign needed</Badge>}
          {pendingRequests.length > 0 && <Badge variant="secondary">{pendingRequests.length} change request(s)</Badge>}
          {latest && latestBadge && <Badge variant={latestBadge.ready ? "default" : latestBadge.label === "Needs Fund Signatory" ? "destructive" : "secondary"}>{latest.state === "uploaded_review_required" ? "New version uploaded" : latestBadge.label}</Badge>}
          {previewVersion && <OfferingDocumentViewButton onClick={() => setViewVersion(previewVersion.version)} />}
          {needsSigning && latest && data.canRelease && (
            <Button size="sm" variant="outline" onClick={openPlacement}>Signature spots (optional)</Button>
          )}
          {data.canRelease && latest && latest.approval !== "superseded" && !latest.isActive && latest.rolloutScope !== "single" && (
            <Button size="sm" disabled={busy || !doc.usage || (latest.reviewState && latest.reviewState !== "approved" && !(latest.reviewState === "pending" && data.canEdit && (latest.canReview || isSuper))) || (needsSigning && latest.signingStatus !== "confirmed")} onClick={() => { setOpen(true); void startActivate(latest.version); }}>{latest.approval === "approved" || latest.approvedTemplate ? "Make available" : "Approve and make available"}</Button>
          )}
          {!data.canEdit && active && <Button size="sm" variant="outline" onClick={() => setShowRequest(!showRequest)}>Request a change</Button>}
          {active && data.canRelease && <Button size="sm" onClick={() => setSendOpen(true)}>Send</Button>}
          <Button size="sm" variant={latest ? "ghost" : "default"} onClick={() => setOpen(!open)}>{open ? "Hide" : latest ? "Manage" : "Set up"}</Button>
        </div>
      </div>

      {needsPlacement && (
        <p className="mt-2 text-xs text-destructive">
          Investors can't sign this yet. Still needed: {doc.placement.missing.map(placementMissingLabel).join(", ")}.
          {data.canRelease && <> Choose who countersigns in <span className="font-medium">Investor Onboarding Settings, Documents &amp; signing</span>.</>}
        </p>
      )}

      {sendOpen && active && <SendDocDialog doc={doc} offeringId={offeringId} onClose={() => setSendOpen(false)} onSent={onChanged} />}
      {viewVersion !== null && <OfferingDocumentPreview offeringId={offeringId} documentId={doc.id} version={viewVersion} title={doc.title} onClose={() => setViewVersion(null)} />}

      {showRequest && !data.canEdit && <ChangeRequestForm doc={doc} offeringId={offeringId} onDone={() => { setShowRequest(false); onChanged(); }} />}

      {doc.changeRequests.length > 0 && (
        <div className="mt-3 space-y-1 rounded-md bg-muted/40 p-2 text-xs">
          <p className="font-medium">Change requests</p>
          {doc.changeRequests.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{new Date(r.requestedAt).toLocaleDateString()} · {r.fileName} · {ROLLOUT_LABELS[r.scope]}{r.note ? ` · "${r.note}"` : ""} · <span className="capitalize">{r.status}</span>{r.decisionNote ? ` (${r.decisionNote})` : ""}</span>
              {data.canEdit && r.status === "pending" && (r.mine && !isSuper ? <span className="text-muted-foreground">Another team member must decide</span> : (
                <span className="flex gap-1">
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => decide({ data: { id: r.id, decision: "accept" } }), "Added as a new version: review, set signature blocks and approve").then(() => setOpen(true))}>Accept as new version</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => { const note = window.prompt("Reason for declining"); if (note) void run(() => decide({ data: { id: r.id, decision: "decline", note } }), "Request declined"); }}>Decline</Button>
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      {data.canRelease && doc.resignOpen.length > 0 && (
        <div className="mt-3 space-y-1 rounded-md border border-destructive/40 p-2 text-xs">
          <p className="font-medium">Re-sign needed ({doc.resignOpen.length})</p>
          <p className="text-muted-foreground">Send each investor the new version with the usual send button, then mark it here. Nothing is sent automatically.</p>
          {doc.resignOpen.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>Investment {r.onboardingId.slice(0, 8)} · v{r.from ?? "?"} → v{r.to}</span>
              <span className="flex gap-1">
                {(["sent", "signed", "waived"] as const).map((st) => (
                  <Button key={st} size="sm" variant="ghost" disabled={busy} className="capitalize" onClick={() => run(() => resolveResign({ data: { id: r.id, status: st } }), "Updated")}>{st === "waived" ? "Not needed" : `Mark ${st}`}</Button>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}

      {open && (
        <div className="mt-3 space-y-4">
          <Step n={1} title="Upload the document" done={doc.versions.length > 0}>
            {data.canEdit && (
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor={`eff-${doc.id}`}>Effective date (optional)</Label>
                  <Input id={`eff-${doc.id}`} type="date" value={effective} onChange={(e) => setEffective(e.target.value)} />
                </div>
                <Label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm">
                  {busy ? "Uploading…" : latest ? "Upload new version" : "Upload Document"}
                  <input type="file" accept="application/pdf" className="sr-only" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
                </Label>
              </div>
            )}
            {latest && <p className="text-xs text-muted-foreground">Latest: Version {versionLabel(latest.version)} · {latest.fileName ?? "file"}</p>}
          </Step>

          <Step n={2} title="How it is used and who it applies to" done={!!doc.usage}>
            <UsageEditor doc={doc} data={{ ...data, canEdit: data.canRelease }} busy={busy} onSave={(usage, applicability) => run(() => setUsage({ data: { documentId: doc.id, usage, applicability } }), "Usage saved")} />
          </Step>

          {needsSigning && (
            <Step n={3} title="Signature blocks and spots on the PDF" done={latest?.signingStatus === "confirmed" && placementReady}>
              {!latest ? <p className="text-sm text-muted-foreground">Upload the document first, then add its signature blocks here.</p>
                : <SigningEditor key={`${latest.version}-${latest.signingStatus}`} doc={doc} version={latest} data={{ ...data, canEdit: data.canRelease }} onChanged={onChanged} />}
              {latest && (
                <div className="mt-2 space-y-2 border-t pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-medium">
                      Signature spots on the PDF{" "}
                      {placementReady ? <span className="text-muted-foreground">· optional, signers place their signature in the signing window</span> : <span className="text-destructive">· still needed: {doc.placement.missing.map(placementMissingLabel).join(", ")}</span>}
                    </p>
                    {data.canRelease && <Button size="sm" variant={placing ? "ghost" : "outline"} onClick={() => setPlacing(!placing)}>{placing ? "Close" : "Signature spots (optional)"}</Button>}
                  </div>
                  <p className="text-xs text-muted-foreground">Optional: drag the investor signature (and the fund manager signature when the fund countersigns) onto exact lines of the PDF. Signing works without this.</p>
                  {placing && data.canRelease && <SignatureBlockEditor documentId={doc.id} onSaved={onChanged} onClose={() => { setPlacing(false); onChanged(); }} />}
                </div>
              )}
            </Step>
          )}

          <section aria-label="Version history" className="space-y-2 border-t pt-3">
            <h3 className="text-sm font-medium">Version history</h3>
            {doc.versions.length === 0 && <p className="text-sm text-muted-foreground">No file uploaded yet.</p>}
            {doc.versions.map((v) => (
              <div key={v.version} className="rounded-md bg-muted/40 p-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words">
                    Version {versionLabel(v.version)} · {v.fileName ?? "file"} · {new Date(v.uploadedAt).toLocaleDateString()}
                    {v.effectiveDate ? ` · effective ${v.effectiveDate}` : ""}
                  </span>
                  <Badge variant="outline">{v.isActive ? "In use (template)" : v.rolloutScope === "single" && v.approval === "approved" ? "Individual version" : v.state === "uploaded_review_required" ? "New version uploaded" : VERSION_STATE_LABELS[v.state]}</Badge>
                  <OfferingDocumentViewButton onClick={() => setViewVersion(v.version)} />
                </div>
              </div>
            ))}
          </section>

          {rollout && (
            <RolloutDialog
              version={rollout.version}
              preview={rollout.r}
              busy={busy}
              onCancel={() => setRollout(null)}
              onConfirm={(scope, targetOnboardingId, note) =>
                run(async () => {
                  const selected = doc.versions.find((v) => v.version === rollout.version);
                  if (selected?.reviewState === "pending") {
                    await approve({ data: { documentId: doc.id, version: rollout.version } });
                  }
                  return activate({ data: { documentId: doc.id, version: rollout.version, scope, targetOnboardingId, note } });
                }, scope === "single" ? "Individual version assigned" : "Version is now the Fund template").then((saved) => { if (saved) setRollout(null); })
              }
            />
          )}
        </div>
      )}
    </div>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <section className="rounded-md border p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-medium ${done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{done ? "✓" : n}</span>
        <p className="text-sm font-medium">{title}</p>
      </div>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function UsageEditor({ doc, data, busy, onSave }: { doc: Doc; data: Data; busy: boolean; onSave: (u: DocumentUsage, a: { profileTypes: string[]; classKeys: string[] }) => Promise<boolean> }) {
  const [usage, setUsage] = useState<DocumentUsage | "">(doc.usage ?? "");
  const [profiles, setProfiles] = useState<string[]>(doc.applicability.profileTypes ?? []);
  const [classes, setClasses] = useState((doc.applicability.classKeys ?? []).join(", "));
  const [saved, setSaved] = useState({ usage: doc.usage ?? "", profiles: doc.applicability.profileTypes ?? [], classes: doc.applicability.classKeys ?? [] });
  const [saving, setSaving] = useState(false);
  const classKeys = classes.split(",").map((s) => s.trim()).filter(Boolean);
  const normalize = (values: string[]) => JSON.stringify([...new Set(values)].sort());
  const changed = usage !== saved.usage || normalize(profiles) !== normalize(saved.profiles) || normalize(classKeys) !== normalize(saved.classes);
  const disabled = !data.canEdit || busy || saving;
  const submit = async () => {
    if (!usage || disabled) return;
    setSaving(true);
    try {
      if (await onSave(usage, { profileTypes: profiles, classKeys })) {
        setSaved({ usage, profiles: [...profiles], classes: classKeys });
      }
    } finally {
      setSaving(false);
    }
  };
  const restore = () => {
    setUsage(saved.usage as DocumentUsage | "");
    setProfiles(saved.profiles);
    setClasses(saved.classes.join(", "));
  };
  const toggle = (p: string) => setProfiles((xs) => (xs.includes(p) ? xs.filter((x) => x !== p) : [...xs, p]));
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">How is this document used?</p>
      <p className="text-xs text-muted-foreground">Select or unselect any option to update this document's usage.</p>
      <div className="flex flex-wrap gap-2">
        {DOCUMENT_USAGES.map((u) => (
          <Button key={u} size="sm" variant={usage === u ? "default" : "outline"} disabled={disabled} onClick={() => setUsage(u)}>{DOCUMENT_USAGE_LABELS[u]}</Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Applies to profile types (none selected = all):</p>
      <div className="flex flex-wrap gap-1">
        {PROFILE_TYPES.map((p) => (
          <Button key={p} size="sm" variant={profiles.includes(p) ? "secondary" : "ghost"} disabled={disabled} onClick={() => toggle(p)} className="capitalize">{p}</Button>
        ))}
      </div>
      {data.hasMultipleClasses && (
        <div className="space-y-1">
          <Label htmlFor={`cls-${doc.id}`} className="text-xs">Applies to classes (comma-separated keys, blank = all)</Label>
          <Input id={`cls-${doc.id}`} value={classes} disabled={disabled} onChange={(e) => setClasses(e.target.value)} />
        </div>
      )}
      {!!saved.usage && !changed && (
        <div role="status" className="flex items-center gap-2 rounded-md border bg-muted px-3 py-2 text-sm font-medium text-foreground">
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
          Saved
        </div>
      )}
      {data.canEdit && (!saved.usage || changed) && (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={disabled || !usage} onClick={submit}>{saving ? "Saving…" : "Save usage"}</Button>
          {changed && <Button size="sm" variant="ghost" disabled={disabled} onClick={restore}>Cancel</Button>}
        </div>
      )}
    </div>
  );
}

function SigningEditor({ doc, version, data, onChanged }: { doc: Doc; version: Doc["versions"][number]; data: Data; onChanged: () => void }) {
  const save = useServerFn(saveSigningConfigFn);
  const confirmed = version.signingStatus === "confirmed";
  const [signers, setSigners] = useState<SignerConfig[]>(version.signingConfig?.signers ?? []);
  const [savedSigners, setSavedSigners] = useState<SignerConfig[]>(version.signingConfig?.signers ?? []);
  const [savedConfirmed, setSavedConfirmed] = useState(confirmed);
  const [saving, setSaving] = useState(false);
  const changed = JSON.stringify(signers) !== JSON.stringify(savedSigners);
  const showConfirmation = !savedConfirmed || changed;
  const has = (r: SignerRole) => signers.find((s) => s.role === r);
  const toggleRole = (r: SignerRole) =>
    setSigners((xs) => (has(r) ? xs.filter((s) => s.role !== r) : [...xs, { role: r, fields: ["signature", "printed_name", "date_signed"], order: xs.length + 1 }]));
  const toggleField = (r: SignerRole, f: BlockField) =>
    setSigners((xs) => xs.map((s) => (s.role !== r ? s : { ...s, fields: s.fields.includes(f) ? s.fields.filter((x) => x !== f) : [...s.fields, f] })));
  const restoreConfirmed = () => setSigners(savedSigners);
  const submit = async (confirm: boolean) => {
    if (saving) return;
    setSaving(true);
    try {
      await save({ data: { documentId: doc.id, version: version.version, config: { signers }, confirm } });
      setSavedSigners(signers);
      setSavedConfirmed(confirm);
      toast.success(confirm ? "Signing setup confirmed" : "Signing setup saved");
      onChanged();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="mt-2 space-y-2 border-t pt-2">
      <p className="text-xs font-medium">
        Signing setup for Version {versionLabel(version.version)}
        {version.signingStatus === "needs_review" && !savedConfirmed && <span className="text-destructive"> · Signing Setup Needs Review</span>}
      </p>
      <p className="text-xs text-muted-foreground">Select or unselect any option to update this document's signing setup.</p>
      {data.canEdit && signers.length === 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-2">
          <span className="text-xs text-muted-foreground">Quick start:</span>
          <Button size="sm" variant="outline" onClick={() => setSigners([
            { role: "investor", fields: ["signature", "printed_name", "date_signed"], order: 1 },
            { role: "fund_signatory", fields: ["signature", "printed_name", "title", "entity_name", "date_signed"], order: 2 },
          ])}>Investor + Fund Signatory</Button>
          <Button size="sm" variant="outline" onClick={() => setSigners([
            { role: "investor", fields: ["signature", "printed_name", "date_signed"], order: 1 },
            { role: "joint_investor", fields: ["signature", "printed_name", "date_signed"], order: 2 },
            { role: "entity_authorized_signer", fields: ["signature", "printed_name", "title", "entity_name", "date_signed"], order: 3 },
            { role: "fund_signatory", fields: ["signature", "printed_name", "title", "entity_name", "date_signed"], order: 4 },
          ])}>All investor types + Fund Signatory</Button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Choose who signs, then the fields in each signature block.</p>
      <div className="flex flex-wrap gap-1">
        {SIGNER_ROLES.map((r) => (
          <Button key={r} size="sm" variant={has(r) ? "secondary" : "ghost"} disabled={!data.canEdit || saving} onClick={() => toggleRole(r)}>{SIGNER_ROLE_LABELS[r]}</Button>
        ))}
      </div>
      {signers.map((s) => (
        <div key={s.role} className="flex flex-wrap items-center gap-1 text-xs">
          <span className="w-40 font-medium">{SIGNER_ROLE_LABELS[s.role]}</span>
          {BLOCK_FIELDS.map((f) => (
            <label key={f} className="inline-flex items-center gap-1 rounded border px-2 py-1">
              <input type="checkbox" checked={s.fields.includes(f)} disabled={!data.canEdit || saving} onChange={() => toggleField(s.role, f)} />
              {BLOCK_FIELD_LABELS[f]}
            </label>
          ))}
        </div>
      ))}
      {has("fund_signatory") && !data.hasFundSignatory && (
        <p className="text-xs text-destructive">Add a Fund Signatory in the Fund Signatories section first.</p>
      )}
      {savedConfirmed && !changed && (
        <div role="status" className="flex items-center gap-2 rounded-md border bg-muted px-3 py-2 text-sm font-medium text-foreground">
          <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
          Confirmed
        </div>
      )}
      {data.canEdit && showConfirmation && (
        <div className="flex gap-2">
          {savedConfirmed ? (
            <Button size="sm" variant="outline" disabled={saving} onClick={restoreConfirmed}>Cancel</Button>
          ) : (
            <Button size="sm" variant="outline" disabled={saving} onClick={() => submit(false)}>Save draft</Button>
          )}
          <Button size="sm" disabled={saving} onClick={() => submit(true)}>{saving ? "Saving…" : "Confirm signing setup"}</Button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">This sets who signs. Place their signature spots on the PDF below.</p>
    </div>
  );
}

function ScopePicker({ scope, setScope, counts, hasActive, investors, target, setTarget }: {
  scope: RolloutScope; setScope: (s: RolloutScope) => void; counts?: { new_only: number; all: number; resign: number } | undefined; hasActive: boolean;
  investors: { onboardingId: string; name: string }[]; target: string; setTarget: (s: string) => void;
}) {
  const help: Record<RolloutScope, string> = {
    new_only: "New investors and anyone not yet sent get this version. Anyone already sent or signed keeps theirs.",
    all: "Becomes the template, and everyone already sent or signed is listed as needing to re-sign.",
    single: "Used only for one investor (e.g. a side letter or corrected copy). The Fund template doesn't change.",
  };
  const opts: RolloutScope[] = hasActive ? ["new_only", "all", "single"] : ["new_only", "single"];
  return (
    <div className="space-y-2">
      {opts.map((o) => (
        <label key={o} className={`flex cursor-pointer gap-2 rounded-md border p-2 ${scope === o ? "border-primary" : ""}`}>
          <input type="radio" checked={scope === o} onChange={() => setScope(o)} />
          <span>
            <span className="font-medium">{o === "new_only" && !hasActive ? "All investors (first template)" : ROLLOUT_LABELS[o]}</span>
            {counts && o !== "single" && <span className="text-muted-foreground"> · {o === "all" ? `${counts.all} investor(s), ${counts.resign} to re-sign` : `${counts.new_only} investor(s) not yet sent`}</span>}
            <span className="block text-xs text-muted-foreground">{help[o]}</span>
          </span>
        </label>
      ))}
      {scope === "single" && (
        <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Choose the investor…</option>
          {investors.map((i) => <option key={i.onboardingId} value={i.onboardingId}>{i.name} · {i.onboardingId.slice(0, 8)}</option>)}
        </select>
      )}
    </div>
  );
}

function RolloutDialog({ version, preview, busy, onCancel, onConfirm }: {
  version: number; preview: Awaited<ReturnType<typeof rolloutPreviewFn>>; busy: boolean; onCancel: () => void;
  onConfirm: (scope: RolloutScope, target: string | null, note: string | null) => void;
}) {
  const [scope, setScope] = useState<RolloutScope>("new_only");
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="space-y-3 rounded-md border border-primary/40 p-3 text-sm">
      <p className="font-medium">Who should get Version {versionLabel(version)}?</p>
      <ScopePicker scope={scope} setScope={setScope} counts={preview.counts} hasActive={preview.hasActive} investors={preview.investors} target={target} setTarget={setTarget} />
      <Input placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="text-xs text-muted-foreground">Signed documents never change and nothing is emailed or sent automatically.</p>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy || (scope === "single" && !target)} onClick={() => onConfirm(scope, scope === "single" ? target : null, note || null)}>Confirm</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

function ChangeRequestForm({ doc, offeringId, onDone }: { doc: Doc; offeringId: string; onDone: () => void }) {
  const request = useServerFn(requestDocumentChangeFn);
  const [file, setFile] = useState<File | null>(null);
  const [scope, setScope] = useState<RolloutScope>("new_only");
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const path = `${offeringId}/requests/${doc.id}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
      const { error } = await supabase.storage.from("offering-files").upload(path, file);
      if (error) throw new Error(error.message);
      await request({ data: { documentId: doc.id, filePath: path, fileName: file.name, fileSizeBytes: file.size, scope, targetOnboardingId: scope === "single" ? target || null : null, note: note || null } });
      toast.success("Change request sent to Harmonious");
      onDone();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 space-y-2 rounded-md border p-3 text-sm">
      <p className="font-medium">Request a change to {doc.title}</p>
      <Label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm">
        {file ? file.name : "Choose the new file (PDF)"}
        <input type="file" accept="application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Label>
      <ScopePicker scope={scope} setScope={setScope} hasActive investors={[]} target={target} setTarget={setTarget} />
      {scope === "single" && <Input placeholder="Which investor? (name)" value={note} onChange={(e) => setNote(e.target.value)} />}
      {scope !== "single" && <Input placeholder="Note for Harmonious (optional)" value={note} onChange={(e) => setNote(e.target.value)} />}
      <p className="text-xs text-muted-foreground">Harmonious reviews the file, sets its signature blocks and puts it in use.</p>
      <Button size="sm" disabled={busy || !file} onClick={submit}>Send request</Button>
    </div>
  );
}

/** Send one in-use offering document straight to chosen investors, from its row. */
function SendDocDialog({ doc, offeringId, onClose, onSent }: { doc: Doc; offeringId: string; onClose: () => void; onSent: () => void }) {
  const list = useServerFn(listSendableDocumentsFn);
  const send = useServerFn(sendDocumentsFn);
  const q = useQuery({ queryKey: ["sendable-docs", offeringId], queryFn: () => list({ data: { offeringId } }) });
  const [invs, setInvs] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const investors = q.data?.investors ?? [];

  const submit = async () => {
    setBusy(true);
    try {
      const r = await send({ data: { offeringId, documentIds: [doc.id], onboardingIds: invs, note: note || null } });
      toast.success(`Sent to ${r.results.filter((x: any) => x.documents > 0).length} investor(s).`);
      r.results.filter((x: any) => x.skipped).forEach((s: any) => toast.message(`${s.name}: ${s.skipped}`));
      onSent();
      onClose();
    } catch (e: any) {
      toast.error(e?.message ?? "Could not send that document.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Send "{doc.title}"</DialogTitle>
          <DialogDescription>Each chosen investor gets an email with a sign-in link and sees the document in their portal. Investors only receive it if it applies to them.</DialogDescription>
        </DialogHeader>
        {q.isLoading ? <p className="text-sm text-muted-foreground">Loading investors…</p> : investors.length === 0 ? (
          <p className="text-sm text-muted-foreground">No investors on this fund yet.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Investors</Label>
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => setInvs(invs.length === investors.length ? [] : investors.map((i: any) => i.onboardingId))}>
                {invs.length === investors.length ? "Clear" : "Select all"}
              </button>
            </div>
            <div className="max-h-60 space-y-2 overflow-y-auto rounded-md border p-2">
              {investors.map((i: any) => (
                <label key={i.onboardingId} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={invs.includes(i.onboardingId)} onCheckedChange={() => setInvs(invs.includes(i.onboardingId) ? invs.filter((x) => x !== i.onboardingId) : [...invs, i.onboardingId])} />
                  <span>{i.name}{!i.hasEmail && <span className="text-muted-foreground"> (no email)</span>}</span>
                </label>
              ))}
            </div>
            <div className="space-y-1">
              <Label htmlFor={`note-${doc.id}`}>Note (optional)</Label>
              <Textarea id={`note-${doc.id}`} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Short message for investors" />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !invs.length} onClick={submit}>{busy ? "Sending…" : `Send to ${invs.length} investor(s)`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Renames the document label only. Versions, approvals and signed copies stay as they were. */
function RenameDocument({ documentId, title, onChanged }: { documentId: string; title: string; onChanged: () => void }) {
  const rename = useServerFn(renameSetupDocumentFn);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(title);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => { setValue(title); setOpen(true); }}>Rename</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Rename document</DialogTitle><DialogDescription>Changes the name shown to your team and investors. Files, versions, approvals and signed copies stay exactly as they are.</DialogDescription></DialogHeader>
          <Input aria-label="Document name" value={value} maxLength={200} autoFocus onChange={(e) => setValue(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={busy || !value.trim() || value.trim() === title} onClick={async () => {
              setBusy(true);
              try { await rename({ data: { documentId, title: value.trim(), expectedTitle: title } }); toast.success("Document renamed"); setOpen(false); onChanged(); }
              catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
            }}>{busy ? "Saving…" : "Save name"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
