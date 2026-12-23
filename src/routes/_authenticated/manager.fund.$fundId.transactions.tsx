import { createFileRoute } from "@tanstack/react-router";
import { FundOperations } from "@/components/fund-operations";
import { ManagerWireBoard } from "@/components/manager-wire-board";
import { FundBanking } from "@/components/fund-banking";
import { ClosingDesk } from "@/components/manager-closing-desk";
import { CapitalCallsCard } from "@/components/fund-tabs/capital-calls-card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { statementUrlSearchShape } from "@/lib/statement-list-model";
import { bankActivityUrlSearchShape } from "@/lib/bank-activity-model";
import { z } from "zod";

const VIEWS = ["activity", "bank", "wires", "closing"] as const;
type View = (typeof VIEWS)[number];

export const Route = createFileRoute("/_authenticated/manager/fund/$fundId/transactions")({
  validateSearch: z.object({ view: z.custom<View>().optional().catch(undefined), ...statementUrlSearchShape, ...bankActivityUrlSearchShape }),
  head: () => ({ meta: [
    { title: "Fund transactions | Harmonious" }, { name: "description", content: "Track incoming wires, payments, closings, bank activity, and transaction exceptions." },
    { property: "og:title", content: "Fund transactions | Harmonious" }, { property: "og:description", content: "Track incoming wires, payments, closings, and transaction exceptions." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: Page,
});

function Page() {
  const { fundId } = Route.useParams();
  const { view = "activity" } = Route.useSearch();
  const navigate = Route.useNavigate();
  return <section className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h2 className="text-xl">Money</h2><p className="mt-1 text-sm text-muted-foreground">Capital, bank accounts and activity, wire approvals and closings, from the same bank records.</p></div>
    </div>
    <Tabs value={view} onValueChange={(v) => navigate({ search: (previous) => ({ ...previous, view: v === "activity" ? undefined : (v as View) }), resetScroll: false })}>
      <TabsList>
        <TabsTrigger value="activity">Capital activity</TabsTrigger>
        <TabsTrigger value="bank">Bank & accounts</TabsTrigger>
        <TabsTrigger value="wires">Wire approvals</TabsTrigger>
        <TabsTrigger value="closing">Closing desk</TabsTrigger>
      </TabsList>
      <TabsContent value="activity" className="mt-4 space-y-4"><div id="capital-calls" className="scroll-mt-4"><CapitalCallsCard fundId={fundId} /></div><FundOperations offeringId={fundId} /></TabsContent>
      <TabsContent value="bank" className="mt-4"><FundBanking fundId={fundId} backTo="manager" embedded /></TabsContent>
      <TabsContent value="wires" className="mt-4"><ManagerWireBoard fundId={fundId} /></TabsContent>
      <TabsContent value="closing" className="mt-4"><ClosingDesk fundId={fundId} /></TabsContent>
    </Tabs>
  </section>;
}
