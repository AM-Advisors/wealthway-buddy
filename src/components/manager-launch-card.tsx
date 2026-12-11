import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { ApprovalButton } from "@/components/approval-button";
import { launchStatusFn, decideLaunchFn, launchFundFn } from "@/lib/fund-setup.functions";
import { invalidateFund } from "@/lib/fund-query-keys";
import { Button } from "@/components/ui/button";
import { launchAction } from "@/lib/launch-action";

/**
 * Self-serve launch for fund managers. The server re-checks every requirement.
 * The card starts closed and stays closed until someone opens it, so the Setup
 * form below is not pushed down by a list of launch conditions.
 */
export function ManagerLaunchCard({ fundId, onNavigate }: { fundId: string; onNavigate?: (target: "setup" | "approvals" | "documents" | "banking" | "accounting") => void }) {
  const qc = useQueryClient();
  const status = useServerFn(launchStatusFn);
  const decide = useServerFn(decideLaunchFn);
  const launch = useServerFn(launchFundFn);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ["launch-status", fundId], queryFn: () => status({ data: { offeringId: fundId } }) });
  const s = q.data;
  const items = s ? [
    ...s.blockers.filter(b => b.key !== "blocking_tasks_complete"),
    ...(s.openTasks ?? []).filter(t => !s.blockers.some(b => b.key === "economics_approved" && t.key === "economics_terms")),
  ] : [];
  if (q.isError) return <p role="alert" className="text-sm text-destructive">Launch status couldn't be loaded. Refresh the page to try again.</p>;
  if (!s || s.launchState === "launched") return null;
  const ready = !s.blockers.length;
  const run = async () => {
    setBusy(true);
    try {
      if (s.launchState !== "ready") await decide({ data: { setupId: s.setupId, decision: "approved" } });
      await launch({ data: { setupId: s.setupId } });
      toast.success("Fund launched for investor onboarding");
      await invalidateFund(qc, fundId);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="rounded-xl border bg-card">
      <h2 className="text-lg">
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-controls="launch-card-body" className="flex w-full items-center justify-between gap-3 p-4 text-left">
          <span className="min-w-0">
            <span className="block font-heading">Launch</span>
            <span className="block text-sm font-normal text-muted-foreground">{ready ? "Everything is complete. Open to launch the fund." : `${items.length} ${items.length === 1 ? "item" : "items"} to finish before launching.`}</span>
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </h2>
      {open && <div id="launch-card-body" className="border-t p-4">
        {ready ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-base text-muted-foreground">Everything is complete. Next: launch the fund so investors can start.</p>
            <ApprovalButton disabled={busy} title="Launch this fund?" description="Investors with the fund link can start onboarding right away. Your settings stay as they are." confirmLabel="Launch fund" undoLabel="Undo launch" waitingTitle="Launch waiting to send" waitingNote="You have 5 seconds to undo. The fund is not launched yet." historyNote="The launch is recorded in the fund history." onApprove={() => void run()}>{busy ? "Launching…" : "Launch fund"}</ApprovalButton>
          </div>
        ) : (
          <>
            <p className="text-base text-muted-foreground">Finish these before launching:</p>
            <ul className="mt-3 divide-y text-base">{items.map((b) => {
              const action = launchAction(b.key, "section" in b && typeof b.section === "string" ? b.section : undefined);
              return <li key={b.key} className="flex flex-wrap items-center justify-between gap-3 py-3"><span>{b.label}</span>{onNavigate && <Button variant="outline" onClick={() => onNavigate(action.target)}>{action.label}</Button>}</li>;
            })}</ul>
            <Button variant="outline" className="mt-3" disabled={q.isFetching} onClick={() => void invalidateFund(qc, fundId)}>{q.isFetching ? "Checking…" : "Check progress again"}</Button>
          </>
        )}
      </div>}
    </section>
  );
}