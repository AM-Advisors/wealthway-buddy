import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EntityDecisionPanel } from "@/components/entity-decision-panel";
import { attachCompanyCheckFn, companyCheckCardFn, runCompanyCheckFn, runCompanyLookupFn, sendFullCompanyCheckFn, syncCompanyCheckFn } from "@/lib/entity-check.functions";
import { CHECKLIST_STATE_LABEL, type CheckSummary } from "@/lib/entity-check-model";

const words = (s: string | null | undefined) => (s ?? "not started").replace(/_/g, " ");
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const tone = (s: string) => (s === "approved" ? "default" : s === "declined" ? "destructive" : s === "review" ? "secondary" : "outline");

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return <div><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-base font-medium break-words">{value || "Not provided"}</dd></div>;
}

function ResultDetail({ summary, compare }: { summary: CheckSummary; compare: { label: string; told: string | null; registry: string | null; differs: boolean; compared: boolean }[] }) {
  const r = summary.registry;
  return (
    <div className="space-y-5">
      {r ? (
        <section aria-label="Registry record" className="space-y-3">
          <h4 className="text-base font-semibold">Registry record</h4>
          {!r.resolved ? <p className="text-sm text-muted-foreground">The registry is still answering. Press Refresh in a few minutes.</p> : null}
          <dl className="grid gap-3 sm:grid-cols-2">
            <Field label="Legal name" value={r.legalName} /><Field label="Registration number" value={r.registrationNumber} />
            <Field label="Company type" value={r.companyType} /><Field label="Registry status" value={r.registryStatus} />
            <Field label="Date formed" value={r.formed} /><Field label="Registered in" value={[r.region, r.country].filter(Boolean).join(", ")} />
            <Field label="Registered address" value={r.registeredAddress} /><Field label="Tax number" value={r.taxLast4 ? `Ends in ${r.taxLast4}` : null} />
            {r.otherNames ? <Field label="Other names" value={r.otherNames} /> : null}
          </dl>
          {!r.fromRegistry ? <p className="text-sm text-muted-foreground">These details were typed in by the company and were not confirmed by a registry.</p> : null}
          {r.ownershipNote ? <p className="text-sm text-muted-foreground">{r.ownershipNote}</p> : null}
        </section>
      ) : null}
      {compare.length ? (
        <section aria-label="What we were told beside the registry" className="space-y-2">
          <h4 className="text-base font-semibold">What we were told beside the registry</h4>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[30rem] text-sm">
              <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-3 font-normal">Detail</th><th className="py-1 pr-3 font-normal">Investor told us</th><th className="py-1 pr-3 font-normal">Registry says</th><th className="py-1 font-normal">Match</th></tr></thead>
              <tbody className="divide-y">{compare.map((c) => (
                <tr key={c.label} className={c.differs ? "bg-destructive/5" : undefined}>
                  <td className="py-2 pr-3">{c.label}</td><td className="py-2 pr-3">{c.told ?? "Not provided"}</td><td className="py-2 pr-3">{c.registry ?? "Not provided"}</td>
                  <td className="py-2">{c.differs ? <Badge variant="destructive">Different</Badge> : !c.compared ? <span className="text-muted-foreground">Compare by eye</span> : c.told && c.registry ? <Badge variant="outline">OK</Badge> : <span className="text-muted-foreground">Nothing to compare</span>}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </section>
      ) : null}
      {summary.people.length ? (
        <section aria-label="Officers and owners in this check" className="space-y-2">
          <h4 className="text-base font-semibold">Officers and owners in this check</h4>
          <ul className="divide-y rounded-md border">{summary.people.map((p, i) => (
            <li key={`${p.name}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3 text-sm">
              <div className="min-w-0"><p className="font-medium break-words">{p.name}</p><p className="text-muted-foreground">{[p.role, p.ownershipPercent !== null ? `${p.ownershipPercent}% owner` : null, p.source === "registry" ? "From the registry" : "Listed by the company", p.active === false ? "No longer active" : null].filter(Boolean).join(" · ")}</p></div>
              <Badge variant="outline">{p.identity ? `Identity: ${p.identity}` : "No identity check here"}</Badge>
            </li>))}</ul>
        </section>
      ) : null}
      {summary.documents.length ? (
        <section aria-label="Documents received" className="space-y-2">
          <h4 className="text-base font-semibold">Documents received</h4>
          <ul className="divide-y rounded-md border">{summary.documents.map((doc, i) => (
            <li key={`${doc.type}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3 text-sm">
              <div className="min-w-0"><p className="font-medium">{doc.type}</p>{doc.fileName ? <p className="truncate text-muted-foreground">{doc.fileName}</p> : null}</div>
              <div className="flex flex-wrap justify-end gap-1"><Badge variant="outline">{doc.status ?? "Received"}</Badge>{doc.matchedRegistry === null ? null : <Badge variant={doc.matchedRegistry ? "outline" : "destructive"}>{doc.matchedRegistry ? "People match" : "People differ"}</Badge>}</div>
            </li>))}</ul>
          <p className="text-sm text-muted-foreground">Document images are not shown here.</p>
        </section>
      ) : null}
      {summary.screening ? (
        <section aria-label="Screening" className="space-y-2">
          <h4 className="text-base font-semibold">Screening</h4>
          <p className="text-sm">Result: <span className="font-medium">{summary.screening.status ?? "Not available"}</span> · {summary.screening.totalMatches === 0 ? "No possible matches" : `${summary.screening.totalMatches} possible ${summary.screening.totalMatches === 1 ? "match" : "matches"}`}</p>
          {summary.screening.matches.length ? <ul className="divide-y rounded-md border">{summary.screening.matches.map((m, i) => (
            <li key={`${m.name}-${i}`} className="p-3 text-sm"><p className="font-medium">{m.name ?? "Unnamed match"}</p><p className="text-muted-foreground">{[m.reason, m.score !== null ? `Match strength ${Math.round(m.score)}` : null, m.lists.length ? m.lists.join(", ").replace(/_/g, " ") : null].filter(Boolean).join(" · ")}</p></li>))}</ul> : null}
        </section>
      ) : null}
      {summary.questionnaire.length ? (
        <section aria-label="Questionnaire answers" className="space-y-2">
          <h4 className="text-base font-semibold">Questionnaire answers</h4>
          <dl className="grid gap-3 sm:grid-cols-2">{summary.questionnaire.map((q, i) => <Field key={`${q.question}-${i}`} label={q.question} value={q.answer} />)}</dl>
          <p className="text-sm text-muted-foreground">Tax and bank numbers are left out.</p>
        </section>
      ) : null}
      {summary.warnings.length ? (
        <section aria-label="Warnings" className="space-y-2">
          <h4 className="text-base font-semibold">Warnings to review</h4>
          <ul className="space-y-2">{summary.warnings.map((w, i) => <li key={`${w.title}-${i}`} className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"><p className="font-medium">{w.area ? `${w.area}: ` : ""}{w.title}</p>{w.detail ? <p className="text-muted-foreground">{w.detail}</p> : null}</li>)}</ul>
        </section>
      ) : null}
    </div>
  );
}

/** Full company check for investors that are companies, funds or trusts. Harmonious and that fund's managers only. */
export function EntityCheckCard({ onboardingId, onChanged, showInternalChecks = false, trust = false }: { onboardingId: string; onChanged?: () => void; showInternalChecks?: boolean; trust?: boolean }) {
  const qc = useQueryClient();
  const key = ["company-check", onboardingId, { showInternalChecks }];
  const load = useServerFn(companyCheckCardFn);
  const lookupFn = useServerFn(runCompanyLookupFn);
  const sendFn = useServerFn(sendFullCompanyCheckFn);
  const syncFn = useServerFn(syncCompanyCheckFn);
  const attachFn = useServerFn(attachCompanyCheckFn);
  const runFn = useServerFn(runCompanyCheckFn);
  const q = useQuery({ queryKey: key, queryFn: () => load({ data: { onboardingId, includeUnattached: showInternalChecks } }), retry: false });
  const [openId, setOpenId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [email, setEmail] = useState("");
  const [confirmAttach, setConfirmAttach] = useState<string | null>(null);
  const done = () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ["investor-missing-info", onboardingId] }); onChanged?.(); };
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : "Something went wrong. Please try again.");

  const lookup = useMutation({
    mutationFn: (pick?: { resultId: string; candidateId: string }) => lookupFn({ data: { onboardingId, ...(pick ?? {}) } }),
    onSuccess: (r) => { if (r.autoApproved) toast.success("Registry record found. The company check is approved."); else if (r.status === "resolved") toast.success("Registry record found."); else if (r.status === "candidates") toast.message("More than one company fits. Pick the right one below."); else if (r.status === "no_match") toast.warning("No registry record was found. You can send the full company check instead."); else toast.message(r.statusLabel); done(); },
    onError: fail,
  });
  const run = useMutation({
    mutationFn: () => runFn({ data: { onboardingId } }),
    onSuccess: (r) => {
      if (r.alreadyApproved) toast.success("This company check is already approved.");
      else if (r.approved) toast.success("Company check approved. The investor's open item is cleared.");
      else toast.message(r.waitingOn[0] ?? "The check ran. It is waiting for a person to decide.");
      void qc.invalidateQueries(); onChanged?.();
    },
    onError: fail,
  });
  const send = useMutation({
    mutationFn: (to: string) => sendFn({ data: { onboardingId, email: to } }),
    onSuccess: (r) => { toast.success(r.outcome === "created" ? "The link was created, but the email did not go out. Press Send again." : `Sent to ${r.sentTo}.`); setSending(false); done(); },
    onError: fail,
  });
  const sync = useMutation({ mutationFn: (resultId: string) => syncFn({ data: { onboardingId, resultId } }), onSuccess: (r) => { toast.success(`Refreshed: ${r.statusLabel}.`); done(); }, onError: fail });
  const attach = useMutation({
    mutationFn: (sessionId: string) => attachFn({ data: { onboardingId, sessionId } }),
    onSuccess: (r) => { toast.success(r.hasResult ? "Attached. The details are shown below." : "Attached. That check holds no detail."); setConfirmAttach(null); done(); },
    onError: fail,
  });

  // A trust is never presented as a company: the card names it by what it actually is.
  const isTrust = q.data?.isTrust ?? trust;
  const noun = isTrust ? "trust" : "company";
  const kind = isTrust ? "Trust check" : "Company check";
  if (q.isLoading) return <Card><CardHeader><CardTitle className="text-base">{kind}</CardTitle></CardHeader><CardContent><p className="text-sm text-muted-foreground">Loading the {noun} check…</p></CardContent></Card>;
  if (q.isError) return <Card><CardHeader><CardTitle className="text-base">{kind}</CardTitle></CardHeader><CardContent><p className="text-sm text-destructive">{(q.error as Error).message}</p></CardContent></Card>;
  const d = q.data;
  if (!d || !d.isCompany) return null;
  if (d.notNeeded) return (
    <Card><CardHeader><CardTitle className="text-lg break-words">{kind}: {d.companyName}</CardTitle></CardHeader><CardContent className="space-y-2">
      <p className="text-base">{d.notNeededReason ?? "No company check is needed for this investor."}</p>
      {d.trustPath ? <p className="text-sm text-muted-foreground">How this trust is set up: {d.trustPath}</p> : null}
      <p className="text-sm text-muted-foreground">Its trustees and signers are checked as people in the section below.</p>
    </CardContent></Card>
  );

  const latest = d.results.find((r) => r.id === d.latestId) ?? null;
  const shown = d.results.find((r) => r.id === openId) ?? latest ?? d.results.find((r) => r.summary) ?? null;
  const picking = d.results.find((r) => r.status === "candidates") ?? null;
  const hasLookup = d.results.some((r) => r.method === "lookup" && ["resolved", "pending", "candidates", "queued"].includes(r.status));
  const firstContact = d.contacts[0]?.email ?? "";

  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="min-w-0 text-lg break-words">{kind}: {d.companyName}</CardTitle>
          <div className="flex shrink-0 flex-wrap gap-1 sm:justify-end"><Badge variant={tone(d.businessStatus) as any}>Business: {words(d.businessStatus)}</Badge><Badge variant={tone(d.screeningStatus) as any}>Screening: {words(d.screeningStatus)}</Badge></div>
        </div>
        <p className="text-sm text-muted-foreground">Everything on file about this {noun}. The check approves by itself once its document, its tax number and a clean screening are on file. Anything unusual waits for a person here.</p>
      </CardHeader>
      <CardContent className="space-y-6">
        {d.checklist?.length ? (
          <section aria-label="Company check checklist" className="space-y-2">
            <h4 className="text-base font-semibold">What this {noun} check needs</h4>
            <ul className="divide-y rounded-md border">{d.checklist.map((l) => (
              <li key={l.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 p-3">
                <div className="min-w-0"><p className="text-base font-medium">{l.label}</p>{l.next ? <p className="text-sm text-muted-foreground break-words">{l.next}</p> : null}</div>
                <Badge variant={l.state === "done" ? "default" : l.state === "reviewer" ? "secondary" : "outline"}>{CHECKLIST_STATE_LABEL[l.state]}</Badge>
              </li>))}</ul>
          </section>
        ) : null}
        {d.flags?.length ? (
          <section aria-label="Points to confirm on the registry record" className="space-y-2">
            <h4 className="text-base font-semibold">Points to confirm on the registry record</h4>
            <ul className="space-y-2">{d.flags.map((f) => <li key={f.key} className={f.needsReviewer ? "rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm" : "rounded-md border p-3 text-sm"}>{f.label}</li>)}</ul>
          </section>
        ) : null}
        {d.trustPath ? <p className="text-sm text-muted-foreground">How this trust is set up: {d.trustPath}</p> : null}
        <section aria-label="Approval" className="space-y-3 rounded-md border p-4">
          <h4 className="text-base font-semibold">Approval</h4>
          {d.businessStatus === "approved" ? (
            <p className="text-base">{d.approvedAutomatically ? "Approved automatically: the company's document and tax number are on file and the screening is clean." : "Approved."}</p>
          ) : (
            <>
              {d.waitingOn.length ? (
                <div className="space-y-1"><p className="text-base">Not approved yet. Still needed:</p><ul className="list-disc space-y-1 pl-5 text-base">{d.waitingOn.map((w) => <li key={w}>{w}</li>)}</ul></div>
              ) : <p className="text-base">Everything needed is on file. Press Run {noun} check to approve it.</p>}
              <div className="flex flex-wrap gap-2"><Button disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? "Checking…" : `Run ${noun} check`}</Button></div>
              <p className="text-sm text-muted-foreground">Uses the company name and tax number already saved. It screens the company once, then approves it when nothing is missing or conflicting.</p>
              {d.canDecide ? <EntityDecisionPanel onboardingId={onboardingId} screening={d.screeningStatus} onDone={done} /> : null}
            </>
          )}
        </section>
        <section aria-label="Next step" className="space-y-3 rounded-md border bg-muted/40 p-4">
          {picking ? (
            <div className="space-y-3">
              <p className="text-base font-medium">More than one company fits. Which one is this investor?</p>
              <ul className="divide-y rounded-md border bg-background">{picking.candidates.map((c) => (
                <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3 text-sm">
                  <div className="min-w-0"><p className="font-medium break-words">{c.name ?? "Unnamed company"}</p><p className="text-muted-foreground">{[c.registrationNumber ? `No. ${c.registrationNumber}` : null, c.type, c.status, c.address].filter(Boolean).join(" · ")}</p></div>
                  <Button size="sm" disabled={lookup.isPending} onClick={() => lookup.mutate({ resultId: picking.id, candidateId: c.id })}>This one</Button>
                </li>))}</ul>
              <p className="text-sm text-muted-foreground">None of these? Send the full company check below so the company can confirm its own details.</p>
            </div>
          ) : d.lookupProblem && !hasLookup ? (
            <p className="text-base">{d.lookupProblem}</p>
          ) : !hasLookup ? (
            <p className="text-base">No registry record is on file yet. Look the company up from the details already saved. The investor does nothing.</p>
          ) : latest?.summary?.registry ? (
            <p className="text-base">A registry record is on file. If something is missing, send the full company check.</p>
          ) : (
            <p className="text-base">The lookup did not find enough. Send the full company check so the company can confirm its details, owners and documents.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={lookup.isPending || !!d.lookupProblem} variant={hasLookup ? "outline" : "default"} onClick={() => lookup.mutate(undefined)}>{lookup.isPending ? "Looking up…" : hasLookup ? "Look up again" : "Look up company record"}</Button>
            {!sending ? <Button variant={hasLookup && !latest?.summary?.registry ? "default" : "outline"} disabled={!!d.linkProblem || !d.contacts.length || d.openLink?.resend.action === "wait"} onClick={() => { setEmail(d.openLink?.sentTo ?? firstContact); setSending(true); }}>{d.openLink ? "Send again" : "Send full company check"}</Button> : null}
          </div>
          {d.openLink ? <p className="text-sm">Full company check: <span className="font-medium">{d.openLink.statusLabel}</span>{d.openLink.sentTo ? ` · sent to ${d.openLink.sentTo}` : ""}{d.openLink.resend.action === "wait" ? ` · ${d.openLink.resend.reason}` : ""}</p> : null}
          {d.linkProblem ? <p className="text-sm text-muted-foreground">{d.linkProblem}</p> : !d.contacts.length ? <p className="text-sm text-muted-foreground">Add an email for the investor or one of the company's people before sending the full check.</p> : null}
          {hasLookup ? <p className="text-sm text-muted-foreground">Each new lookup is charged to Harmonious, so look up again only when the details have changed.</p> : null}
          {sending ? (
            <div className="space-y-3 rounded-md border bg-background p-3">
              <label className="block text-sm font-medium" htmlFor="company-check-contact">Who should receive the link?</label>
              <select id="company-check-contact" className="h-10 w-full rounded-md border bg-background px-3 text-base" value={email} onChange={(e) => setEmail(e.target.value)}>
                {d.contacts.map((c) => <option key={c.email} value={c.email}>{c.name} ({c.email})</option>)}
              </select>
              <p className="text-sm text-muted-foreground">They get one email from Harmonious with a secure link to confirm the company's registration details, owners and documents.</p>
              <div className="flex flex-wrap gap-2"><Button disabled={send.isPending || !email} onClick={() => send.mutate(email)}>{send.isPending ? "Sending…" : "Send the link"}</Button><Button variant="ghost" onClick={() => setSending(false)}>Cancel</Button></div>
            </div>
          ) : null}
        </section>

        {shown?.summary ? (
          <section aria-label="Company check details" className="space-y-3">
            <p className="text-sm text-muted-foreground">Showing: {shown.methodLabel}, {day(shown.createdAt)} · {shown.statusLabel}{shown.id !== (latest?.id ?? shown.id) ? " (older check)" : ""}</p>
            <ResultDetail summary={shown.summary} compare={shown.id === d.latestId ? d.compare : []} />
          </section>
        ) : <p className="text-base text-muted-foreground">No {noun} check detail is on file yet.</p>}

        <section aria-label={`People listed on this ${noun}`} className="space-y-2">
          <h4 className="text-base font-semibold">People listed on this {noun}</h4>
          {d.listedPeople.length ? <ul className="divide-y rounded-md border">{d.listedPeople.map((p, i) => (
            <li key={`${p.name}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3 text-sm">
              <div className="min-w-0"><p className="font-medium break-words">{p.name}</p><p className="text-muted-foreground">{[p.role, p.ownershipPercent !== null ? `${p.ownershipPercent}% owner` : null, p.signer ? "Signer" : null].filter(Boolean).join(" · ")}</p></div>
              <Badge variant={p.identity === "approved" ? "default" : "outline"}>Identity: {p.identity}</Badge>
            </li>))}</ul> : <p className="text-sm text-muted-foreground">No owners or signers are listed yet. Add them under Details.</p>}
        </section>

        {d.results.length ? (
          <section aria-label="Check history" className="space-y-2">
            <h4 className="text-base font-semibold">Check history</h4>
            <ul className="divide-y rounded-md border">{d.results.map((r) => (
              <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3 text-sm">
                <div className="min-w-0"><p className="font-medium">{r.methodLabel} · {r.statusLabel}</p><p className="text-muted-foreground">{day(r.createdAt)}{r.sentTo ? ` · sent to ${r.sentTo}` : ""}{r.note ? ` · ${r.note}` : ""}</p></div>
                <div className="flex flex-wrap justify-end gap-1">
                  {r.summary && r.id !== shown?.id ? <Button size="sm" variant="outline" onClick={() => setOpenId(r.id)}>View</Button> : null}
                  {["pending", "sent", "in_progress", "in_review"].includes(r.status) ? <Button size="sm" variant="ghost" disabled={sync.isPending} onClick={() => sync.mutate(r.id)}>Refresh</Button> : null}
                </div>
              </li>))}</ul>
            <p className="text-sm text-muted-foreground">Earlier checks are kept. A newer check never replaces an older one.</p>
          </section>
        ) : null}

        {showInternalChecks && d.staff && d.unattached.length ? (
          <section aria-label="Earlier company checks with no investor" data-staff-only className="space-y-2">
            <h4 className="text-base font-semibold">Earlier company checks with no investor</h4>
            <p className="text-sm text-muted-foreground">These finished outside the platform and were never connected to an investor. Attach one only when you are sure it is this company. Attaching adds the evidence here and approves nothing.</p>
            <ul className="divide-y rounded-md border">{d.unattached.map((u) => (
              <li key={u.sessionId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3 text-sm">
                <div className="min-w-0"><p className="font-medium break-words">{u.companyName ?? "Company name not recorded"}</p><p className="text-muted-foreground">{u.status} · {day(u.receivedAt)} · {u.hasFullResult ? "Full detail" : "Screening only"}{u.sameName ? " · Same legal name as this investor" : ""}</p></div>
                {confirmAttach === u.sessionId
                  ? <div className="flex flex-wrap justify-end gap-1"><Button size="sm" disabled={attach.isPending} onClick={() => attach.mutate(u.sessionId)}>{attach.isPending ? "Attaching…" : "Yes, attach"}</Button><Button size="sm" variant="ghost" onClick={() => setConfirmAttach(null)}>Cancel</Button></div>
                  : <Button size="sm" variant="outline" onClick={() => setConfirmAttach(u.sessionId)}>Attach to this investor</Button>}
              </li>))}</ul>
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}
