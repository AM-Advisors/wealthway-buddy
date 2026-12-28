import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createQaElection } from "@/lib/qa-sandbox/distribution-election-fixture";
import { approveElectionBatch, prepareElectionBatches, recordElection, type Election, type PreviewBatch } from "@/lib/distribution-election-preview";
import { formatPayoutDate } from "@/lib/distribution-payout-timing";

export function QaDistributionElection() {
  const [qa] = useState(createQaElection);
  const [, redraw] = useState(0);
  const [kind, setKind] = useState<Election["kind"] | null>(null);
  const [date, setDate] = useState("");
  const [destination, setDestination] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [batches, setBatches] = useState<PreviewBatch[]>([]);
  const f = qa.facts[0]!;
  const latest = qa.state.history.filter((r) => r.investmentId === f.investmentId).at(-1);
  const refresh = () => { redraw((n) => n + 1); setBatches([]); setReviewing(false); setProblem(null); };
  const prepared = prepareElectionBatches(qa.facts, qa.state, "fictional-preparer", "2026-12-28");
  const confirm = () => {
    try {
      if (!kind) throw new Error("Choose cash or reinvestment. Nothing is selected for you.");
      recordElection(qa.state, f, { id: f.ownerId, verifiedEmail: true, investmentId: f.investmentId, fundId: f.fundId, canElect: true }, {
        choice: { kind, date, destinationId: kind === "reinvest" ? destination : null }, expectedVersion: latest?.version ?? 0,
        allocationVersion: f.allocationVersion, requestId: `fictional-election-${(latest?.version ?? 0) + 1}`, at: "2026-12-28T15:00:00Z",
      });
      refresh();
    } catch (e) { setProblem(e instanceof Error ? e.message : "The election could not be recorded."); }
  };
  return <section aria-label="Fictional distribution election" className="space-y-4 rounded-lg border p-4">
    <h2 className="text-lg font-semibold">Distribution election preview</h2>
    <p className="text-sm text-muted-foreground">Fictional John Smith, $1,250 from an invented approved allocation. Dates and both fund choices are approved in this example only. Nothing is saved to real records, emailed or paid. Reload clears the example.</p>
    <p className="text-sm">Close readiness, information confirmation and payment readiness are separate.</p>
    {!f.informationConfirmed ? <Button onClick={() => { f.informationConfirmed = true; refresh(); }}>Fictional: confirm John’s information</Button> : <p>Information confirmed. Choose how you want this distribution handled.</p>}
    {f.informationConfirmed ? <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Distribution choice">
        <Button variant={kind === "cash" ? "default" : "outline"} aria-pressed={kind === "cash"} onClick={() => { setKind("cash"); setReviewing(false); }}>Cash payment</Button>
        <Button variant={kind === "reinvest" ? "default" : "outline"} aria-pressed={kind === "reinvest"} onClick={() => { setKind("reinvest"); setReviewing(false); }}>Reinvest</Button>
      </div>
      {kind === "reinvest" ? <div><p id="qa-election-fund-label" className="mb-2 text-sm font-medium">Reinvestment fund</p><Select value={destination} onValueChange={(value) => { setDestination(value); setReviewing(false); }}><SelectTrigger aria-labelledby="qa-election-fund-label"><SelectValue placeholder="Choose a separately approved fund" /></SelectTrigger><SelectContent>{f.destinations.map((d) => <SelectItem key={d.id} value={d.id}>{d.label}</SelectItem>)}</SelectContent></Select><p className="mt-2 text-sm text-muted-foreground">A choice does not create a subscription, increase capital or move money.</p></div> : null}
      <div><p id="qa-election-date-label" className="mb-2 text-sm font-medium">Available date</p><Select value={date} onValueChange={(value) => { setDate(value); setReviewing(false); }}><SelectTrigger aria-labelledby="qa-election-date-label"><SelectValue placeholder="Choose an approved date" /></SelectTrigger><SelectContent>{f.dates.map((d) => <SelectItem key={d} value={d}>{formatPayoutDate(d)}</SelectItem>)}</SelectContent></Select></div>
      {!reviewing ? <Button disabled={!kind || !date || (kind === "reinvest" && !destination)} onClick={() => { setReviewing(true); setProblem(null); }}>Review election</Button> : <div className="space-y-3 rounded-md bg-muted p-3">
        <p>{kind === "cash" ? "Cash payment" : `Reinvest in ${f.destinations.find((d) => d.id === destination)?.label}`} · {formatPayoutDate(date)} · $1,250</p>
        <p className="text-sm">This records your choice only. The fund still reviews the batch before any payment.</p>
        <div className="flex flex-wrap gap-2"><Button onClick={confirm}>Confirm fictional election</Button><Button variant="outline" onClick={() => setReviewing(false)}>Cancel</Button></div>
      </div>}
    </> : null}
    {problem ? <p role="alert">{problem}</p> : null}
    {latest ? <div role="status" className="space-y-1 rounded-md border p-3"><p className="font-medium">Election receipt, version {latest.version}</p><p className="text-sm">{latest.kind === "cash" ? "Cash payment" : `Reinvest in ${f.destinations.find((d) => d.id === latest.destinationId)?.label}`} · {formatPayoutDate(latest.date)}</p><p className="text-sm">Investment: {latest.investmentId} · Actor: {latest.actorId}</p><p className="text-sm">Allocation: {latest.allocationVersion} · Recorded: {latest.at}</p></div> : null}
    <div className="space-y-3 border-t pt-4">
      <h3 className="font-medium">Separate batch readiness</h3>
      <p>{prepared.batches.reduce((n, b) => n + b.lines.length, 0)} ready for batch review · {prepared.held.length} held</p>
      <ul className="space-y-1 text-sm">{prepared.held.map((h) => <li key={h.investmentId}>{h.investmentId === "john-investment" ? "John Smith" : "Robin McAllister"}: {h.reasons.join(", ")}</li>)}</ul>
      <Button variant="outline" disabled={!prepared.batches.length} onClick={() => setBatches(prepared.batches)}>Prepare fictional ready-only batch</Button>
      {batches.map((b, i) => <div className="space-y-2 rounded-md border p-3" key={`${b.date}:${b.kind}`}><p>{b.lines.length} investor · {formatPayoutDate(b.date)} · {b.kind === "cash" ? "Cash" : "Reinvestment"}</p><p className="text-sm">{b.approvedBy ? "Fictional second-person review recorded. No payment initiated." : "Prepared by one person, awaiting a different authorized reviewer."}</p><Button variant="outline" disabled={Boolean(b.approvedBy)} onClick={() => { try { const approved = approveElectionBatch(b, qa.facts, qa.state, { id: "fictional-checker", authorizedFundIds: [f.fundId] }, "2026-12-28"); setBatches((rows) => rows.map((row, index) => index === i ? approved : row)); } catch (e) { setProblem(e instanceof Error ? e.message : "Review failed."); } }}>Fictional second-person review</Button></div>)}
    </div>
    {qa.state.history.length > 1 ? <details><summary>Election change history</summary><ol className="mt-2 space-y-1 text-sm">{qa.state.history.map((r) => <li key={r.version}>Version {r.version}: {r.kind}, {r.date}, {r.destinationId ?? "cash"} · {r.at}</li>)}</ol></details> : null}
  </section>;
}