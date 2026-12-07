import { PersonAccountsCard } from "@/components/person-accounts-card";
import { InvestorVerificationCard } from "@/components/investor-verification-card";
import { createFileRoute, Link, useParams } from "@tanstack/react-router";

import { OpsRecordPage } from "@/components/ops-record";
import { GovernmentIdReview } from "@/components/government-id-review";

export const Route = createFileRoute("/_authenticated/ops/investors/$investorId")({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: typeof search["tab"] === "string" ? (search["tab"] as string) : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Investor 360 - Harmonious operations" },
      { name: "description", content: "One investor relationship: profiles, investments, capital, tax, documents and identity checks." },
      { property: "og:title", content: "Investor 360 - Harmonious operations" },
      { property: "og:description", content: "One investor relationship: profiles, investments, capital, tax, documents and identity checks." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RecordRoute,
});

function RecordRoute() {
  const { investorId } = useParams({ from: "/_authenticated/ops/investors/$investorId" });
  return (
    <>
      {/^[0-9a-f-]{36}$/i.test(investorId) ? <div className="mx-auto max-w-none space-y-2 p-4"><InvestorVerificationCard investorUserId={investorId} /><p className="text-sm"><Link to="/ops/verifications" search={{ account: investorId }} className="font-medium underline">Enter past KYC/AML results or run a fresh screening</Link></p></div> : null}
      <OpsRecordPage type="investor" id={investorId} />
      {/^[0-9a-f-]{36}$/i.test(investorId) ? <div className="mx-auto max-w-none p-4"><PersonAccountsCard userId={investorId} /></div> : null}
      {/^[0-9a-f-]{36}$/i.test(investorId) ? <GovernmentIdReview investorUserId={investorId} /> : null}
    </>
  );
}
