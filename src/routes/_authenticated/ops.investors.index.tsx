import { createFileRoute } from "@tanstack/react-router";

import { OpsRecordList } from "@/components/ops-record";
import { InvestorStallReport } from "@/components/investor-stall-report";
import { InvestorMetricsSummary } from "@/components/investor-metrics-summary";
import { InvestorsPageHeader } from "@/components/investor-ui";

export const Route = createFileRoute("/_authenticated/ops/investors/")({
  head: () => ({
    meta: [
      { title: "Investors | Harmonious operations" },
      { name: "description", content: "Every investor relationship, with profiles, investments and checks." },
      { property: "og:title", content: "Investors | Harmonious operations" },
      { property: "og:description", content: "Every investor relationship, with profiles, investments and checks." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => (
    <div className="space-y-4">
      <div className="px-6 pt-6">
        <InvestorsPageHeader title="Investors" description="Every investor Harmonious works with. Open a name to see their investments, documents and checks." />
      </div>
      <InvestorMetricsSummary />
      <InvestorStallReport />
      <OpsRecordList type="investor" hideHeader />
    </div>
  ),
});
