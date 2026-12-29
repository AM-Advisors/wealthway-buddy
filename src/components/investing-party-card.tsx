import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { COMPANY_KINDS, COUPLE_CHOICES, type CoupleChoice } from "@/lib/investing-party-model";
import { US_STATE_OPTIONS } from "@/lib/entity-check-model";
import { addJointOwnerFn, confirmInvestingTypeFn, investingPartyCardFn, requestCoupleConsentFn, saveCoupleChoiceFn, saveTrustAnswersFn, withdrawCoupleConsentFn } from "@/lib/investing-party.functions";

const TYPE_CHOICES: { value: string; label: string }[] = [
  { value: "individual", label: "One person" }, { value: "joint", label: "A couple" }, { value: "trust", label: "A trust" },
  ...COMPANY_KINDS.map((k) => ({ value: k.key, label: `Company: ${k.label}` })), { value: "ira", label: "A retirement account" },
];
const TYPE_LABEL: Record<string, string> = { ...Object.fromEntries(TYPE_CHOICES.map((t) => [t.value, t.label])), other_entity: "Other entity (not confirmed)", retirement_plan: "A retirement plan" };
const SUGGESTED_TYPE: Record<string, string> = { individual: "individual", couple: "joint", trust: "trust", company: "llc", retirement: "ira" };
const CONSENT_LABEL: Record<string, string> = { none: "Not sent yet", sent: "Sent, waiting for their signature", signed: "Signed", withdrawn: "Withdrawn", expired: "Link expired" };

/**
 * Who is investing: the couple's choice, the trust's two questions and, for Harmonious and the
 * fund's managers, confirming the investor type. Shown to the investor on their own investment too.
 */
export function InvestingPartyCard({ onboardingId, onChanged }: { onboardingId: string; onChanged?: () => void }) {
  const qc = useQueryClient();
  const key = ["investing-party", onboardingId];
  const load = useServerFn(investingPartyCardFn);
  const coupleFn = useServerFn(saveCoupleChoiceFn);
  const addOtherFn = useServerFn(addJointOwnerFn);
  const trustFn = useServerFn(saveTrustAnswersFn);
  const confirmFn = useServerFn(confirmInvestingTypeFn);
  const consentFn = useServerFn(requestCoupleConsentFn);
  const withdrawFn = useServerFn(withdrawCoupleConsentFn);
  const q = useQuery({ queryKey: key, queryFn: () => load({ data: { onboardingId } }), retry: false });
  const [state, setState] = useState("");
  const [regNo, setRegNo] = useState("");
  const [askRegistered, setAskRegistered] = useState(false);
  const [newType, setNewType] = useState("");
  const [reason, setReason] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  const [showAddOther, setShowAddOther] = useState(false);
  const [otherFirst, setOtherFirst] = useState("");
  const [otherLast, setOtherLast] = useState("");
  const [otherEmail, setOtherEmail] = useState("");
  const done = () => {
    void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ["company-check", onboardingId] });
    void qc.invalidateQueries({ queryKey: ["onboarding", onboardingId] }); void qc.invalidateQueries({ queryKey: ["type-review"] }); onChanged?.();
  };
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : "Something went wrong. Please try again.");
  const couple = useMutation({ mutationFn: (choice: CoupleChoice) => coupleFn({ data: { onboardingId, choice } }), onSuccess: () => { toast.success("Saved."); done(); }, onError: fail });
  const addOther = useMutation({
    mutationFn: () => addOtherFn({ data: { onboardingId, firstName: otherFirst.trim(), lastName: otherLast.trim(), email: otherEmail.trim() } }),
    onSuccess: (r) => {
      toast.success(r.emailed ? "Added. We emailed them an identity check." : r.mode === "one_acts" ? "Added. You can send their consent below." : "Added.");
      setOtherFirst(""); setOtherLast(""); setOtherEmail(""); setShowAddOther(false); done();
    },
    onError: fail,
  });
  const trust = useMutation({
    mutationFn: (v: { taxIdType?: "ssn" | "ein"; registered?: boolean; state?: string; registrationNumber?: string }) => trustFn({ data: { onboardingId, ...v } }),
    onSuccess: () => { toast.success("Saved."); setAskRegistered(false); done(); }, onError: fail,
  });
  const confirm = useMutation({
    mutationFn: (type: string) => confirmFn({ data: { onboardingId, type: type as any, reason: reason.trim() || null } }),
    onSuccess: (r) => { toast.success(r.changed ? "Investor type updated." : "Investor type confirmed."); setNewType(""); setReason(""); done(); }, onError: fail,
  });
  const consent = useMutation({ mutationFn: () => consentFn({ data: { onboardingId } }), onSuccess: (r) => { toast.success(`Consent sent to ${r.sentTo}.`); done(); }, onError: fail });
  const withdraw = useMutation({ mutationFn: () => withdrawFn({ data: { onboardingId, reason: reason.trim() } }), onSuccess: () => { toast.success("Recorded."); setWithdrawing(false); setReason(""); done(); }, onError: fail });

  if (q.isLoading || q.isError) return null;
  const d = q.data;
  if (!d || !d.hasProfile) return null;
  const reviewer = d.role !== "investor";
  // Investors only see this card when there is something for a couple or a trust to answer.
  if (!reviewer && !d.couple && !d.trust) return null;
  // A trust's open question is answered in its own section below, not as a type to confirm.
  const typeReasons = (d.review?.reasons ?? []).filter((r) => r !== d.trust?.next);
  const suggestedType = d.review ? (SUGGESTED_TYPE[d.review.suggested] ?? "") : "";
  const chosen = newType || suggestedType;

  return (
    <Card>
      <CardHeader className="space-y-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="min-w-0 text-lg break-words">Who is investing{d.name ? `: ${d.name}` : ""}</CardTitle>
          <Badge variant={d.profileType === "other_entity" ? "destructive" : "outline"} className="w-fit shrink-0">{TYPE_LABEL[d.profileType] ?? d.profileType}</Badge>
        </div>
        {reviewer ? <p className="text-sm text-muted-foreground">This decides which questions and checks apply. A couple is never asked for company owners, and a family trust is never sent to a company registry.</p> : null}
      </CardHeader>
      <CardContent className="space-y-6">
        {d.review && typeReasons.length ? (
          <section aria-label="Investor type to confirm" className="space-y-3 rounded-md border border-destructive/30 bg-destructive/5 p-4">
            <p className="text-base font-medium">This investor's type needs confirming</p>
            <ul className="list-disc space-y-1 pl-5 text-sm">{typeReasons.map((r) => <li key={r}>{r}</li>)}</ul>
            {d.canConfirmType ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor={`type-${onboardingId}`}>What kind of investor is this? The name suggests: {d.review.suggestedLabel.toLowerCase()}.</Label>
                  <Select value={chosen} onValueChange={setNewType}>
                    <SelectTrigger id={`type-${onboardingId}`} className="h-11 text-base"><SelectValue placeholder="Choose a type" /></SelectTrigger>
                    <SelectContent>{TYPE_CHOICES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                {d.signingStarted && chosen && chosen !== d.profileType ? (
                  <div className="space-y-1">
                    <Label htmlFor={`type-reason-${onboardingId}`}>Papers are already signed. Why is the type being changed?</Label>
                    <Input id={`type-reason-${onboardingId}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: signed papers name both spouses" />
                    <p className="text-sm text-muted-foreground">The signed papers stay exactly as they are.</p>
                  </div>
                ) : null}
                <Button disabled={!chosen || confirm.isPending || (d.signingStarted && chosen !== d.profileType && reason.trim().length < 3)} onClick={() => confirm.mutate(chosen)}>
                  {confirm.isPending ? "Saving…" : chosen === d.profileType ? "Confirm this type" : "Save this type"}
                </Button>
              </div>
            ) : <p className="text-sm text-muted-foreground">This investing record is locked. Ask Harmonious to unlock it before changing the type.</p>}
          </section>
        ) : null}

        {d.couple ? (
          <section aria-label="How the couple is investing" className="space-y-3">
            <h4 className="text-base font-semibold">{reviewer ? "How this couple is investing" : "How are the two of you investing?"}</h4>
            <RadioGroup aria-label="How the couple is investing" value={d.couple.mode} onValueChange={(v) => { if (d.canAnswer && v !== d.couple!.mode) couple.mutate(v as CoupleChoice); }} disabled={!d.canAnswer || couple.isPending} className="space-y-2">
              {COUPLE_CHOICES.map((c) => (
                <label key={c.key} className="flex cursor-pointer items-start gap-3 rounded-md border p-3">
                  <RadioGroupItem value={c.key} className="mt-1" />
                  <span className="min-w-0"><span className="block text-base font-medium">{c.label}</span><span className="block text-sm text-muted-foreground">{c.hint}</span></span>
                </label>))}
            </RadioGroup>
            {!d.canAnswer ? <p className="text-sm text-muted-foreground">Signing has started, so this can no longer be changed here. Ask the fund or Harmonious.</p> : null}
            {d.couple.others.length ? (
              <ul className="divide-y rounded-md border">{d.couple.others.map((o) => (
                <li key={o.name} className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0"><p className="font-medium break-words">{o.name}</p><p className="truncate text-muted-foreground">{o.email ?? "No email on file"}</p></div>
                  <Badge variant="outline" className="w-fit shrink-0">{d.couple!.mode === "both" ? (o.verified ? "Identity confirmed" : "Identity check needed") : `Consent: ${CONSENT_LABEL[d.couple!.consent.status]?.toLowerCase()}`}</Badge>
                </li>))}</ul>
            ) : !d.couple.canAddOther ? <p className="text-base">Add the other person on this investment under its people, with their email.</p> : null}
            {d.couple.canAddOther && (!d.couple.others.length || showAddOther) ? (
              <div className="space-y-3 rounded-md border bg-muted/40 p-4">
                <p className="text-base font-medium">{d.couple.others.length ? "Add another joint owner" : "Add the other person on this investment"}</p>
                <p className="text-sm text-muted-foreground">{d.couple.mode === "both" ? "We will email them a link to verify their identity." : "After you add them, you can send their one-time consent link below."}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1"><Label htmlFor={`joint-first-${onboardingId}`}>First name</Label><Input id={`joint-first-${onboardingId}`} value={otherFirst} onChange={(e) => setOtherFirst(e.target.value)} /></div>
                  <div className="space-y-1"><Label htmlFor={`joint-last-${onboardingId}`}>Last name</Label><Input id={`joint-last-${onboardingId}`} value={otherLast} onChange={(e) => setOtherLast(e.target.value)} /></div>
                  <div className="space-y-1 sm:col-span-2"><Label htmlFor={`joint-email-${onboardingId}`}>Email</Label><Input id={`joint-email-${onboardingId}`} type="email" value={otherEmail} onChange={(e) => setOtherEmail(e.target.value)} /></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button disabled={addOther.isPending || !otherFirst.trim() || !otherLast.trim() || !otherEmail.includes("@")} onClick={() => addOther.mutate()}>
                    {addOther.isPending ? "Adding…" : "Add the other person"}
                  </Button>
                  {d.couple.others.length ? <Button variant="ghost" onClick={() => setShowAddOther(false)}>Cancel</Button> : null}
                </div>
              </div>
            ) : d.couple.canAddOther ? (
              <Button variant="outline" size="sm" onClick={() => setShowAddOther(true)}>Add another person</Button>
            ) : null}
            {d.couple.mode === "one_acts" && d.couple.others.length ? (
              <div className="space-y-2 rounded-md border bg-muted/40 p-4">
                <p className="text-base">{d.couple.consent.status === "signed" ? `The other person signed their consent${d.couple.consent.signedAt ? ` on ${new Date(d.couple.consent.signedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}` : ""}.` : "The other person signs a short consent once. They get one email with a secure link and need no account."}</p>
                {d.couple.consent.status !== "signed" ? (
                  <Button disabled={consent.isPending || !d.couple.consent.canSendAgain} onClick={() => consent.mutate()}>
                    {consent.isPending ? "Sending…" : d.couple.consent.status === "none" ? "Send the consent" : "Send the consent again"}
                  </Button>
                ) : null}
                {!d.couple.consent.canSendAgain && d.couple.consent.status !== "signed" ? <p className="text-sm text-muted-foreground">Sent in the last day{d.couple.consent.sentTo ? ` to ${d.couple.consent.sentTo}` : ""}. It can be sent again tomorrow.</p> : null}
                {reviewer && ["sent", "signed"].includes(d.couple.consent.status) ? (withdrawing ? (
                  <div className="space-y-2">
                    <Label htmlFor={`withdraw-${onboardingId}`}>Why is the consent being withdrawn?</Label>
                    <Input id={`withdraw-${onboardingId}`} value={reason} onChange={(e) => setReason(e.target.value)} />
                    <div className="flex flex-wrap gap-2"><Button variant="destructive" disabled={withdraw.isPending || reason.trim().length < 3} onClick={() => withdraw.mutate()}>Record withdrawal</Button><Button variant="ghost" onClick={() => setWithdrawing(false)}>Cancel</Button></div>
                  </div>
                ) : <Button variant="link" className="h-auto p-0" onClick={() => setWithdrawing(true)}>The other person withdrew their consent</Button>) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {d.trust ? (
          <section aria-label="How the trust is set up" className="space-y-3">
            <h4 className="text-base font-semibold">How this trust is set up</h4>
            <p className="text-base">{d.trust.label}</p>
            {d.trust.path === "unanswered" && d.canAnswer ? (
              <div className="space-y-2 rounded-md border bg-muted/40 p-4">
                <p className="text-base font-medium">Does the trust have its own tax number (EIN)?</p>
                <p className="text-sm text-muted-foreground">How to tell: most revocable or living trusts use a trustee's Social Security number. A trust has its own EIN only if the IRS issued one in the trust's name.</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" disabled={trust.isPending} onClick={() => trust.mutate({ taxIdType: "ssn" })}>No, it uses a trustee's Social Security number</Button>
                  <Button variant="outline" disabled={trust.isPending} onClick={() => trust.mutate({ taxIdType: "ein" })}>Yes, it has its own EIN</Button>
                </div>
              </div>
            ) : null}
            {(d.trust.path === "ein_unanswered" || askRegistered) && d.canAnswer ? (
              <div className="space-y-3 rounded-md border bg-muted/40 p-4">
                <p className="text-base font-medium">Is the trust registered with a state?</p>
                <p className="text-sm text-muted-foreground">Most family trusts are not. A business or statutory trust that filed with a state is.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={`trust-state-${onboardingId}`}>State it is registered in</Label>
                    <Select value={state || (d.trust.state ?? "")} onValueChange={setState}>
                      <SelectTrigger id={`trust-state-${onboardingId}`} className="h-11 text-base"><SelectValue placeholder="Choose a state" /></SelectTrigger>
                      <SelectContent>{US_STATE_OPTIONS.map((s) => <SelectItem key={s.code} value={s.code}>{s.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1"><Label htmlFor={`trust-reg-${onboardingId}`}>Registration number, if known</Label><Input id={`trust-reg-${onboardingId}`} value={regNo} onChange={(e) => setRegNo(e.target.value)} /></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" disabled={trust.isPending} onClick={() => trust.mutate({ registered: false })}>No, it is not registered</Button>
                  <Button disabled={trust.isPending || !(state || d.trust.state)} onClick={() => trust.mutate({ registered: true, state: state || d.trust!.state || "", registrationNumber: regNo.trim() })}>Yes, registered in this state</Button>
                </div>
              </div>
            ) : null}
            {d.trust.items.length ? (
              <div><p className="text-sm font-medium">What this trust needs</p><ul className="list-disc space-y-1 pl-5 text-sm">{d.trust.items.map((i) => <li key={i}>{i}</li>)}</ul></div>
            ) : null}
            {reviewer && d.canAnswer && ["ein_unregistered", "ein_registered"].includes(d.trust.path) && !askRegistered ? <Button variant="link" className="h-auto p-0" onClick={() => setAskRegistered(true)}>Change whether this trust is registered</Button> : null}
          </section>
        ) : null}

        {reviewer && d.review && !typeReasons.length && !d.couple && !d.trust ? <p className="text-sm text-muted-foreground">{d.review.confirmedAt ? "This investor's type was confirmed by a person." : "Nothing stands out about this investor's type."}</p> : null}
      </CardContent>
    </Card>
  );
}
