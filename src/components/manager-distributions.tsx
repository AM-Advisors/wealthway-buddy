import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Wallet } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { FundDistributions } from "@/components/fund-distributions";
import { managerDistributionBoardFn } from "@/lib/distributions.functions";

type BoardFund = { id: string; name: string; distributionCount: number; currentBatchId: string | null };

/**
 * A fund manager's distributions across their funds. Each fund opens the same
 * full investor breakdown as the fund's own page, so there is one view, not a
 * shorter copy that can drift from it. Access is decided by the server.
 */
export function ManagerDistributions({ offeringId }: { offeringId?: string } = {}) {
  const load = useServerFn(managerDistributionBoardFn);
  const { data, isLoading, error } = useQuery({
    queryKey: ["manager-distributions", offeringId ?? "all"],
    queryFn: () => load({ data: { offeringId: offeringId ?? null } }),
    retry: false,
  });
  const [chosen, setChosen] = useState<string | null>(null);

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading distributions…</p>;
  if (error) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {(error as Error)?.message ?? "These distributions aren't available to you."}
      </p>
    );
  }

  const funds = (data?.funds ?? []) as BoardFund[];
  if (funds.length === 0) {
    return (
      <Card className="border-dashed bg-muted/20 shadow-none">
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <p className="font-medium">No distributions yet</p>
            <p className="mt-1 text-sm text-muted-foreground">When a distribution is prepared, its review and investor breakdown will appear here.</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const fund = funds.find((f) => f.id === chosen) ?? funds[0]!;

  return (
    <div className="space-y-5">
      {funds.length > 1 && (
        <div role="tablist" aria-label="Choose a fund" className="flex flex-wrap gap-2">
          {funds.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={f.id === fund.id}
              onClick={() => setChosen(f.id)}
              className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${f.id === fund.id ? "border-primary bg-accent/30 font-medium" : "hover:bg-muted/40"}`}
            >
              {f.name}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {f.distributionCount === 0 ? "No distributions" : f.currentBatchId ? "In progress" : "None in progress"}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{fund.name}</h2>
        {fund.currentBatchId && <Badge variant="outline">Current distribution open below</Badge>}
      </div>
      <FundDistributions key={fund.id} fundId={fund.id} mode="client" initialBatchId={fund.currentBatchId} />
    </div>
  );
}
