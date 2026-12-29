import { PartyAmendmentPanel } from "./subscription-party-amendment";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { PartyDetailsForm } from "@/components/investor-changes";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { investmentSignatureUpdatesFn, signSignatureUpdateFn } from "@/lib/investor-changes.functions";
import { DETAIL_LABELS, detailsProblem, signatureUpdateProblem, type PartyDetails } from "@/lib/investor-changes-model";

import { DateAmendmentPanel } from "./subscription-date-amendment";
import { AmountAmendmentPanel } from "./subscription-amount-amendment";

type Request = Awaited<ReturnType<typeof investmentSignatureUpdatesFn>>["requests"][number];

/** The investor's own card: an updated signature the fund asked for, signed by typing their name. */
export function UpdatedSignatureCard({ onboardingId, onGoToVerification }: { onboardingId: string; onGoToVerification?: (() => void) | undefined }) {
  const load = useServerFn(investmentSignatureUpdatesFn);
  // Funding and acceptance are checked independently by canonical server readiness.
  const q = useQuery({ queryKey: ["signature-updates", onboardingId], queryFn: () => load({ data: { onboardingId } }), retry: false });
  if (q.isError) return <p role="alert" className="text-base text-destructive">Updated signature requests could not be loaded. Reload to try again.</p>;
  if (!q.data?.requests.length) return <><AmountAmendmentPanel onboardingId={onboardingId} audience="investor" onGoToVerification={onGoToVerification} /><DateAmendmentPanel onboardingId={onboardingId} audience="investor" onGoToVerification={onGoToVerification} /><PartyAmendmentPanel onboardingId={onboardingId} audience="investor" /></>;
  return (
    <section aria-label="Updated signature requested" className="space-y-4">
      <AmountAmendmentPanel onboardingId={onboardingId} audience="investor" onGoToVerification={onGoToVerification} /><DateAmendmentPanel onboardingId={onboardingId} audience="investor" onGoToVerification={onGoToVerification} /><PartyAmendmentPanel onboardingId={onboardingId} audience="investor" />
      {q.data.requests.map((r) => <RequestCard key={r.id} request={r} canSign={q.data.canSign} onboardingId={onboardingId} />)}
    </section>
  );
}

function RequestCard({ request, canSign, onboardingId }: { request: Request; canSign: boolean; onboardingId: string }) {
  const qc = useQueryClient();
  const sign = useServerFn(signSignatureUpdateFn);
  const startOver = request.detailsMode === "restart";
  const [details, setDetails] = useState<PartyDetails>(request.details);
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const problem = (startOver ? detailsProblem("entered", "signature", details) : null) ?? signatureUpdateProblem({ signerName: name, agreed, disclosureVersion: request.disclosureVersion });
  const shown = (Object.keys(DETAIL_LABELS) as (keyof PartyDetails)[]).filter((k) => k !== "type" && request.details[k]);
  const submit = async () => {
    if (problem || busy) return;
    setBusy(true);
    try {
      await sign({ data: { id: request.id, signerName: name, agreed, disclosureVersion: request.disclosureVersion, ...(startOver ? { details } : {}) } });
      toast.success("Signed. Thank you.");
      await qc.invalidateQueries();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-xl border-2 border-primary bg-card p-5 shadow-xs">
      <h2 className="text-xl font-semibold">Updated signature requested: {request.documentTitle}</h2>
      <p className="mt-2 text-base">The fund asked you to sign this document again. Funding and acceptance are on hold until you sign or the fund cancels this request.</p>
      <p className="mt-1 text-base"><span className="font-medium">Reason:</span> {request.reason}</p>
      <p className="mt-1 text-sm text-muted-foreground">Your earlier signed copy stays on file. You can read the current document under Documents on this page.</p>

      {startOver ? (
        <div className="mt-4 space-y-3"><h3 className="text-lg font-semibold">Enter your details</h3><PartyDetailsForm mode="entered" purpose="signature" value={details} onChange={setDetails} name={`update-${request.id}`} allEditable={canSign} /></div>
      ) : shown.length ? (
        <div className="mt-4"><h3 className="text-lg font-semibold">Details for this document</h3>
          <dl className="mt-2 grid gap-2 rounded-lg bg-muted/50 p-3 sm:grid-cols-2">{shown.map((k) => <div key={k}><dt className="text-sm text-muted-foreground">{DETAIL_LABELS[k]}</dt><dd className="break-words text-base">{request.details[k]}</dd></div>)}</dl>
          <p className="mt-2 text-sm text-muted-foreground">If any of these are wrong, don't sign. Contact your fund manager so they can correct them.</p>
        </div>
      ) : null}

      {canSign ? (
        <div className="mt-4 space-y-3">
          <ul className="list-disc space-y-1 pl-5 text-base">{request.disclosures.map((d) => <li key={d}>{d}</li>)}</ul>
          <label className="flex items-start gap-2 text-base"><Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-1" /><span>I have read and agree to these statements.</span></label>
          <div className="max-w-sm"><Label htmlFor={`sign-name-${request.id}`}>Type your full legal name to sign</Label><Input id={`sign-name-${request.id}`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
          {problem && (agreed || name) ? <p role="status" className="text-base text-destructive">{problem}</p> : null}
          <Button size="lg" onClick={submit} disabled={Boolean(problem) || busy}>{busy ? "Signing…" : "Sign updated document"}</Button>
        </div>
      ) : <p className="mt-4 text-base text-muted-foreground">Only the investor can sign this, from their own account.</p>}
    </div>
  );
}
