import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { getFundOverview, getManagerFunds } from "@/lib/manager.functions";
import { money } from "@/lib/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FundOperations } from "@/components/fund-operations";
import { InvestorReviewBoard } from "@/components/investor-review-board";
import { ManagerFundInvestors } from "@/components/manager-fund-investors";
import { InvestorFacts, InvestorsPageHeader } from "@/components/investor-ui";



export const Route = createFileRoute("/_authenticated/manager/investors")({
  head: () => ({
    meta: [
      { title: "Investors | Harmonious Manager" },
      {
        name: "description",
        content:
          "Fund managers review every investor in their fund: identity checks, accreditation, signed documents and funding, in one place.",
      },
      { property: "og:title", content: "Investors | Harmonious Manager" },
      {
        property: "og:description",
        content: "One workspace per fund: investor roster, verification status and document review.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ManagerInvestorsPage,
});

function ManagerInvestorsPage() {
  const funds = useServerFn(getManagerFunds);
  const overview = useServerFn(getFundOverview);

  const fundsQuery = useQuery({ queryKey: ["manager-funds"], queryFn: () => funds() });
  const [offeringId, setOfferingId] = useState<string | null>(null);

  const fundList = fundsQuery.data?.funds ?? [];

  useEffect(() => {
    if (!offeringId && fundList.length > 0) setOfferingId(fundList[0]!.id);
  }, [fundList, offeringId]);

  // Fund totals only; the investor list below reads the same canonical roster as the fund's Investors tab.
  const overviewQuery = useQuery({
    queryKey: ["fund-overview", offeringId],
    queryFn: () => overview({ data: { offeringId: offeringId! } }),
    enabled: !!offeringId,
  });

  if (fundsQuery.isLoading) {
    return <main className="mx-auto max-w-none px-4 py-10 text-sm text-muted-foreground">Loading…</main>;
  }

  if (fundsQuery.isError) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16">
        <h1 className="text-3xl">Restricted</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          This portal is limited to Harmonious fund managers and compliance staff.
        </p>
      </main>
    );
  }

  if (fundList.length === 0) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16">
        <h1 className="text-3xl">No funds assigned yet</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          You have manager access, but no fund has been assigned to you. Ask a Harmonious administrator to
          grant you a fund on the access page.
        </p>
      </main>
    );
  }

  const data = overviewQuery.data;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <InvestorsPageHeader
        title="Investors"
        description="Every investor in your funds. Open a name to see their details, documents and next step."
      />

      {fundList.length > 1 && (
        <div role="group" aria-label="Choose a fund" className="flex flex-wrap gap-2">
          {fundList.map((f: any) => (
            <Button
              key={f.id}
              size="sm"
              aria-pressed={f.id === offeringId}
              variant={f.id === offeringId ? "default" : "outline"}
              onClick={() => setOfferingId(f.id)}
            >
              {f.name}
            </Button>
          ))}
        </div>
      )}

      {data && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-heading text-xl font-semibold">{data.offering.name}</h2>
            <Badge variant="secondary">Reg D {data.offering.reg_type}</Badge>
            <Badge variant={data.offering.is_open ? "default" : "outline"}>
              {data.offering.is_open ? "Open" : "Closed"}
            </Badge>
          </div>
          <InvestorFacts
            facts={[
              { label: "Committed", value: data.committedCents ? money(data.committedCents) : "None yet" },
              { label: "Money received", value: data.settledCents ? money(data.settledCents) : "None yet" },
              { label: "Complete", value: `${data.counts.complete} of ${data.counts.total}` },
            ]}
          />
        </div>
      )}

      {offeringId && <ManagerFundInvestors key={offeringId} fundId={offeringId} />}
      {offeringId && <InvestorReviewBoard offeringId={offeringId} />}
      {offeringId && <FundOperations offeringId={offeringId} />}
    </main>
  );
}
