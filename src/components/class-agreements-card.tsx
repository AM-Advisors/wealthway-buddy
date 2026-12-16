import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download, Send } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CLASS_AGREEMENT_STATE_LABEL } from "@/lib/class-agreements";
import {
  classAgreementCopyFn,
  classAgreementsFn,
  fundSignClassAgreementFn,
  sendClassAgreementFn,
  signClassAgreementFn,
  withdrawClassAgreementFn,
} from "@/lib/class-agreements.functions";
import { usdCents } from "@/lib/subscription-commitment";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US") : "");
const openLink = (url: string) => {
  const a = document.createElement("a");
  a.href = url;
  a.download = "";
  a.rel = "noreferrer";
  a.click();
};
const plain = (e: unknown, fallback: string) =>
  e instanceof Error ? e.message.replace(/^Forbidden:\s*/, "") : fallback;

/** One agreement per class for an investor in more than one class: status, send, sign and the fund's signature. */
export function ClassAgreementsCard({
  onboardingId,
  audience,
  onChanged,
}: {
  onboardingId: string;
  audience: "investor" | "team";
  onChanged?: () => void;
}) {
  const qc = useQueryClient();
  const load = useServerFn(classAgreementsFn);
  const send = useServerFn(sendClassAgreementFn);
  const sign = useServerFn(signClassAgreementFn);
  const fundSign = useServerFn(fundSignClassAgreementFn);
  const withdraw = useServerFn(withdrawClassAgreementFn);
  const copy = useServerFn(classAgreementCopyFn);
  const [open, setOpen] = useState<{ id: string; kind: "sign" | "fund" | "withdraw" } | null>(null);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["class-agreements", onboardingId],
    queryFn: () => load({ data: { onboardingId } }),
    retry: false,
  });
  const done = () => {
    setOpen(null);
    setName("");
    setAgreed(false);
    setReason("");
    void qc.invalidateQueries({ queryKey: ["class-agreements", onboardingId] });
    void qc.invalidateQueries({ queryKey: ["onboarding", onboardingId] });
    onChanged?.();
  };
  const act = useMutation({
    mutationFn: async (job: { key: string; run: () => Promise<string> }) => {
      setBusy(job.key);
      return job.run();
    },
    onSuccess: (message) => {
      toast.success(message);
      done();
    },
    onError: (e) => toast.error(plain(e, "That didn't work. Please try again.")),
    onSettled: () => setBusy(null),
  });
  const download = async (id: string) => {
    setBusy(`copy-${id}`);
    try {
      openLink((await copy({ data: { agreementId: id } })).url);
    } catch (e) {
      toast.error(plain(e, "The agreement could not be opened."));
    } finally {
      setBusy(null);
    }
  };
  const d = q.data;
  if (!d || !d.show || !d.lines.length) return null;
  const team = audience === "team";
  const pick = (id: string, kind: "sign" | "fund" | "withdraw") => {
    setOpen({ id, kind });
    setName("");
    setAgreed(false);
    setReason("");
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {team ? "Agreements by class" : "Your agreement for each class"}
        </CardTitle>
        <CardDescription>
          {team
            ? d.perClass
              ? "This investor is in more than one class. Each class has its own agreement, sent and signed on its own. A signed agreement is never changed."
              : "This fund now signs one agreement for the whole investment. The class agreements below are kept as they were."
            : "You are investing in more than one class. Each class has its own agreement to read and sign."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {team && !d.addsUp ? (
          <p className="text-destructive">
            The class amounts no longer add up to the investment amount. Correct them under Fees and
            terms before sending an agreement.
          </p>
        ) : null}
        {team && d.perClass && !d.agreementReady ? (
          <p className="text-destructive">
            Add the fund's Subscription Agreement under Documents before sending.
          </p>
        ) : null}
        {team && d.paperCopies > 0 ? (
          <p className="text-muted-foreground">
            Signed paper copies are also filed on this record. They are listed with the investor's
            documents and are not repeated here.
          </p>
        ) : null}
        <ul className="space-y-3">
          {d.lines.map((l) => {
            const id = l.agreementId;
            const mine = open && id && open.id === id ? open.kind : null;
            const sendKey = `send-${l.classKey}`;
            return (
              <li key={l.classKey} className="space-y-3 rounded-md border p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-base font-medium">
                      {l.className} · {usdCents(l.amountCents)}
                    </p>
                    <Badge
                      variant={
                        l.state === "fully_signed" || l.state === "signed" ? "default" : "outline"
                      }
                    >
                      {CLASS_AGREEMENT_STATE_LABEL[l.state]}
                    </Badge>
                    <p className="text-muted-foreground">
                      {[
                        l.sentAt ? `Sent ${day(l.sentAt)}` : null,
                        l.signedAt ? `Signed by ${l.signerName} on ${day(l.signedAt)}` : null,
                        l.fundSignedAt
                          ? `Signed for the fund by ${l.fundSignerName} on ${day(l.fundSignedAt)}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      {l.state === "amount_changed" && l.agreementAmountCents != null
                        ? ` The agreement on file is for ${usdCents(l.agreementAmountCents)}.`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {id ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy !== null}
                        onClick={() => void download(id)}
                      >
                        <Download className="mr-2 h-4 w-4" />
                        {busy === `copy-${id}`
                          ? "Opening…"
                          : l.signedAt
                            ? "Download signed copy"
                            : "Read the agreement"}
                      </Button>
                    ) : null}
                    {team &&
                    d.canSend &&
                    (l.state === "not_sent" ||
                      l.state === "sent" ||
                      l.state === "amount_changed") ? (
                      <Button
                        size="sm"
                        disabled={busy !== null || !d.addsUp || !d.agreementReady}
                        onClick={() =>
                          act.mutate({
                            key: sendKey,
                            run: async () => {
                              const r = await send({
                                data: { onboardingId, classKey: l.classKey },
                              });
                              return r.emailed
                                ? "Sent to the investor"
                                : (r.emailProblem ?? "Saved, but the email was not sent.");
                            },
                          })
                        }
                      >
                        <Send className="mr-2 h-4 w-4" />
                        {busy === sendKey
                          ? "Sending…"
                          : l.state === "sent"
                            ? "Send again"
                            : l.state === "amount_changed"
                              ? "Send new agreement"
                              : "Send to investor"}
                      </Button>
                    ) : null}
                    {l.canSign && id && !mine ? (
                      <Button size="sm" onClick={() => pick(id, "sign")}>
                        Sign this agreement
                      </Button>
                    ) : null}
                    {team && l.canFundSign && id && !mine ? (
                      <Button size="sm" onClick={() => pick(id, "fund")}>
                        Sign for the fund
                      </Button>
                    ) : null}
                    {team && l.canWithdraw && id && !mine ? (
                      <Button size="sm" variant="ghost" onClick={() => pick(id, "withdraw")}>
                        Take back
                      </Button>
                    ) : null}
                  </div>
                </div>

                {id && (mine === "sign" || mine === "fund") ? (
                  <div className="space-y-3 rounded-md border border-primary/40 bg-primary/5 p-4">
                    <p className="font-medium">
                      {mine === "sign"
                        ? `Sign for ${l.className}`
                        : `Sign for the fund: ${l.className}`}
                    </p>
                    {mine === "fund" ? (
                      <p className="text-muted-foreground">
                        When the fund has signed every class, this is also the approval of the
                        investor. The usual checks still apply.
                      </p>
                    ) : null}
                    <div className="flex items-start gap-2">
                      <Checkbox
                        id={`ca-agree-${id}`}
                        checked={agreed}
                        onCheckedChange={(v) => setAgreed(v === true)}
                      />
                      <Label htmlFor={`ca-agree-${id}`} className="font-normal leading-snug">
                        {mine === "sign" ? l.investorStatement : l.fundStatement}
                      </Label>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`ca-name-${id}`}>
                        {mine === "sign" ? "Your full legal name" : "Your full name"}
                      </Label>
                      <Input
                        id={`ca-name-${id}`}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        autoComplete="name"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={!agreed || name.trim().length < 2 || busy !== null}
                        onClick={() =>
                          act.mutate({
                            key: `sign-${id}`,
                            run: async () => {
                              if (mine === "sign") {
                                await sign({
                                  data: { agreementId: id, signerName: name.trim(), agreed },
                                });
                                return `Signed for ${l.className}`;
                              }
                              const r = await fundSign({
                                data: { agreementId: id, signerName: name.trim(), agreed },
                              });
                              return r.approved
                                ? "Signed for the fund. The investor is approved."
                                : `Signed for the fund: ${l.className}`;
                            },
                          })
                        }
                      >
                        {busy === `sign-${id}` ? "Signing…" : "Sign"}
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => setOpen(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}

                {id && mine === "withdraw" ? (
                  <div className="space-y-3 rounded-md border p-4">
                    <p className="font-medium">Take back the agreement for {l.className}?</p>
                    <p className="text-muted-foreground">
                      The investor will no longer be able to sign it. You can send it again later.
                    </p>
                    <div className="space-y-1">
                      <Label htmlFor={`ca-reason-${id}`}>Reason (kept with the record)</Label>
                      <Input
                        id={`ca-reason-${id}`}
                        value={reason}
                        maxLength={500}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="destructive"
                        disabled={reason.trim().length < 3 || busy !== null}
                        onClick={() =>
                          act.mutate({
                            key: `withdraw-${id}`,
                            run: async () => {
                              await withdraw({ data: { agreementId: id, reason: reason.trim() } });
                              return "Agreement taken back";
                            },
                          })
                        }
                      >
                        Take back
                      </Button>
                      <Button
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => setOpen(null)}
                      >
                        Keep it
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
