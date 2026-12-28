import { useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { FundWorkspaceNavigation } from "@/components/fund-workspace-layout";
import { Button } from "@/components/ui/button";
import { FundCapitalActivity } from "@/components/fund-capital-activity";
import { BankingTab } from "@/components/fund-tabs/banking-tab";
import { FUND_SUB_LABEL } from "@/lib/fund-tab-map";
import { QA_FUND_ID } from "@/lib/qa-sandbox/fictional-data";

export function QaCapitalActivity({ staff }: { staff: boolean }) {
  const [view, setView] = useState("distributions");
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return <section aria-label="Fictional fund Money" className="space-y-4">
    {!staff && <FundWorkspaceNavigation fundId={QA_FUND_ID} pathname={pathname} />}
    <h2 className="text-lg font-semibold">Money</h2>
    <nav aria-label="Money views" className="flex flex-wrap gap-2">
      {["distributions", "banking"].map((v) => <Button key={v} variant={view === v ? "default" : "outline"} onClick={() => setView(v)}>{FUND_SUB_LABEL[v]}</Button>)}
    </nav>
    {view === "distributions" ? <FundCapitalActivity fundId={QA_FUND_ID} mode={staff ? "harmonious" : "client"} /> : <BankingTab fundId={QA_FUND_ID} staff={staff} />}
  </section>;
}
