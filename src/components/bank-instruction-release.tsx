import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { fundSetupDetailFn, launchStatusFn, releaseBankingInstructionsFn } from "@/lib/fund-setup.functions";
import { type BankingStatus } from "@/lib/fund-setup-model";
import { invalidateFund } from "@/lib/fund-query-keys";

const LABELS: Record<BankingStatus, string> = {
  not_started: "Not started", application: "Application recorded", pending: "Pending bank approval",
  approved: "Bank approved", account_active: "Account active",
};

/** Explicit existing setup actions, never inferred from uploaded bank evidence. */
export function BankInstructionRelease({ offeringId, verified, available, onChanged }: { offeringId: string; verified: boolean; available: boolean; onChanged: () => void }) {
  const qc = useQueryClient();
  const loadSetup = useServerFn(launchStatusFn);
  const loadDetail = useServerFn(fundSetupDetailFn);
  const release = useServerFn(releaseBankingInstructionsFn);
  const [busy, setBusy] = useState(false);
  const setup = useQuery({ queryKey: ["bank-release-setup", offeringId], queryFn: () => loadSetup({ data: { offeringId } }) });
  const setupId = setup.data?.setupId;
  const detail = useQuery({ queryKey: ["bank-release-detail", offeringId, setupId], enabled: !!setupId,
    queryFn: () => { if (!setupId) throw new Error("Fund setup is unavailable."); return loadDetail({ data: { setupId } }); } });
  if (setup.isError || detail.isError) return <p role="alert" className="text-sm text-destructive">{(setup.error ?? detail.error)?.message}</p>;
  if (setup.isPending || (setupId && detail.isPending)) return <p className="text-sm text-muted-foreground">Loading investor release status…</p>;
  if (!setupId || !detail.data?.banking) return <p className="text-sm text-muted-foreground">A fund setup banking record is required before instructions can be released.</p>;
  if (!detail.data.isStaff) return null;
  const b = detail.data.banking;
  const status = b.status as BankingStatus;
  // Shared rule: released for exactly the current verified version.
  const released = available;
  const staleRelease = !available && b.investor_instructions_released === true && verified && status === "account_active";
  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try { await action(); toast.success(message); await invalidateFund(qc, offeringId); onChanged(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Banking could not be updated."); }
    finally { setBusy(false); }
  };
  return <div className="space-y-3 border-t pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-medium">Investor funding instructions</h3><Badge variant={released ? "default" : "outline"}>{released ? "Released to investors" : "Not available to investors"}</Badge></div>
    <p className="text-sm text-muted-foreground">Account status: {LABELS[status] ?? status}</p>
    {staleRelease && <p className="text-sm text-muted-foreground">The bank details changed after the last release. Verify the new version above to show it to investors.</p>}
    {!verified && <p className="text-sm text-muted-foreground">Not yet verified. Use Verify and release to investors on the bank details above.</p>}
    {verified && !released && <Button size="sm" disabled={busy || !verified} onClick={() => {
      if (!window.confirm("Release the current verified wire instructions to eligible investors?")) return;
      void run(() => release({ data: { setupId } }), "Wire instructions released to eligible investors.");
    }}>{busy ? "Releasing…" : "Verify and release to investors"}</Button>}
  </div>;
}