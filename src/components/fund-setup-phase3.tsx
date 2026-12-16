import { invalidateFund } from "@/lib/fund-query-keys";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  attachWireDocumentFn,
  changeInvestmentClassFn,
  classAssignmentsFn,
  phase3OverviewFn,
  previewClassChangeFn,
  recordEinFn, uploadSignedW9Fn,
  reviewBankVersionFn,
  saveAdministrationFn,
  saveBankDetailsFn,
  saveSs4Fn,
  setBankingPathFn,
  setEinPathFn,
  setEinStatusFn,
  setHarmoniousBankStatusFn,
} from "@/lib/fund-setup-canonical.functions";
import {
  ADMIN_SERVICES,
  ADMIN_SERVICE_LABELS,
  BANK_VERSION_STATUS_LABELS,
  BANKING_PATH_LABELS,
  EIN_STATUSES,
  EIN_STATUS_LABELS,
  needsEinApplication,
  FILING_RESPONSIBILITY_LABELS,
  HARMONIOUS_BANK_STATUSES,
  HARMONIOUS_BANK_STATUS_LABELS,
  OWNER_LABELS,
  type AdminService,
  type BankingPath,
  type FilingResponsibility,
  type ServiceChoice,
} from "@/lib/fund-setup-phase3";
import { Search } from "lucide-react";
import { ClassSplitEditor } from "@/components/class-split-editor";
import { splitLabel } from "@/lib/class-split";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RegulatoryFilingsCard } from "@/components/fund-setup-extras";
import { OperationsBanking } from "@/components/operations-board";
import { RequiredHere } from "@/components/fund-setup-checklist";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BankInstructionRelease } from "@/components/bank-instruction-release";

type D = Awaited<ReturnType<typeof phase3OverviewFn>>;

async function uploadRestricted(offeringId: string, kind: string, file: File) {
  const path = `fund-setup-restricted/${offeringId}/${kind}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, "_")}`;
  const { error } = await supabase.storage.from("fund-formation").upload(path, file);
  if (error) throw new Error("The file couldn't be uploaded.");
  return path;
}

function useRun(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      onDone();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function OwnerTag({ owner }: { owner: "harmonious" | "client" | null }) {
  if (!owner) return null;
  return <Badge variant={owner === "client" ? "default" : "secondary"}>{OWNER_LABELS[owner]}</Badge>;
}

export function FundSetupPhase3({ offeringId, onChanged, hideBanking = false, showClasses = true }: { offeringId: string; onChanged?: () => void; hideBanking?: boolean; showClasses?: boolean }) {
  const qc = useQueryClient();
  const load = useServerFn(phase3OverviewFn);
  const q = useQuery({ queryKey: ["fund-setup-p3", offeringId], queryFn: () => load({ data: { offeringId } }) });
  const refresh = () => {
    void invalidateFund(qc, offeringId);
    onChanged?.();
  };
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (q.error || !q.data) return <p className="text-sm text-destructive">This part of Fund Setup couldn't be loaded.</p>;
  const d = q.data;
  return (
    <div className="space-y-6">
      <EntityEinCard d={d} offeringId={offeringId} onChanged={refresh} />
      {!hideBanking && <div className="rounded-md border p-4">
        <p className="text-sm font-medium">Bank details</p>
        <p className="text-sm text-muted-foreground">Bank details, verification and investor wire instructions are all handled in one place: this fund's Money → Accounts & wires.</p>
      </div>}
      <AdminCard d={d} offeringId={offeringId} onChanged={refresh} />
      {d.canEdit && showClasses && <ClassAssignmentCard offeringId={offeringId} />}
      <ReviewCard d={d} />
    </div>
  );
}

// ------------------------------------------------------------------ Banking

export function FundBankingReview({ offeringId }: { offeringId: string }) {
  const qc = useQueryClient();
  const load = useServerFn(phase3OverviewFn);
  const q = useQuery({ queryKey: ["fund-setup-p3", offeringId], queryFn: () => load({ data: { offeringId } }) });
  if (q.isPending) return <p className="text-sm text-muted-foreground">Loading bank review…</p>;
  if (q.isError) return <p role="alert" className="text-sm text-destructive">{q.error.message}</p>;
  return <BankingCard d={q.data} offeringId={offeringId} onChanged={() => { void invalidateFund(qc, offeringId); }} />;
}

function BankingCard({ d, offeringId, onChanged, reviewOnly = false }: { d: D; offeringId: string; onChanged: () => void; reviewOnly?: boolean }) {
  const setPath = useServerFn(setBankingPathFn);
  const setStatus = useServerFn(setHarmoniousBankStatusFn);
  const save = useServerFn(saveBankDetailsFn);
  const attach = useServerFn(attachWireDocumentFn);
  const review = useServerFn(reviewBankVersionFn);
  const { busy, run } = useRun(onChanged);
  const [reason, setReason] = useState("");
  const [intl, setIntl] = useState(false);
  const [f, setF] = useState({ bank_name: "", bank_address: "", beneficiary_address: "", account_name: "", account_number: "", routing_number: "", swift: "", memo: "" });
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  const b = d.banking;
  const current = b.versions[0];
  const field = (k: keyof typeof f, label: string, type = "text") => (
    <div className="space-y-1">
      <Label htmlFor={`bank-${k}`}>{label}</Label>
      <Input id={`bank-${k}`} type={type} autoComplete="off" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </div>
  );

  return (
    <Card id="setup-banking" className="scroll-mt-32">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{reviewOnly ? "Bank review & investor release" : "Banking"}</CardTitle>
          <OwnerTag owner={b.section.owner} />
        </div>
        {b.section.next && <p className="text-sm text-muted-foreground">Next: {b.section.next}</p>}
      </CardHeader>
      <CardContent className="space-y-4">
        {!reviewOnly && <RequiredHere section="setup-banking" />}
        {!reviewOnly && <div className="space-y-2">
          <p className="text-sm font-medium">How will this Fund's bank account be handled?</p>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(BANKING_PATH_LABELS) as BankingPath[]).map((p) => (
              <Button key={p} size="sm" variant={b.path === p ? "default" : "outline"} disabled={!d.canEditClient || busy || p === "not_required"} onClick={() => run(() => setPath({ data: { offeringId, path: p } }), "Saved")}>
                {BANKING_PATH_LABELS[p]}
              </Button>
            ))}
          </div>
          {d.canEdit && b.path !== "not_required" && (
            <div className="flex flex-wrap items-end gap-2">
              <Input className="max-w-sm" placeholder="Reason banking isn't needed" value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button size="sm" variant="ghost" disabled={busy || !reason.trim()} onClick={() => run(() => setPath({ data: { offeringId, path: "not_required", reason } }), "Marked not required")}>Mark banking not required</Button>
            </div>
          )}
        </div>}

        {!reviewOnly && b.path === "harmonious" && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Establish Bank Account</p>
            <div className="flex flex-wrap gap-1">
              {HARMONIOUS_BANK_STATUSES.map((s) => (
                <Button key={s} size="sm" variant={b.harmoniousStatus === s ? "secondary" : "ghost"} disabled={!d.canEdit || busy} onClick={() => run(() => setStatus({ data: { offeringId, status: s } }), "Status updated")}>
                  {HARMONIOUS_BANK_STATUS_LABELS[s]}
                </Button>
              ))}
            </div>
          </div>
        )}

        {(reviewOnly || current || b.path === "client" || b.path === "harmonious") && (
          <>
            <div className="space-y-1">
              <p className="text-sm font-medium">Wire instructions</p>
              <p className="text-xs text-muted-foreground">This is the one place for this fund's wire instructions. Investor onboarding and capital calls both use the version verified and released here.</p>
              {b.evidence?.mismatch && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">{b.evidence.mismatch}</p>}
              {b.usesMasterAccount && <p className="text-sm text-muted-foreground">This fund uses its master entity’s account. The recorded account holder is allowed; bank verification and investor release are still required.</p>}
              {b.evidence?.items?.length ? (
                <div className="rounded-md border p-2 text-sm">
                  <p className="text-xs font-medium text-muted-foreground">Bank evidence on file</p>
                  <ul className="mt-1 space-y-0.5">
                    {b.evidence.items.map((e, i) => <li key={i}>{e.source === "statement" ? "Bank statements" : "Bank letter"} · {e.label}</li>)}
                  </ul>
                </div>
              ) : null}
              {!current && <p className="text-sm text-muted-foreground">{b.evidence?.letters?.length ? "A bank letter is on file, but the instructions from it haven't been entered yet. Enter them below so they can be verified and released." : "No instructions entered yet."}</p>}
              {b.versions.map((v) => (
                <div key={v.version} className="rounded-md bg-muted/40 p-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Version {v.version} · {v.bankName ?? "Bank"} · {v.accountName ?? "-"} · account {v.accountMasked || "-"}
                      {v.routingMasked ? ` · routing ${v.routingMasked}` : ""}
                      {v.hasWireDocument ? " · document attached" : ""}
                    </span>
                    <Badge variant={v.status === "verified" ? "default" : "outline"}>{BANK_VERSION_STATUS_LABELS[v.status]}</Badge>
                  </div>
                  {v.ownershipReview === "review_required" && <p className="mt-1 text-xs text-destructive">Account ownership requires review: the account holder does not match the fund or its recorded master entity.</p>}
                  {v.ownershipReview === "review_required" && d.canEdit && current?.version === v.version && current.status === "pending_verification" && (
                    <div className="mt-2 rounded-md border bg-background p-2 text-xs text-muted-foreground">
                      <p className="font-medium text-foreground">How to clear this and verify</p>
                      <ol className="mt-1 list-decimal space-y-1 pl-4">
                        <li>Confirm why the account name is different, for example the series uses its master entity's account. If it is a mistake, use Needs correction instead.</li>
                        <li>In the Note box below, write the reason, for example "Series operates under AM SPV Fund Management LLC master account". Then click Accept account ownership.</li>
                        <li>Call the bank on a known number to confirm the details. In the How verified box, write how you checked, then click Verify and release to investors.</li>
                        <li>Verify and release to investors can be done by any authorized Harmonious person, including whoever entered the instructions.</li>
                      </ol>
                    </div>
                  )}
                  {v.ownershipReview === "accepted" && d.canEdit && v.ownershipExplanation && <p className="mt-1 text-xs text-muted-foreground">Ownership accepted: {v.ownershipExplanation}</p>}
                  {v.status === "verified" && <p className="mt-1 text-xs text-muted-foreground">Verified {v.verifiedAt ? new Date(v.verifiedAt).toLocaleDateString() : ""} · {v.verificationMethod}</p>}
                  {v.status === "rejected" && d.canEdit && v.rejectionReason && <p className="mt-1 text-xs text-muted-foreground">Returned: {v.rejectionReason}</p>}
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                {b.releasable ? "Current instructions verified. They are shown to investors." : "Investors don't receive funding instructions until the current version is verified."}
              </p>
            </div>

            {d.canEdit && current && current.status === "pending_verification" && (
              <div className="space-y-2 rounded-md border p-3">
                <p className="text-sm font-medium">Review version {current.version}</p>
                <Label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm">
                  Upload Wire Instructions
                  <input type="file" accept="application/pdf,image/*" className="sr-only" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) run(async () => attach({ data: { offeringId, version: current.version, filePath: await uploadRestricted(offeringId, "wire", file) } }), "Document attached"); }} />
                </Label>
                <Input placeholder="Note (ownership explanation or correction needed)" value={note} onChange={(e) => setNote(e.target.value)} />
                {current.ownershipReview === "review_required" && (
                  <div className="space-y-1">
                    <Button size="sm" variant="outline" disabled={busy || !note.trim()} onClick={() => run(() => review({ data: { offeringId, version: current.version, decision: "accept_ownership", note } }), "Ownership accepted")}>Accept account ownership</Button>
                    {!note.trim() && <p className="text-xs text-muted-foreground">Type the reason in the Note box to turn this on.</p>}
                  </div>
                )}
                <Input placeholder="How verified, e.g. call-back to bank on known number" value={method} onChange={(e) => setMethod(e.target.value)} />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy || !method.trim() || current.ownershipReview === "review_required"} onClick={() => { if (!window.confirm("These bank details are correct and will be shown to investors on capital calls and funding steps. This does not move money.")) return; run(() => review({ data: { offeringId, version: current.version, decision: "verify", method } }), "Verified and released to investors"); }}>Verify and release to investors</Button>
                  <Button size="sm" variant="ghost" disabled={busy || !note.trim()} onClick={() => run(() => review({ data: { offeringId, version: current.version, decision: "reject", note } }), "Returned for correction")}>Needs correction</Button>
                </div>
                {current.ownershipReview === "review_required"
                  ? <p className="text-xs text-muted-foreground">Verify and release turns on after account ownership is accepted.</p>
                  : !method.trim() && <p className="text-xs text-muted-foreground">Type how you verified to turn on Verify and release.</p>}
                <p className="text-xs text-muted-foreground">Verifying these details marks the fund's bank account active and shows them to investors in one step. Changed details stay hidden until verified again.</p>
              </div>
            )}

            {d.canEdit && (!reviewOnly || !current) && (
              <div className="space-y-2 rounded-md border p-3">
                <p className="text-sm font-medium">{current ? "Enter new instructions (creates a new version)" : "Enter bank details"}</p>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={intl} onChange={(e) => setIntl(e.target.checked)} /> International account</label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {field("bank_name", "Bank Name")}
                  {field("account_name", "Account Name")}
                  {!intl && field("routing_number", "Routing Number")}
                  {field("account_number", "Account Number")}
                  {intl && field("swift", "SWIFT/BIC")}
                  {field("bank_address", "Bank Address")}
                  {field("beneficiary_address", "Beneficiary Address")}
                  {field("memo", "For Further Credit")}
                </div>
                <Button size="sm" disabled={busy || !f.account_number || !f.bank_name} onClick={() => run(() => save({ data: { offeringId, details: f } }).then(() => setF({ bank_name: "", bank_address: "", beneficiary_address: "", account_name: "", account_number: "", routing_number: "", swift: "", memo: "" })), "Saved: pending verification")}>Save instructions</Button>
              </div>
            )}
          </>
        )}

        {!d.canEdit && <p className="text-sm text-muted-foreground">A Harmonious banking reviewer must verify and release these instructions.</p>}
        {d.canEdit && <BankInstructionRelease offeringId={offeringId} verified={b.releasable} available={b.release?.available === true} onChanged={onChanged} />}
        {d.canEdit && !reviewOnly && (
          <div className="space-y-2 border-t pt-4">
            <p className="text-sm font-medium">Bank account review</p>
            <p className="text-xs text-muted-foreground">Bank change requests for this Fund waiting on Harmonious review.</p>
            <OperationsBanking fundId={offeringId} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------ EIN

const SS4_QUESTIONS: { key: string; label: string; when?: (a: any) => boolean }[] = [
  { key: "responsible_party_name", label: "Responsible party (name)" },
  { key: "mailing_street", label: "Mailing address, if different" },
  { key: "mailing_city_state_zip", label: "Mailing city, state, ZIP" },
  { key: "reason", label: "Reason for applying (e.g. started new business, banking purpose)" },
  { key: "llc_members", label: "Number of LLC members", when: (a) => !!a.is_llc },
  { key: "employees_other", label: "Expected employees in next 12 months (0 if none)" },
  { key: "first_wages_date", label: "First date wages paid", when: (a) => Number(a.employees_other ?? 0) > 0 },
  { key: "principal_activity", label: "Principal activity (e.g. finance, other)" },
  { key: "principal_activity_other", label: "Describe the activity", when: (a) => a.principal_activity === "other" },
  { key: "principal_line", label: "Principal product or service" },
  { key: "previous_ein", label: "Prior EIN", when: (a) => !!a.previous_ein_applied },
  { key: "designee_name", label: "Third-party designee name (optional)" },
  { key: "designee_phone", label: "Designee phone", when: (a) => !!String(a.designee_name ?? "").trim() },
];

function EntityEinCard({ d, offeringId, onChanged }: { d: D; offeringId: string; onChanged: () => void }) {
  const setPath = useServerFn(setEinPathFn);
  const record = useServerFn(recordEinFn);
  const uploadW9 = useServerFn(uploadSignedW9Fn);
  const saveSs4 = useServerFn(saveSs4Fn);
  const setStatus = useServerFn(setEinStatusFn);
  const { busy, run } = useRun(onChanged);
  const e = d.ein;
  const [ein, setEin] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [answers, setAnswers] = useState<any>(e.ss4Answers);
  const [tin, setTin] = useState("");
  const submitEin = (received: boolean) =>
    run(async () => {
      await record({ data: { offeringId, ein, letterPath: file ? await uploadRestricted(offeringId, "ein-letter", file) : null, received } });
      if (!file) toast.info("No EIN letter, a task was created to load a signed W-9.");
      setEin("");
      setFile(null);
    }, received ? "EIN received and recorded" : "EIN recorded");

  return (
    <Card id="setup-entity" className="scroll-mt-32">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Entity & EIN</CardTitle>
          <OwnerTag owner={e.section.owner} />
        </div>
        <p className="text-sm text-muted-foreground">
          {e.hasEin ? `EIN on record: ${e.einMasked}` : "No EIN on record yet."}
          {e.section.next ? ` Next: ${e.section.next}` : ""}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <RequiredHere section="setup-entity" />
        <div className="space-y-2">
          <p className="text-sm font-medium">How will the EIN be handled?</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={e.path === "existing" ? "default" : "outline"} disabled={!d.canEditClient || busy} onClick={() => run(() => setPath({ data: { offeringId, path: "existing" } }), "Saved")}>I already have an EIN</Button>
            {!e.hasEin && <Button size="sm" variant={e.path === "harmonious" ? "default" : "outline"} disabled={!d.canEditClient || busy} onClick={() => run(() => setPath({ data: { offeringId, path: "harmonious" } }), "Saved")}>Have Harmonious obtain the EIN</Button>}
          </div>
        </div>

        {e.letters.length > 0 && (
          <p className="text-xs text-muted-foreground">
            IRS EIN letter: {e.letters.map((l) => `v${l.version}${l.current ? " (current)" : " (superseded)"}`).join(", ")} · Harmonious only, never shown to investors.
          </p>
        )}

        {e.hasEin && !e.letters.some((l) => l.current) && (
          e.w9OnFile
            ? <p className="text-sm"><Badge variant="outline">W-9 on file</Badge> <span className="text-xs text-muted-foreground">Signed W-9 stands in for the IRS letter · Harmonious only.</span></p>
            : <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-3">
                <p className="text-sm">No IRS EIN letter on file. Upload the fund's signed W-9.</p>
                {d.canEdit && <Label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm">
                  {busy ? "Uploading…" : "Upload signed W-9"}
                  <input type="file" accept="application/pdf,image/*" className="sr-only" disabled={busy} onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ""; if (f) run(async () => { await uploadW9({ data: { offeringId, path: await uploadRestricted(offeringId, "signed-w9", f) } }); }, "W-9 on file: task closed"); }} />
                </Label>}
              </div>
        )}

        {((d.canEditClient && e.path === "existing") || (d.canEdit && e.path === "harmonious" && e.status === "submitted")) && (
          <div className="flex flex-wrap items-end gap-2 rounded-md border p-3">
            <div className="space-y-1">
              <Label htmlFor="ein-number">EIN Number</Label>
              <Input id="ein-number" autoComplete="off" placeholder="12-3456789" value={ein} onChange={(x) => setEin(x.target.value)} />
            </div>
            <Label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-2 text-sm">
              {file ? file.name : "Upload EIN Letter"}
              <input type="file" accept="application/pdf,image/*" className="sr-only" onChange={(x) => setFile(x.target.files?.[0] ?? null)} />
            </Label>
            <Button size="sm" disabled={busy || !ein} onClick={() => submitEin(e.path === "harmonious")}>{e.path === "harmonious" ? "Record EIN received" : "Save EIN"}</Button>
            {!file && <p className="w-full text-xs text-muted-foreground">No letter? You can still save the EIN — a task will be created to load and sign a W-9.</p>}
          </div>
        )}

        {e.path === "harmonious" && needsEinApplication(e.hasEin) && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">Obtain EIN:</span>
              <Badge variant="outline">{EIN_STATUS_LABELS[e.status ?? "information_needed"]}</Badge>
            </div>
            {e.ss4Prefilled.length > 0 && <p className="text-xs text-muted-foreground">Filled from Fund Setup (not asked again): {e.ss4Prefilled.join(", ").replaceAll("_", " ")}.</p>}
            {e.ss4Missing.length > 0 && <p className="text-xs text-muted-foreground">Still needed: {e.ss4Missing.join(", ").replaceAll("_", " ")}.</p>}
            {d.canEdit && (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  {SS4_QUESTIONS.filter((x) => !x.when || x.when(answers)).map((x) => (
                    <div key={x.key} className="space-y-1">
                      <Label htmlFor={`ss4-${x.key}`} className="text-xs">{x.label}</Label>
                      <Input id={`ss4-${x.key}`} value={String(answers[x.key] ?? "")} onChange={(v) => setAnswers({ ...answers, [x.key]: v.target.value })} />
                    </div>
                  ))}
                  <div className="space-y-1">
                    <Label htmlFor="ss4-tin" className="text-xs">Responsible party SSN / ITIN {e.hasResponsiblePartyTin ? "(on file - enter only to replace)" : ""}</Label>
                    <Input id="ss4-tin" type="password" autoComplete="off" value={tin} onChange={(v) => setTin(v.target.value)} />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!answers.previous_ein_applied} onChange={(v) => setAnswers({ ...answers, previous_ein_applied: v.target.checked })} /> Applied for an EIN before</label>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => saveSs4({ data: { offeringId, answers, responsiblePartyTin: tin || null } }).then(() => setTin("")), "SS-4 draft saved")}>Save SS-4 draft</Button>
                <div className="flex flex-wrap gap-1">
                  {EIN_STATUSES.filter((s) => s !== "ein_received").map((s) => (
                    <Button key={s} size="sm" variant={e.status === s ? "secondary" : "ghost"} disabled={busy} onClick={() => run(() => setStatus({ data: { offeringId, status: s } }), "Status updated")}>{EIN_STATUS_LABELS[s]}</Button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">Generating or signing the SS-4 doesn't submit it, and submitting doesn't issue an EIN. The EIN is recorded only from the IRS letter. Use the existing EIN card to generate the official SS-4 PDF.</p>
              </>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------ Administration

function AdminCard({ d, offeringId, onChanged }: { d: D; offeringId: string; onChanged: () => void }) {
  const save = useServerFn(saveAdministrationFn);
  const { busy, run } = useRun(onChanged);
  const [services, setServices] = useState<Partial<Record<AdminService, ServiceChoice>>>(d.admin.services);
  const [formD, setFormD] = useState<FilingResponsibility | null>(d.admin.formD);
  const [blueSky, setBlueSky] = useState<FilingResponsibility | null>(d.admin.blueSky);
  const pick = (label: string, value: FilingResponsibility | null, set: (v: FilingResponsibility) => void) => (
    <div className="space-y-1">
      <p className="text-xs font-medium">{label}</p>
      <div className="flex flex-wrap gap-1">
        {(Object.keys(FILING_RESPONSIBILITY_LABELS) as FilingResponsibility[]).map((r) => (
          <Button key={r} size="sm" variant={value === r ? "secondary" : "ghost"} disabled={!d.canEdit} onClick={() => set(r)}>{FILING_RESPONSIBILITY_LABELS[r]}</Button>
        ))}
      </div>
    </div>
  );
  return (
    <Card id="setup-admin" className="scroll-mt-32">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Administration & Regulatory</CardTitle>
          <OwnerTag owner={d.admin.section.owner} />
        </div>
        <p className="text-sm text-muted-foreground">
          Offering exemption: {d.admin.regType ?? "not chosen yet (set in Offering)"}. Services are only included when confirmed here, nothing is assumed purchased.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <RequiredHere section="setup-admin" />
        {ADMIN_SERVICES.map((s) => (
          <div key={s} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm">
            <span>{ADMIN_SERVICE_LABELS[s]}</span>
            <div className="flex gap-1">
              {(["included", "not_included"] as ServiceChoice[]).map((c) => (
                <Button key={c} size="sm" variant={services[s] === c ? "secondary" : "ghost"} disabled={!d.canEdit} onClick={() => setServices({ ...services, [s]: c })}>{c === "included" ? "Included" : "Not included"}</Button>
              ))}
            </div>
          </div>
        ))}
        {d.canEdit && <Button size="sm" disabled={busy} onClick={() => run(() => save({ data: { offeringId, services, formD, blueSky } }), "Saved")}>Save services</Button>}
        <RegulatoryFilingsCard offeringId={offeringId}>
          {pick("Who files Form D", formD, setFormD)}
          {pick("Who files Blue Sky", blueSky, setBlueSky)}
          {d.canEdit && <div className="sm:col-span-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => save({ data: { offeringId, services, formD, blueSky } }), "Saved")}>Save filing responsibility</Button></div>}
        </RegulatoryFilingsCard>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------ Class assignment

const money = (c: number | null | undefined) => (c == null ? null : `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`);
const pct = (v: number | null | undefined, fallback: string) => (v == null ? fallback : `${v}%`);

export function ClassAssignmentCard({ offeringId, onboardingId }: { offeringId: string; onboardingId?: string }) {
  const qc = useQueryClient();
  const load = useServerFn(classAssignmentsFn);
  const preview = useServerFn(previewClassChangeFn);
  const change = useServerFn(changeInvestmentClassFn);
  const q = useQuery({ queryKey: ["class-assign", offeringId], queryFn: () => load({ data: { offeringId } }) });
  const [pending, setPending] = useState<{ id: string; key: string | null; warnings: string[]; blocked: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [splitting, setSplitting] = useState<string | null>(null);
  if (q.isError) return <p role="alert" className="text-sm text-destructive">Investor classes couldn’t be loaded.</p>;
  if (!q.data || q.data.classes.length === 0) return null;
  const d = q.data;
  const canAssign = d.status === "approved";
  const nameOf = (k: string | null) => d.classes.find((c) => c.key === k)?.name ?? "Fund default terms";
  const refresh = () => { void invalidateFund(qc, offeringId); void qc.invalidateQueries({ queryKey: ["class-assign", offeringId] }); };
  const start = async (id: string, key: string | null, quiet = false) => {
    try {
      const r = await preview({ data: { onboardingId: id } });
      if (r.warnings.length || r.blocked) { if (!quiet) setPending({ id, key, warnings: r.warnings, blocked: r.blocked }); return false; }
      await change({ data: { onboardingId: id, classKey: key, acknowledged: false } });
      if (!quiet) { toast.success("Class assigned"); refresh(); }
      return true;
    } catch (e: any) {
      if (!quiet) toast.error(e.message);
      return false;
    }
  };
  const rows = d.investments.filter((i) => !onboardingId || i.id === onboardingId);
  const visibleRows = rows.filter((i) => i.investor.toLowerCase().includes(search.toLowerCase()));
  const suggestable = rows.filter((i) => !i.classKey && !i.split && i.suggestion.status === "assigned");
  const applyAll = async () => {
    setBusy(true);
    let ok = 0;
    for (const i of suggestable) if (i.suggestion.status === "assigned" && (await start(i.id, i.suggestion.key, true))) ok++;
    setBusy(false);
    toast.success(`${ok} of ${suggestable.length} assigned${ok < suggestable.length ? ". Open the rest one by one to review." : ""}`);
    refresh();
  };
  return (
    <section className="min-w-0 space-y-4" aria-label="Investor class assignments">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Investor assignments</h3>
        <Badge variant={canAssign ? "default" : "secondary"}>{canAssign ? "Approved terms" : "Assignments locked until approval"}</Badge>
      </div>
      <div className="grid grid-cols-2 gap-4 border-y py-3 text-sm sm:grid-cols-3">
        <div><p className="text-muted-foreground">Investors</p><p className="text-lg font-semibold">{rows.length}</p></div>
        <div><p className="text-muted-foreground">Assigned to a class</p><p className="text-lg font-semibold">{rows.filter((i) => i.classKey || i.split).length}</p></div>
        <div><p className="text-muted-foreground">Overlapping ranges</p><p className="text-lg font-semibold">{rows.filter((i) => !i.classKey && !i.split && i.suggestion.status === "choose").length}</p></div>
      </div>
      {!onboardingId && <div className="relative max-w-sm"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Search investors" placeholder="Search investors" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} /></div>}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">{onboardingId ? "This investor" : `Investors (${rows.length})`}</p>
            {canAssign && !onboardingId && suggestable.length > 0 && (
              <Button size="sm" variant="outline" disabled={busy} onClick={applyAll}>Apply suggested class to {suggestable.length}</Button>
            )}
          </div>
          {visibleRows.map((i) => {
            const s = i.suggestion;
            const hint = s.status === "assigned" ? `Suggested: ${nameOf(s.key)}`
              : s.status === "choose" ? `Fits ${s.keys.map(nameOf).join(" or ")}, please choose`
              : s.status === "below_minimum" ? `Below the ${money(s.minimumCents)} minimum`
              : s.status === "no_amount" ? "No amount yet" : null;
            const mismatch = !i.split && i.classKey && s.status === "assigned" && s.key !== i.classKey;
            if (splitting === i.id) {
              return <div key={i.id} className="border-b py-4"><ClassSplitEditor onboardingId={i.id} investor={i.investor} classes={d.classes} wholeCents={i.wholeCents} current={i.split} onCancel={() => setSplitting(null)} onDone={() => { setSplitting(null); refresh(); }} /></div>;
            }
            if (i.split) {
              return (
                <div key={i.id} className="flex flex-col gap-3 border-b py-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{i.investor}</p>
                    <p className="text-xs text-muted-foreground">{money(i.wholeCents) ?? "No amount"} · In {i.split.length} classes: {splitLabel(i.split, nameOf)}</p>
                    {!i.splitInSync && <p className="text-xs text-destructive">The class amounts no longer add up to the investment amount. Update them.</p>}
                  </div>
                  <Button size="sm" variant="outline" disabled={!canAssign || busy} onClick={() => setSplitting(i.id)}>Change class amounts</Button>
                </div>
              );
            }
            return (
              <div key={i.id} className="flex flex-col gap-3 border-b py-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-medium break-words">{i.investor}</p>
                  <p className="text-xs text-muted-foreground">{money(i.amountCents) ?? "No amount"}{hint ? ` · ${hint}` : ""}</p>
                  {mismatch && <p className="text-xs text-destructive">The assigned class doesn't match the amount.</p>}
                  {canAssign && <Button size="sm" variant="link" className="h-auto p-0 text-xs" disabled={busy} onClick={() => setSplitting(i.id)}>Divide between two classes</Button>}
                </div>
                <div className="w-full sm:w-56 sm:shrink-0">
                  <Select value={i.classKey ?? "fund-default"} disabled={!canAssign || busy} onValueChange={(value) => { void start(i.id, value === "fund-default" ? null : value); }}>
                    <SelectTrigger aria-label={`Class for ${i.investor}`}><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="fund-default">Fund default terms</SelectItem>{d.classes.map((c) => <SelectItem key={c.key} value={c.key}>{c.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
            );
          })}
          {visibleRows.length === 0 && <p className="py-4 text-sm text-muted-foreground">No investors found.</p>}
        </div>
        {pending && (
          <div className="rounded-md border border-destructive/40 p-3 text-sm">
            <ul className="list-disc pl-5 text-muted-foreground">{pending.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            {pending.blocked ? (
              <p className="mt-2">This change would rewrite signed or funded history, so it needs Harmonious review instead.</p>
            ) : (
              <Button size="sm" className="mt-2" onClick={async () => { try { await change({ data: { onboardingId: pending.id, classKey: pending.key, acknowledged: true } }); toast.success("Class assigned"); setPending(null); refresh(); } catch (e: any) { toast.error(e.message); } }}>Change class anyway</Button>
            )}
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setPending(null)}>Cancel</Button>
          </div>
        )}
    </section>
  );
}

// ------------------------------------------------------------------ Review

function ReviewCard({ d }: { d: D }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Review</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-3">
          {d.ready.map((r) => (
            <div key={r.key} className="rounded-md border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{r.label}</span>
                <Badge variant={r.ready ? "default" : "outline"}>{r.ready ? "Ready" : "Not yet"}</Badge>
              </div>
              {!r.ready && r.missing.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Needs: {r.missing.join(", ")}</p>}
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">Each is checked on its own; unfinished sections don't block unrelated work. An unsigned Harmonious agreement never blocks setup, onboarding or funding.</p>
        {d.canEdit && d.activity.length > 0 && (
          <div>
            <p className="text-sm font-medium">Setup Activity</p>
            <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
              {d.activity.map((a, i) => <li key={i}>{new Date(a.at).toLocaleString()} - {a.summary}</li>)}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
