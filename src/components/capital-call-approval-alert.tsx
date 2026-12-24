import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { capitalCallBoardFn } from "@/lib/capital-calls.functions";

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Puts capital calls waiting on this manager at the top of the fund. Display only; approval stays on the call itself. */
export function CapitalCallApprovalAlert({ fundId }: { fundId: string }) {
  const board = useServerFn(capitalCallBoardFn);
  const q = useQuery({ queryKey: ["capital-calls", fundId], queryFn: () => board({ data: { offeringId: fundId } }), retry: false });
  const calls = ((q.data ?? []) as any[]).filter((c) => c.canApprove && (c.status === "requested" || c.status === "in_review"));
  if (calls.length === 0) return null;
  return (
    <section aria-label="Capital calls waiting for you" className="mx-auto max-w-none px-4 pt-5">
      <div className="rounded-xl border-2 border-primary bg-primary/5 p-5 space-y-3">
        <div className="flex items-center gap-2 text-lg font-semibold text-primary"><BellRing className="size-5 shrink-0" />
          {calls.length === 1 ? "A capital call is waiting for you" : `${calls.length} capital calls are waiting for you`}
        </div>
        <ul className="space-y-3">
          {calls.map((c) => (
            <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <div className="min-w-0 text-base">
                <div className="font-medium truncate">{c.title || `Capital call ${c.callNumber}`} · {money(Number(c.requestedTotalCents ?? c.calledCents ?? 0))}</div>
                <div className="text-sm text-muted-foreground">{c.status === "requested" ? "Needs your review and approval." : "Approved. Ready for you to send to investors."}</div>
              </div>
              <Button asChild size="lg" className="shrink-0">
                <Link to="/client/funds/$fundId" params={{ fundId }} search={{ tab: "distributions" }} hash="capital-calls">{c.status === "requested" ? "Review and approve" : "Review and send"}</Link>
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
