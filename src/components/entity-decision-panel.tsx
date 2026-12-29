import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { decideEntityVerificationFn } from "@/lib/prior-verification.functions";

/** Approve or send back a company check that is waiting for a person. The server decides who may; this only asks. */
export function EntityDecisionPanel({ onboardingId, screening, onDone }: { onboardingId: string; screening: string | null; onDone?: () => void }) {
  const qc = useQueryClient();
  const decideFn = useServerFn(decideEntityVerificationFn);
  const [deciding, setDeciding] = useState<null | "approve" | "decline">(null);
  const [cleared, setCleared] = useState(false);
  const [reason, setReason] = useState("");
  const decide = useMutation({
    mutationFn: (action: "approve" | "decline") => decideFn({ data: { onboardingId, action, screeningCleared: cleared, note: reason.trim() || null } }),
    onSuccess: (r) => {
      toast.success(r.status === "approved" ? "Company check approved. The investor's open item is cleared." : "Company check sent back to the investor.");
      setDeciding(null); setCleared(false); setReason("");
      void qc.invalidateQueries(); onDone?.();
    },
    onError: (err) => toast.error((err as Error).message),
  });
  return (
    <div className="space-y-3 rounded-md border bg-muted/40 p-4">
      <p className="text-base font-medium">This company check is waiting for your decision.</p>
      {deciding === null ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setDeciding("approve")}>Approve company check</Button>
          <Button variant="outline" onClick={() => setDeciding("decline")}>Send back</Button>
        </div>
      ) : (
        <div className="space-y-3">
          {deciding === "approve" && screening === "review" && (
            <label className="flex items-start gap-2 text-sm"><Checkbox checked={cleared} onCheckedChange={(v) => setCleared(v === true)} /><span>I reviewed the possible screening match and ruled it out.</span></label>
          )}
          <div className="space-y-1"><Label htmlFor={`ev-reason-${onboardingId}`}>{deciding === "decline" ? "What should the investor fix?" : "Note"}</Label><Input id={`ev-reason-${onboardingId}`} value={reason} onChange={(x) => setReason(x.target.value)} /></div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={decide.isPending} onClick={() => decide.mutate(deciding)}>{decide.isPending ? "Saving…" : deciding === "approve" ? "Confirm approval" : "Confirm send back"}</Button>
            <Button variant="ghost" onClick={() => setDeciding(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
