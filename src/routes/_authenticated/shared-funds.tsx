import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FundRoutineWorkspace } from "@/components/fund-routine-workspace";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { z } from "zod";

import { getSharedFund, listMySharedFunds } from "@/lib/fund-team-access.functions";
import { fundTeamRoleLabel } from "@/lib/fund-team-access";
import { AssistantDrafts } from "@/components/fund-team-drafts";
import { ManagerFundInvestors } from "@/components/manager-fund-investors";
import { SharedFundAssetDocuments, SharedFundBankingAndBooks, SharedFundDocuments } from "@/components/shared-fund-records";
import { statementUrlSearchShape } from "@/lib/statement-list-model";
import { bankActivityUrlSearchShape } from "@/lib/bank-activity-model";

export const Route = createFileRoute("/_authenticated/shared-funds")({
  validateSearch: z.object({ fund: z.string().optional(), view: z.string().optional(), review: z.enum(["terms", "questions", "document", "side_letter"]).optional(), item: z.string().optional(), ...statementUrlSearchShape, ...bankActivityUrlSearchShape }),
  head: () => ({
    meta: [
      { title: "Shared funds | Harmonious" },
      { name: "description", content: "Harmonious funds shared with viewers, assistants and designated routine reviewers." },
      { property: "og:title", content: "Shared funds | Harmonious" },
      { property: "og:description", content: "Funds shared with you by their Fund Manager." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Page,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const listFn = useServerFn(listMySharedFunds);
  const getFn = useServerFn(getSharedFund);
  const list = useQuery({ queryKey: ["my-shared-funds"], queryFn: () => listFn() });
  const [sel, setSel] = useState<string | null>(null);
  const fundId = sel ?? (list.data?.funds.some(f => f.fundId === search.fund) ? search.fund : null) ?? list.data?.funds[0]?.fundId ?? null;
  const fund = useQuery({
    queryKey: ["shared-fund", fundId],
    queryFn: () => { if (!fundId) throw new Error("Choose a fund."); return getFn({ data: { fundId } }); },
    enabled: !!fundId,
  });
  const view = search.view === "banking" && fund.data?.canViewBanking
    ? "banking"
    : search.view === "documents" && fund.data?.canViewDocuments
      ? "documents"
      : "investors";

  return (
    <main className="mx-auto max-w-none p-6 space-y-6">
      <h1 className="font-heading text-2xl text-foreground">Shared funds</h1>
      {search.fund && !list.isLoading && !list.data?.funds.some(f => f.fundId === search.fund) && <Button asChild><Link to="/manager/fund/$fundId" params={{ fundId: search.fund }}>Open fund review</Link></Button>}
      {list.isLoading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : (list.data?.funds.length ?? 0) === 0 ? (
        <p className="text-muted-foreground">No funds have been shared with you.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {list.data?.funds.map((f) => (
              <Button
                key={f.fundId}
                onClick={() => setSel(f.fundId)}
                className={`rounded-md border px-3 py-1.5 text-sm ${f.fundId === fundId ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"}`}
              >
                {f.name} · {f.fundId === fundId && fund.data?.canAddInvestors ? "Add investors" : fundTeamRoleLabel(f.role)}
              </Button>
            ))}
          </div>
          {fund.data && (
            <section className="rounded-lg border border-border bg-card p-5">
              <h2 className="font-heading text-lg text-foreground">{fund.data.fund.name}</h2>
              <p className="text-sm text-muted-foreground mb-4">
                {fund.data.canAddInvestors
                  ? "You can add and invite investors. The fund manager changes investor records, approvals, banking and fund settings."
                  : `Your access: ${fundTeamRoleLabel(fund.data.role)}. Only the areas shared with you are shown. Identity records and investor tax documents are not included.`}
              </p>
              {(fund.data.canViewBanking || fund.data.canViewDocuments) && <Tabs value={view} onValueChange={(value) => void navigate({ to: ".", search: (previous) => ({ ...previous, view: value }), replace: true, resetScroll: false })} className="mb-5">
                <TabsList aria-label="Shared fund areas">
                  <TabsTrigger value="investors">Investors</TabsTrigger>
                  {fund.data.canViewBanking && <TabsTrigger value="banking">Banking &amp; books</TabsTrigger>}
                  {fund.data.canViewDocuments && <TabsTrigger value="documents">Documents</TabsTrigger>}
                </TabsList>
              </Tabs>}
              {fundId && view === "investors" ? <ManagerFundInvestors fundId={fundId} /> : null}
              {fundId && view === "banking" ? <SharedFundBankingAndBooks fundId={fundId} /> : null}
              {fundId && view === "documents" ? <div className="space-y-5"><SharedFundDocuments fundId={fundId} /><SharedFundAssetDocuments fundId={fundId} /></div> : null}
            </section>
          )}
          {fund.data?.role === "fund_assistant" && fundId && <AssistantDrafts fundId={fundId} />}
          {fund.data?.role === "fund_reviewer" && fundId && <FundRoutineWorkspace key={`${fundId}:${search.review}`} fundId={fundId} initialView={search.review} />}
          {search.fund && !list.data?.funds.some(f => f.fundId === search.fund) && <Button asChild><Link to="/manager/fund/$fundId" params={{ fundId: search.fund }}>Open fund</Link></Button>}
          {fund.isError && <p className="text-sm text-destructive">You no longer have access to this fund.</p>}
        </>
      )}
    </main>
  );
}
