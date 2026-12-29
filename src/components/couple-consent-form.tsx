import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { coupleConsentViewFn, signCoupleConsentFn } from "@/lib/investing-party.functions";

/** The other person on a couple's investment reads the consent and signs it by typing their name. No account needed. */
export function CoupleConsentForm({ token }: { token: string }) {
  const qc = useQueryClient();
  const view = useServerFn(coupleConsentViewFn);
  const signFn = useServerFn(signCoupleConsentFn);
  const q = useQuery({ queryKey: ["couple-consent", token], queryFn: () => view({ data: { token } }), retry: false });
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const sign = useMutation({
    mutationFn: () => signFn({ data: { token, typedName: name.trim(), agreed: true } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["couple-consent", token] }),
  });
  const d = q.data;
  if (q.isPending) return <p className="text-base text-muted-foreground">Opening your consent…</p>;
  if (q.isError || !d || d.state === "not_found") return <div className="space-y-2"><h1 className="font-heading text-2xl font-semibold">This link is not available</h1><p className="text-base text-muted-foreground">Ask the person who sent it, or your fund contact, for a new link.</p></div>;
  if (d.state === "signed") return <div className="space-y-2"><h1 className="font-heading text-2xl font-semibold">Thank you, your consent is signed</h1><p className="text-base text-muted-foreground">Nothing else is needed from you. You can close this page.</p></div>;
  if (d.state !== "open") return <div className="space-y-2"><h1 className="font-heading text-2xl font-semibold">This link is no longer open</h1><p className="text-base text-muted-foreground">Ask the person who sent it, or your fund contact, for a new link.</p></div>;
  return (
    <div className="space-y-5">
      <h1 className="font-heading text-2xl font-semibold">Your consent</h1>
      <div className="space-y-3 rounded-md border bg-muted/40 p-4 text-base">{d.text.split("\n\n").map((p) => <p key={p}>{p}</p>)}</div>
      <label className="flex items-start gap-3 text-base"><Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-1" aria-label="I have read this and I agree" /><span>I have read this and I agree.</span></label>
      <div className="space-y-1"><Label htmlFor="consent-name">Type your full legal name as your signature</Label><Input id="consent-name" className="h-11 text-base" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></div>
      {sign.isError ? <p role="alert" className="text-base text-destructive">{sign.error instanceof Error ? sign.error.message : "That did not go through. Please try again."}</p> : null}
      <Button className="h-11 w-full text-base" disabled={!agreed || name.trim().length < 3 || sign.isPending} onClick={() => sign.mutate()}>{sign.isPending ? "Signing…" : "Sign my consent"}</Button>
      <p className="text-sm text-muted-foreground">We never ask for bank or tax details on this page.</p>
    </div>
  );
}
