import { useEffect, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { recoverInvitationEmailFn } from "@/lib/invitation-email-recovery.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Recovery is a POST after the page opens, never a loader or GET side effect. */
export function InvitationLinkGate({ reference, fund, children }: { reference: string; fund?: string; children: ReactNode }) {
  const recover = useServerFn(recoverInvitationEmailFn);
  const recovery = useMutation({ mutationFn: () => recover({ data: { reference, ...(fund ? { fund } : {}) } }) });
  const { mutate } = recovery;
  useEffect(() => { mutate(); }, [reference, fund, mutate]);
  if (recovery.data?.state === "active") return children;
  const state = recovery.isError ? "failed" : recovery.data?.state;
  const title = state === "sent" ? "Check your email for an updated invitation link" : state === "pending" ? "Your updated invitation is being sent" : state === "failed" ? "We couldn't send your updated invitation" : state === "unavailable" ? "This invitation is unavailable" : "Checking your invitation…";
  return <Card><CardHeader><CardTitle>{title}</CardTitle></CardHeader><CardContent className="space-y-4 text-base" aria-live="polite">
    {state === "sent" ? <p>Your earlier link has expired or been replaced. Open the updated link in your email to continue. If you don't see it, check your spam or junk folder.</p> : null}
    {state === "pending" ? <p>Check your email for an updated link. If it hasn't arrived yet, check the send status below.</p> : null}
    {state === "failed" ? <p>No updated email is confirmed. Please try again.</p> : null}
    {state === "unavailable" ? <p>Ask your fund team for a current invitation. This link cannot be used to open an investment.</p> : null}
    {(state === "failed" || state === "pending") ? <Button disabled={recovery.isPending} onClick={() => recovery.mutate()}>{recovery.isPending ? "Checking…" : state === "pending" ? "Check send status" : "Try again"}</Button> : null}
  </CardContent></Card>;
}
