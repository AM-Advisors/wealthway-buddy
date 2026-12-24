import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { capitalCallBoardFn } from "@/lib/capital-calls.functions";
import { phase3OverviewFn } from "@/lib/fund-setup-canonical.functions";

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Capital calls and bank details waiting for approval, listed with the fund's other approvals. Display only; each item opens where it is approved. */
export function FundMoneyApprovals({ fundId, staff }: { fundId: string; staff: boolean }) {
  const board = useServerFn(capitalCallBoardFn);
  const p3 = useServerFn(phase3OverviewFn);
  const calls = useQuery({ queryKey: ["capital-calls", fundId], queryFn: () => board({ data: { offeringId: fundId } }), retry: false });
  const bank = useQuery({ queryKey: ["fund-setup-p3", fundId], queryFn: () => p3({ data: { offeringId: fundId } }), enabled: staff, retry: false });
  const pendingCalls = ((calls.data ?? []) as any[]).filter((c) => c.canApprove && (c.status === "requested" || c.status === "in_review"));
  const current = (bank.data as any)?.banking?.versions?.[0];
  const bankPending = false; // Saving bank details is the approval; nothing to verify separately.
  if (pendingCalls.length === 0 && !bankPending) return <p className="text-sm text-muted-foreground">Nothing about money is waiting for approval.</p>;
  const open = (label: string, hash: string) => staff
    ? <Button asChild size="sm" className="shrink-0"><Link to="/ops/fund/$fundId" params={{ fundId }} search={{ tab: hash === "capital-calls" ? "distributions" : "banking" }} hash={hash}>{label}</Link></Button>
    : <Button asChild size="sm" className="shrink-0"><Link to="/client/funds/$fundId" params={{ fundId }} search={{ tab: hash === "capital-calls" ? "distributions" : "banking" }} hash={hash}>{label}</Link></Button>;
  return <ul className="space-y-3">
    {bankPending && <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border p-3">
      <div className="min-w-0"><div className="font-medium">Bank details, version {current.version}</div><div className="text-sm text-muted-foreground">Check and verify. Verifying also shows them to investors.</div></div>
      {open("Verify bank details", "bank-details")}
    </li>}
    {pendingCalls.map((c) => <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border p-3">
      <div className="min-w-0"><div className="truncate font-medium">{c.title || `Capital call ${c.callNumber}`} · {money(Number(c.requestedTotalCents ?? c.calledCents ?? 0))}</div>
        <div className="text-sm text-muted-foreground">{c.status === "requested" ? "Needs review and approval." : "Approved. Ready to open to investors."}</div></div>
      {open(c.status === "requested" ? "Review and approve" : "Review and send", "capital-calls")}
    </li>)}
  </ul>;
}
