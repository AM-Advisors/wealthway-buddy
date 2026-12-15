import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { confirmQuestionnaireSubscriptionFn } from "@/lib/investor-onboarding.functions";
import { commitmentUpdateLine, usdCents } from "@/lib/subscription-commitment";
import { commitmentUpdateCopyFn, subscriptionRecordFn, subscriptionSignedCopyFn } from "@/lib/subscription-record.functions";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US");
const openLink = (url: string) => { const a = document.createElement("a"); a.href = url; a.download = ""; a.rel = "noreferrer"; a.click(); };

/**
 * The Subscription Agreement record for one investment: the questionnaire and final-step
 * signature, the fund's signature, and every commitment change kept beside the signed copy.
 */
export function SubscriptionAgreementRecord({ onboardingId, audience, onChanged }: { onboardingId: string; audience: "investor" | "team"; onChanged?: () => void }) {
  const qc = useQueryClient();
  const load = useServerFn(subscriptionRecordFn);
  const signedCopy = useServerFn(subscriptionSignedCopyFn);
  const updateCopy = useServerFn(commitmentUpdateCopyFn);
  const confirm = useServerFn(confirmQuestionnaireSubscriptionFn);
  const [busy, setBusy] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const q = useQuery({ queryKey: ["subscription-record", onboardingId], queryFn: () => load({ data: { onboardingId } }), retry: false });
  const sign = useMutation({
    mutationFn: () => confirm({ data: { onboardingId, signerName: name.trim(), agreed } }),
    onSuccess: () => { toast.success("Signed for the fund. The investor is approved."); setName(""); setAgreed(false); void qc.invalidateQueries({ queryKey: ["subscription-record", onboardingId] }); onChanged?.(); },
    onError: (e: Error) => toast.error(e.message.replace(/^Forbidden:\s*/, "")),
  });
  const download = async (key: string, run: () => Promise<{ url: string }>) => {
    setBusy(key);
    try { openLink((await run()).url); }
    catch (e) { toast.error(e instanceof Error ? e.message : "The copy could not be opened."); }
    finally { setBusy(null); }
  };
  const d = q.data;
  if (!d || (!d.signed && !d.updates.length)) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{d.signed?.agreementTitle ?? "Subscription Agreement"}</CardTitle>
        <CardDescription>{audience === "team" ? "The signed copy is never changed. Commitment changes are kept beside it." : "Your signed copy and any commitment changes recorded since you signed."}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {d.signed ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
            <div className="min-w-0 space-y-1">
              <p className="font-medium">Signed by {d.signed.signerName} on {day(d.signed.signedAt)}</p>
              <p className="text-muted-foreground">Signed with the investor questionnaire and at the final Submit subscription step.</p>
              {d.fundConfirmation ? <Badge>Signed for the fund · {day(d.fundConfirmation.signedAt)}</Badge> : <Badge variant="outline">Awaiting the fund's signature</Badge>}
            </div>
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void download("signed", () => signedCopy({ data: { onboardingId } }))}>
              <Download className="mr-2 h-4 w-4" />{busy === "signed" ? "Opening…" : "Download signed copy"}
            </Button>
          </div>
        ) : null}

        {audience === "team" && d.canConfirm ? (
          <div className="space-y-3 rounded-md border border-primary/40 bg-primary/5 p-4">
            <p className="font-medium">Sign for the fund</p>
            <p className="text-muted-foreground">This is the fund's signature and the approval of this investor. The usual checks still apply.</p>
            <div className="flex items-start gap-2">
              <Checkbox id={`sar-agree-${onboardingId}`} checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} />
              <Label htmlFor={`sar-agree-${onboardingId}`} className="font-normal leading-snug">{d.statement}</Label>
            </div>
            <div className="space-y-1">
              <Label htmlFor={`sar-name-${onboardingId}`}>Your full name</Label>
              <Input id={`sar-name-${onboardingId}`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </div>
            <Button disabled={!agreed || name.trim().length < 2 || sign.isPending} onClick={() => sign.mutate()}>{sign.isPending ? "Signing…" : "Sign and approve investor"}</Button>
          </div>
        ) : null}

        {d.updates.length ? (
          <div className="space-y-2">
            <p className="font-medium">Commitment updates</p>
            <ul className="divide-y rounded-md border">
              {d.updates.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p>{commitmentUpdateLine(u)}</p>
                    <p className="text-muted-foreground">Before: {usdCents(u.previousCents)}{audience === "team" ? ` · Recorded by Harmonious${u.agreementSigned ? " · after signing" : " · before signing"}` : ""}{u.reason ? ` · ${u.reason}` : ""}</p>
                  </div>
                  <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void download(u.id, () => updateCopy({ data: { onboardingId, updateId: u.id } }))}>
                    <Download className="mr-2 h-4 w-4" />{busy === u.id ? "Opening…" : "Download notice"}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
