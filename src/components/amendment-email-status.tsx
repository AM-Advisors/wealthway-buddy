import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { amendmentEmailLogFn, sendAmendmentEmailsFn } from "@/lib/amendment-email.functions";
import type { AmendmentKind } from "@/lib/amendment-email";

type Result = { name: string; outcome: "sent" | "skipped" | "failed"; reason?: string };

/** What the team sees after saving an amendment: who was emailed and who was not, in plain words. */
export function amendmentEmailToast(saved: string, emails: Result[] | null | undefined) {
  if (!emails) { toast.warning(`${saved} The signature email could not be sent. Use Email for signature on the amendment.`); return; }
  const sent = emails.filter((e) => e.outcome === "sent").length;
  const missed = emails.filter((e) => e.outcome !== "sent");
  const why = missed.map((e) => `${e.name || "Signer"}: ${e.reason ?? "not sent"}`).join("; ");
  if (sent && !missed.length) toast.success(`${saved} Emailed to ${sent} ${sent === 1 ? "signer" : "signers"} for signature.`);
  else toast.warning(`${saved} ${sent} emailed, ${missed.length} not emailed.`, { description: why, duration: 12000 });
}

/** When an open amendment was emailed for signature, with Resend. Fund manager and Harmonious only. */
export function AmendmentEmailStatus({ kind, id, onboardingId }: { kind: AmendmentKind; id: string; onboardingId: string }) {
  const qc = useQueryClient();
  const load = useServerFn(amendmentEmailLogFn);
  const send = useServerFn(sendAmendmentEmailsFn);
  const q = useQuery({ queryKey: ["amendment-emails", onboardingId], queryFn: () => load({ data: { onboardingId } }), retry: false });
  const m = useMutation({
    mutationFn: () => send({ data: { kind, id } }),
    onSuccess: (results) => { amendmentEmailToast("", results as Result[]); void qc.invalidateQueries({ queryKey: ["amendment-emails", onboardingId] }); },
    onError: (e: Error) => toast.error(e.message.replace(/^Forbidden:\s*/, "")),
  });
  if (q.isError) return <p role="alert" className="text-sm">Email history for this amendment could not be loaded.</p>;
  const mine = (q.data ?? []).filter((e) => e.kind === kind && e.id === id);
  const sent = mine.filter((e) => e.outcome === "sent");
  const failed = mine.filter((e) => e.outcome !== "sent" && !sent.some((s) => s.signerKey === e.signerKey));
  return <div className="space-y-2 rounded-md bg-muted/40 p-3 text-sm">
    {sent.length ? <ul className="space-y-1">{sent.map((e) => <li key={`${e.signerKey}-${e.at}`} className="break-words">Sent on {new Date(e.at).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })} to {e.recipient}</li>)}</ul> : <p className="text-muted-foreground">{q.isLoading ? "Checking emails…" : "Not emailed for signature yet."}</p>}
    {failed.length ? <p className="break-words text-muted-foreground">Not delivered: {[...new Set(failed.map((e) => e.recipient))].join(", ")}</p> : null}
    <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => { if (window.confirm(sent.length ? "Send this amendment again to everyone who has not signed?" : "Email this amendment to the people who must sign it?")) m.mutate(); }}>{m.isPending ? "Sending…" : sent.length ? "Resend email" : "Email for signature"}</Button>
  </div>;
}
