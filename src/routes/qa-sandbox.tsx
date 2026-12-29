import { DistributionBankCard } from "@/components/investor-record-extras";
import { QaCapitalActivity } from "@/components/qa-capital-activity";
import { createQaInvestorAssets } from "@/lib/qa-sandbox/investor-fund-assets-fixture";
import { QaInvestorFundAssets } from "@/components/qa-investor-fund-assets";
import { QaPaidServices } from "@/components/qa-paid-services";
import { createQaPaidServices } from "@/lib/qa-sandbox/paid-services-fixture";
import { KycReviewPanel, KycReviewReasons } from "@/components/kyc-review-panel";
import { buildReviewDetails } from "@/lib/kyc-review-model";
import { TeamTab } from "@/components/fund-tabs/team-tab";
/**
 * Fictional QA sandbox. Renders the real investor form and wire sender
 * components against an in-memory fictional backend (see
 * src/lib/qa-sandbox/mock-server.ts) so flows can be clicked through without
 * touching real records, emails or money. Every server call is intercepted;
 * anything not explicitly modeled is blocked.
 */
import { createFileRoute, createRootRoute, createRoute, createRouter, RouterProvider, Outlet, createMemoryHistory, useParams, Link, redirect, useRouter, useRouterState } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CreateInvestor } from "@/components/create-investor";
import { InviteUnfinished } from "@/components/invite-unfinished";
import { ManagerInvestorBoard } from "@/components/manager-investor-board";
import { TypeReviewList } from "@/components/type-review-list";
import { FundRecordCheck } from "@/components/fund-record-check";
import { CoupleConsentForm } from "@/components/couple-consent-form";
import { QA_CONSENT_TOKEN, QA_COUPLE_ID } from "@/lib/qa-sandbox/investing-party-fixture";
import { InvestingPartyCard } from "@/components/investing-party-card";
import { EntityCheckCard } from "@/components/entity-check-card";
import { QA_COMPANY_ONBOARDING_ID, QA_RETIREMENT_ONBOARDING_ID } from "@/lib/qa-sandbox/entity-check-fixture";
import { WireFromBankForm } from "@/components/wire-from-bank-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { createQaState, installQaFetchMock, type QaRole, type QaState } from "@/lib/qa-sandbox/mock-server";
import { QA_FUND_ID, QA_FUND_NAME, QA_MANAGER_NAME } from "@/lib/qa-sandbox/fictional-data";
import { QaBillingReadback } from "@/components/qa-billing-readback";
import { InvestorOnboardingGuide } from "@/components/investor-onboarding-guide";
import { QaCommercialWorkflow } from "@/components/qa-commercial-workflow";
import { QaFundDocuments } from "@/components/qa-fund-documents";
import { QaSelfServeFund } from "@/components/qa-self-serve-fund";
import { FinancialBackgroundPanel, TaxSignPanel } from "@/components/onboard-compliance-panels";
import { WealthPortfolio } from "@/components/wealth-portfolio";
import { WhatIOwn } from "@/components/what-i-own";
import { FamilyPortfolio } from "@/components/family-portfolio";
import { FoundationWorkspace } from "@/components/foundation-workspace";
import { FoundationClientOnboarding } from "@/components/foundation-client-onboarding";
import { FoundationConfigurator } from "@/components/sales/foundation-configurator";
import { CustomServicesWorkspace } from "@/components/sales/custom-services-workspace";
import { createQaCustomServices, type QaCustomActor } from "@/lib/qa-sandbox/custom-services-fixture";
import { PowerOfAttorneyCard } from "@/components/power-of-attorney-card";
import { SignatureCenter } from "@/components/signature-center";
import { QA_POA_PROFILE } from "@/lib/qa-sandbox/poa-fixture";
import { QA_FOUNDATION_CLIENT } from "@/lib/qa-sandbox/foundation-fixture";
import { QA_SUBMISSION_FUND } from "@/lib/qa-sandbox/fund-submission-fixture";
import { History as FundSubmissionHistory } from "@/components/fund-manager-setup-loader";
import { useServerFn } from "@tanstack/react-start";
import { listFundSubmissionsFn } from "@/lib/fund-manager-submissions.functions";
import { SecurityGate } from "@/components/security-gate";
import { createQaMfaAuth, QA_MFA_CODE, type QaMfaScenario } from "@/lib/qa-sandbox/mfa-fixture";
import { Suspense } from "react";
import { QaAccreditationPage, QaFundDocumentsPage, QaInvestorHomePage, QaInvestorJourneyLauncher, QaJourneyPage, QaInvestorTasksPage, QaNotificationsTasksPage } from "@/components/qa-investor-journey";
import { QaCloseComparison } from "@/components/qa-close-comparison";
import { QaLedgerPeriodCheck } from "@/components/qa-ledger-period";
import { QaFundingMismatchCheck } from "@/components/qa-funding-mismatch";
import { StatementUpload } from "@/components/fund-tabs/statement-upload";
import { BankTransactionsSection } from "@/components/fund-tabs/banking-tab";
import { SharedStatements } from "@/components/shared-fund-records";
import { QaInvestorScreens } from "@/components/qa-investor-screens";
import { QaAccountConfirmationCheck } from "@/components/qa-account-confirmation";
import { QaInvestorChangesCheck } from "@/components/qa-investor-changes";
import { AssetDetail } from "@/components/asset-detail";
import { PlanAccessContent } from "@/components/plan-access-content";
import { requiredEntitlement } from "@/lib/saas-order-model";
import { QaAssetIntakeCheck } from "@/components/qa-asset-intake";
import { QA_ASSET_ID } from "@/lib/qa-sandbox/asset-reader-fixture";
import { QaInvestorContactCheck } from "@/components/qa-investor-contact";
import { QaInvestorSorting } from "@/components/qa-investor-sorting";
import { QaDistributionInfoCheck } from "@/components/qa-distribution-info";
import { createQaDistributionInfo } from "@/lib/qa-sandbox/distribution-info-fixture";

export const Route = createFileRoute("/qa-sandbox")({
  head: () => ({
    meta: [
      { title: "Fictional QA sandbox | Harmonious" },
      { name: "description", content: "Isolated click-through sandbox with fictional funds, investors and accounts. No real records, emails or money." },
      { property: "og:title", content: "Fictional QA sandbox | Harmonious" },
      { property: "og:description", content: "Fictional investor and billing walkthroughs, without real records, emails or money." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: QaSandboxPage,
});

const QaContext = createContext<{ state: QaState; role: QaRole; setRole: (r: QaRole) => void } | null>(null);
const useQa = () => {
  const ctx = useContext(QaContext);
  if (!ctx) throw new Error("QA context missing");
  return ctx;
};

function QaSandboxPage() {
  const stateRef = useRef<QaState | null>(null);
  if (!stateRef.current) stateRef.current = createQaState("staff");
  const [role, setRole] = useState<QaRole>("staff");
  const [ready, setReady] = useState(false);
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 0 } } }));

  useEffect(() => {
    const state = stateRef.current;
    if (!state) return;
    const restore = installQaFetchMock(state);
    setReady(true);
    return restore;
  }, []);
  useEffect(() => {
    if (stateRef.current) stateRef.current.role = role;
  }, [role]);

  const router = useMemo(() => {
    const root = createRootRoute({
      validateSearch: (search: Record<string, unknown>) => ({
        ...(typeof search["investorSort"] === "string" ? { investorSort: search["investorSort"] } : {}),
        ...(typeof search["investorDirection"] === "string" ? { investorDirection: search["investorDirection"] } : {}),
      }),
      component: () => (
        <QaContext.Provider value={{ state: stateRef.current ?? createQaState("staff"), role: stateRef.current?.role ?? role, setRole }}>
          <SandboxShell>
            <Outlet />
          </SandboxShell>
        </QaContext.Provider>
      ),
    });
    const index = createRoute({ getParentRoute: () => root, path: "/", component: SandboxHome });
    const managerMoney = createRoute({ getParentRoute: () => root, path: "/manager/fund/$fundId/transactions", component: () => <QaCapitalActivity staff={false} /> });
    const record = createRoute({ getParentRoute: () => root, path: "/manager/fund/$fundId/investor/$onboardingId", component: FictionalRecord });
    const opsRecord = createRoute({ getParentRoute: () => root, path: "/ops/fund/$fundId/investor/$onboardingId", component: FictionalRecord });
    // Fictional investor journey: the real investor screens, answered by the sandbox state.
    const st = () => stateRef.current ?? createQaState("staff");
    const journey = createRoute({ getParentRoute: () => root, path: "/investor/journey", component: () => <QaJourneyPage state={st()} /> });
    const investorHome = createRoute({ getParentRoute: () => root, path: "/investor", component: () => <QaInvestorHomePage state={st()} /> });
    const investorTasks = createRoute({ getParentRoute: () => root, path: "/investor/tasks", component: () => <QaInvestorTasksPage state={st()} /> });
    const notificationsTasks = createRoute({ getParentRoute: () => root, path: "/prepared", component: () => <QaNotificationsTasksPage state={st()} /> });
    const fundDocs = createRoute({ getParentRoute: () => root, path: "/fund/$offeringId/documents", component: () => <QaFundDocumentsPage state={st()} /> });
    const accreditation = createRoute({ getParentRoute: () => root, path: "/onboarding/accreditation", component: () => <QaAccreditationPage state={st()} /> });
    const toJourney = (path: string) => createRoute({ getParentRoute: () => root, path, beforeLoad: () => { throw redirect({ to: "/investor/journey" as never }); } });
    const toHome = createRoute({ getParentRoute: () => root, path: "/home", beforeLoad: () => { throw redirect({ to: "/investor" }); } });
    return createRouter({
      routeTree: root.addChildren([index, managerMoney, record, opsRecord, journey, investorHome, investorTasks, notificationsTasks, fundDocs, accreditation, toJourney("/fund/$offeringId/funding"), toJourney("/onboarding/documents"), toJourney("/investment/$onboardingId"), toJourney("/onboard/prepare/$token"), toHome]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    // Role is read through context at render time; the router itself is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!ready) return null;
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

const INVESTOR_PATHS = /^\/(investor|fund|onboarding)(\/|$)/;

function SandboxShell({ children }: { children: React.ReactNode }) {
  const { state, role, setRole } = useQa();
  const queryClient = useQueryClient();
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const investorView = INVESTOR_PATHS.test(pathname);
  // Plain links inside real screens stay inside the sandbox instead of leaving for the real app.
  const keepInside = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
    const href = a?.getAttribute("href") ?? "";
    if (!a || !href.startsWith("/") || href.startsWith("//")) return;
    e.preventDefault();
    void router.navigate({ to: href.split("?")[0] as never });
  };
  // Update the mock state synchronously so remounted queries see the new role.
  const pick = (r: QaRole) => { state.role = r; setRole(r); void queryClient.invalidateQueries(); };
  return (
    <div className="min-h-screen bg-background">
      <div className="border-b bg-muted/60 px-4 py-3" data-qa-chrome="banner">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">Fictional QA sandbox</Badge>
            <p className="text-xs text-muted-foreground">Invented funds, people and banks only. Nothing here saves, emails or moves money.</p>
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="View as">
            <span className="mr-1 text-xs text-muted-foreground">View as</span>
            <Button size="sm" variant={role === "staff" ? "default" : "outline"} onClick={() => pick("staff")}>Harmonious staff</Button>
            <Button size="sm" variant={role === "manager" ? "default" : "outline"} onClick={() => pick("manager")}>Fund manager</Button>
          </div>
        </div>
      </div>
      {investorView ? <div onClickCapture={keepInside}>{children}</div> : <div className="mx-auto max-w-3xl space-y-4 px-4 py-6" onClickCapture={keepInside}>{children}</div>}
    </div>
  );
}

function SandboxHome() {
  const { state, role } = useQa();
  const [tab, setTab] = useState<"recordCheck" | "capitalActivity" | "inviteAll" | "progressBoard" | "companyCheck" | "whoInvests" | "paidServices" | "investor" | "wire" | "billing" | "guide" | "commercial" | "documents" | "fund" | "tax" | "questionnaire" | "portfolio" | "own" | "signin" | "journey" | "foundation" | "shared" | "custom" | "poa" | "signatures" | "closes" | "ledger" | "investorScreens" | "distributionInfo" | "fundingCheck" | "statements" | "bankActivity" | "account" | "teamInvites" | "changes" | "identityReview" | "assetReader" | "assetIntake" | "investorAssets" | "investorContact" | "investorSorting">("investor");
  const [formKey, setFormKey] = useState(0);
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{QA_FUND_NAME}</CardTitle>
          <p className="text-sm text-muted-foreground">
            Fictional fund managed by {QA_MANAGER_NAME}. Existing fictional investors: John Smith, Robin McAllister and Sam Okafor.
            Try searching an existing name or email, adding someone new, or switching between staff and fund manager views.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Sandbox area">
            <Button size="sm" variant={tab === "investor" ? "default" : "outline"} onClick={() => setTab("investor")}>Add investor</Button>
            <Button size="sm" variant={tab === "wire" ? "default" : "outline"} onClick={() => setTab("wire")}>Wire sender</Button>
            <Button size="sm" variant={tab === "billing" ? "default" : "outline"} onClick={() => setTab("billing")}>Client billing</Button>
            <Button size="sm" variant={tab === "commercial" ? "default" : "outline"} onClick={() => setTab("commercial")}>Team workflow</Button>
            <Button size="sm" variant={tab === "documents" ? "default" : "outline"} onClick={() => setTab("documents")}>Fund documents</Button>
            <Button size="sm" variant={tab === "fund" ? "default" : "outline"} onClick={() => setTab("fund")}>Self Serve fund</Button>
            <Button size="sm" variant={tab === "guide" ? "default" : "outline"} onClick={() => setTab("guide")}>Investor walkthrough</Button>
            <Button size="sm" variant={tab === "journey" ? "default" : "outline"} onClick={() => setTab("journey")}>Investor journey</Button>
            <Button size="sm" variant={tab === "tax" ? "default" : "outline"} onClick={() => setTab("tax")}>Investor tax review</Button>
            <Button size="sm" variant={tab === "questionnaire" ? "default" : "outline"} onClick={() => setTab("questionnaire")}>Investor questionnaire</Button>
            <Button size="sm" variant={tab === "portfolio" ? "default" : "outline"} onClick={() => setTab("portfolio")}>Consolidated portfolio</Button>
            <Button size="sm" variant={tab === "own" ? "default" : "outline"} onClick={() => setTab("own")}>What I own</Button>
            <Button size="sm" variant={tab === "signin" ? "default" : "outline"} onClick={() => setTab("signin")}>Sign-in check</Button>
            <Button size="sm" variant={tab === "foundation" ? "default" : "outline"} onClick={() => setTab("foundation")}>Foundation</Button>
            <Button size="sm" variant={tab === "shared" ? "default" : "outline"} onClick={() => setTab("shared")}>Shared review: fund</Button>
            <Button size="sm" variant={tab === "custom" ? "default" : "outline"} onClick={() => setTab("custom")}>Custom services</Button>
            <Button size="sm" variant={tab === "poa" ? "default" : "outline"} onClick={() => setTab("poa")}>Power of attorney</Button>
            <Button size="sm" variant={tab === "signatures" ? "default" : "outline"} onClick={() => setTab("signatures")}>Signatures</Button>
            <Button size="sm" variant={tab === "closes" ? "default" : "outline"} onClick={() => setTab("closes")}>Shared Close</Button>
            <Button size="sm" variant={tab === "ledger" ? "default" : "outline"} onClick={() => setTab("ledger")}>Ledger period</Button>
            <Button size="sm" variant={tab === "investorScreens" ? "default" : "outline"} onClick={() => setTab("investorScreens")}>Investor screens</Button>
            <Button size="sm" variant={tab === "fundingCheck" ? "default" : "outline"} onClick={() => setTab("fundingCheck")}>Funding check</Button>
            <Button size="sm" variant={tab === "identityReview" ? "default" : "outline"} onClick={() => setTab("identityReview")}>Identity review reasons</Button>
            <Button size="sm" variant={tab === "statements" ? "default" : "outline"} onClick={() => setTab("statements")}>Statement review</Button>
            <Button size="sm" variant={tab === "bankActivity" ? "default" : "outline"} onClick={() => setTab("bankActivity")}>Bank activity</Button>
            <Button size="sm" variant={tab === "account" ? "default" : "outline"} onClick={() => setTab("account")}>Account confirmation</Button>
            <Button size="sm" variant={tab === "teamInvites" ? "default" : "outline"} onClick={() => setTab("teamInvites")}>Team invitation status</Button>
            <Button size="sm" variant={tab === "changes" ? "default" : "outline"} onClick={() => setTab("changes")}>Transfers and signatures</Button>
            <Button size="sm" variant={tab === "investorAssets" ? "default" : "outline"} onClick={() => setTab("investorAssets")}>Investor fund Assets</Button>
            <Button size="sm" variant={tab === "paidServices" ? "default" : "outline"} onClick={() => setTab("paidServices")}>Paid Taxes and statements</Button>
            <Button size="sm" variant={tab === "assetReader" ? "default" : "outline"} onClick={() => setTab("assetReader")}>Asset AI reader</Button>
            <Button size="sm" variant={tab === "assetIntake" ? "default" : "outline"} onClick={() => setTab("assetIntake")}>Add asset from agreement</Button>
            <Button size="sm" variant={tab === "investorSorting" ? "default" : "outline"} onClick={() => setTab("investorSorting")}>Investor sorting</Button>
            <Button size="sm" variant={tab === "investorContact" ? "default" : "outline"} onClick={() => setTab("investorContact")}>Investor contact</Button>
            <Button size="sm" variant={tab === "capitalActivity" ? "default" : "outline"} onClick={() => setTab("capitalActivity")}>Capital calls and distributions</Button>
            <Button size="sm" variant={tab === "distributionInfo" ? "default" : "outline"} onClick={() => setTab("distributionInfo")}>Distribution information</Button>
            <Button size="sm" variant={tab === "inviteAll" ? "default" : "outline"} onClick={() => setTab("inviteAll")}>Invite unfinished investors</Button>
            <Button size="sm" variant={tab === "progressBoard" ? "default" : "outline"} onClick={() => setTab("progressBoard")}>Investor progress board</Button>
            <Button size="sm" variant={tab === "companyCheck" ? "default" : "outline"} onClick={() => setTab("companyCheck")}>Company check</Button>
            <Button size="sm" variant={tab === "whoInvests" ? "default" : "outline"} onClick={() => setTab("whoInvests")}>Who is investing</Button>
            <Button size="sm" variant={tab === "recordCheck" ? "default" : "outline"} onClick={() => setTab("recordCheck")}>Record check</Button>
            <Button size="sm" variant="ghost" onClick={() => setFormKey((k) => k + 1)}>Reset form</Button>
          </div>
          {tab === "capitalActivity" ? <QaCapitalActivity staff={state.role === "staff"} /> : tab === "recordCheck" ? <section aria-label="Record check" className="space-y-3"><p className="text-sm text-muted-foreground">Fictional investors only. Nothing real is read, changed or emailed.</p>{state.role === "staff" ? <FundRecordCheck fundId={QA_FUND_ID} /> : <p>This screen is for Harmonious only.</p>}</section> : tab === "whoInvests" ? <section aria-label="Who is investing" className="space-y-6"><p className="text-sm text-muted-foreground">A fictional couple, trust and company. Nothing is saved, emailed or looked up.</p><TypeReviewList fundId={QA_FUND_ID} /><div aria-label="The couple's investment" role="region"><InvestingPartyCard onboardingId={QA_COUPLE_ID} /></div><div aria-label="The other person's consent page" role="region" className="max-w-xl space-y-3 rounded-xl border bg-card p-6"><p className="text-sm text-muted-foreground">What the other person sees when they open the emailed link:</p><CoupleConsentForm token={QA_CONSENT_TOKEN} /></div></section> : tab === "companyCheck" ? <section aria-label="Company check"><p className="mb-3 text-sm text-muted-foreground">A fictional company investor. Nothing is looked up, emailed or charged.</p><EntityCheckCard onboardingId={QA_COMPANY_ONBOARDING_ID} showInternalChecks={role === "staff"} /><section aria-label="Retirement account" className="mt-6"><h3 className="text-lg font-semibold">Fictional retirement account</h3><p>Personal identity and screening still apply. No business check is required.</p><EntityCheckCard onboardingId={QA_RETIREMENT_ONBOARDING_ID} showInternalChecks={role === "staff"} /></section></section> : tab === "progressBoard" ? <section aria-label="Investor progress board"><p className="mb-3 text-sm text-muted-foreground">Fictional investors only. No real reminders or requests are sent.</p><ManagerInvestorBoard fundId={QA_FUND_ID} /></section> : tab === "inviteAll" ? <section aria-label="Invite unfinished investors"><p className="mb-3 text-sm text-muted-foreground">Fictional investors only. No real invitations are sent.</p><InviteUnfinished fundId={QA_FUND_ID} openInvestor={(_id, name) => <span>{name}</span>} /></section> : tab === "paidServices" ? <QaPaidServices state={(state.paidServices ??= createQaPaidServices())} /> : tab === "investorAssets" ? <QaInvestorFundAssets state={(state.investorAssets ??= createQaInvestorAssets())} /> : tab === "distributionInfo" ? <QaDistributionInfoCheck state={(state.distributionInfo ??= createQaDistributionInfo())} /> : tab === "investorSorting" ? <QaInvestorSorting /> : tab === "investorContact" ? <QaInvestorContactCheck state={state} /> : tab === "assetIntake" ? <QaAssetIntakeCheck fundId={QA_FUND_ID} /> : tab === "assetReader" ? <section aria-label="Fictional asset AI reader"><p className="mb-3 text-sm text-muted-foreground">An invented valuation on an invented asset. The reading is fictional and no AI or real record is called.</p><PlanAccessContent loading={false} allowed={role === "staff" ? !requiredEntitlement(`/manager/fund/${QA_FUND_ID}/assets/${QA_ASSET_ID}`, true) : requiredEntitlement(`/manager/fund/${QA_FUND_ID}/assets/${QA_ASSET_ID}`) === "fund_platform"}><AssetDetail fundId={QA_FUND_ID} assetId={QA_ASSET_ID} /></PlanAccessContent></section> : tab === "identityReview" ? <QaIdentityReview /> : tab === "changes" ? <QaInvestorChangesCheck state={state} /> : tab === "teamInvites" ? <section aria-label="Fictional team invitations"><p className="mb-3 text-sm text-muted-foreground">Fictional people and email reports only. No real invitations are sent.</p><TeamTab fundId={QA_FUND_ID} /></section> : tab === "account" ? <QaAccountConfirmationCheck /> : tab === "statements" ? <QaStatementReview staff={role === "staff"} /> : tab === "bankActivity" ? <QaBankActivity staff={role === "staff"} /> : tab === "investorScreens" ? <QaInvestorScreens /> : tab === "fundingCheck" ? <QaFundingMismatchCheck /> : tab === "ledger" ? <QaLedgerPeriodCheck /> : tab === "closes" ? <QaCloseComparison /> : tab === "investor" ? (
            <CreateInvestor key={formKey} fundId={QA_FUND_ID} isStaff={role === "staff"} />
          ) : tab === "signatures" ? <section aria-label="Signatures"><p className="mb-3 text-sm text-muted-foreground">Fictional fund manager Dana Rowe: side letters, subscription agreements and an operating agreement on invented funds. Switch to Harmonious staff to see every fund.</p><SignatureCenter key={state.role} surface={state.role === "staff" ? "ops" : "client"} everything={state.role === "staff"} /></section> : tab === "custom" ? <QaCustomServicesArea /> : tab === "foundation" ? <QaFoundationArea /> : tab === "shared" ? <QaSharedFundReview key={formKey} /> : tab === "journey" ? <QaInvestorJourneyLauncher /> : tab === "signin" ? <QaSignInCheck key={formKey} /> : tab === "own" ? <section aria-label="What I own check"><p className="mb-3 text-sm text-muted-foreground">Fictional owner John Smith: invented accounts, property, one loan and two fund commitments.</p><Suspense fallback={<p>Loading…</p>}><div className="space-y-6"><WhatIOwn /><FamilyPortfolio /></div></Suspense></section> : tab === "portfolio" ? <section aria-label="Consolidated portfolio"><p className="mb-3 text-sm text-muted-foreground">Fictional owner John Smith: a family trust that owns 40% of a holding company, one platform fund and one outside venture fund.</p><Suspense fallback={<p>Loading…</p>}><WealthPortfolio /></Suspense></section> : tab === "poa" ? <section aria-label="Power of attorney"><p className="mb-3 text-sm text-muted-foreground">Fictional investor John Smith: four invented powers of attorney, one person waiting to accept, one active, one with no account yet, and one still needing review.</p><PowerOfAttorneyCard subject={{ kind: "investment_profile", id: QA_POA_PROFILE }} /></section> : tab === "questionnaire" ? <section aria-label="Investor questionnaire"><h2 className="text-lg font-semibold">Investor questionnaire</h2><FinancialBackgroundPanel onboardingId="qa-financial-investment" done={() => {}} /></section> : tab === "tax" ? <TaxSignPanel onboardingId="qa-tax-investment" done={() => {}} /> : tab === "fund" ? <QaSelfServeFund key={formKey} /> : tab === "documents" ? <QaFundDocuments key={`${formKey}-${role}`} /> : tab === "commercial" ? <QaCommercialWorkflow key={formKey} /> : tab === "billing" ? <QaBillingReadback key={formKey} /> : tab === "guide" ? <InvestorOnboardingGuide /> : (
            <Card>
              <CardHeader><CardTitle className="text-base">Wire instructions</CardTitle></CardHeader>
              <CardContent><WireFromBankForm key={`${formKey}-${role}`} fundId={QA_FUND_ID} /></CardContent>
            </Card>
          )}
        </CardContent>
      </Card>
      {state.createdInvestors.length ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Added in this sandbox session</CardTitle></CardHeader>
          <CardContent>
            <ul className="space-y-1 text-sm">
              {state.createdInvestors.map((i) => (
                <li key={i.onboardingId}>
                  <span className="font-medium">{i.name}</span>
                  <span className="text-muted-foreground"> · {i.email || "no email"} · ${(i.amountCents / 100).toLocaleString()} · fictional invitation marked sent</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}

function FictionalRecord() {
  const { onboardingId } = useParams({ strict: false }) as { onboardingId?: string };
  const { state } = useQa();
  const created = state.createdInvestors.find((i) => i.onboardingId === onboardingId);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Investor record (fictional)</CardTitle>
        <p className="text-sm text-muted-foreground">
          This is where the real investor record would open. In the sandbox it is a placeholder so the flow can be clicked through end to end.
        </p>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {created ? (
          <p><span className="font-medium">{created.name}</span> <span className="text-muted-foreground">· {created.email || "no email"} · ${(created.amountCents / 100).toLocaleString()}</span></p>
        ) : (
          <p className="text-muted-foreground">Record {onboardingId}</p>
        )}
        {onboardingId === "qa-ob-qa-line-1" && <section aria-label="Investor Details" className="space-y-3"><h3 className="text-lg font-semibold">Details</h3><DistributionBankCard onboardingId={onboardingId} /></section>}
        <Link to="/" className="inline-flex items-center text-sm font-medium text-primary underline-offset-4 hover:underline">Back to the sandbox</Link>
      </CardContent>
    </Card>
  );
}

const QA_MFA_SCENARIOS: { id: QaMfaScenario; label: string }[] = [
  { id: "enrolled_stale", label: "Enrolled, out-of-date session" },
  { id: "unenrolled", label: "Not enrolled yet" },
  { id: "lookup_outage", label: "Check fails, then recovers" },
  { id: "lookup_down", label: "Check keeps failing" },
];

/** Real SecurityGate driven by a fictional in-memory sign-in service; never touches the real backend. */
function QaSignInCheck() {
  const [scenario, setScenario] = useState<QaMfaScenario>("enrolled_stale");
  const [run, setRun] = useState(0);
  const qa = useMemo(() => createQaMfaAuth(scenario), [scenario, run]);
  return (
    <section aria-label="Sign-in check" className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Fictional sign-in service. The fictional authenticator code is {QA_MFA_CODE}; any other code is rejected.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Sign-in scenario">
        {QA_MFA_SCENARIOS.map((x) => (
          <Button key={x.id} size="sm" variant={scenario === x.id ? "default" : "outline"} onClick={() => { setScenario(x.id); setRun((r) => r + 1); }}>
            {x.label}
          </Button>
        ))}
      </div>
      {scenario === "lookup_outage" && (
        <Button size="sm" variant="ghost" onClick={qa.restore}>End fictional outage</Button>
      )}
      <div className="rounded-md border">
        <SecurityGate key={`${scenario}-${run}`} auth={qa.auth} onSignOut={() => setRun((r) => r + 1)}>
          <p className="p-6 font-medium" data-testid="qa-requested-page">Requested page opened</p>
        </SecurityGate>
      </div>
    </section>
  );
}

/**
 * The live fund manager submission review component (now on the shared review presentation), answered by
 * fictional records. There is no second fund implementation to compare against any more.
 */
function QaSharedFundReview() {
  const list = useServerFn(listFundSubmissionsFn);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fund-submissions", QA_SUBMISSION_FUND], queryFn: () => list({ data: { offeringId: QA_SUBMISSION_FUND } }) });
  return (
    <section aria-label="Shared review: fund" className="space-y-4">
      <p className="text-sm text-muted-foreground">Fictional fund Ridgeview Sample Fund I, shown with the same review list the fund Setup tab uses. Decisions go to the fund review action modeled in memory. Nothing reaches the real backend.</p>
      <div aria-label="Fund submission review" className="space-y-2 rounded-md border p-3"><h3 className="font-semibold">Fund manager submissions</h3>
        {q.data ? <FundSubmissionHistory items={(q.data as any).items} isStaff={!!(q.data as any).isStaff} viewerId={(q.data as any).viewerId} onChange={() => qc.invalidateQueries({ queryKey: ["fund-submissions", QA_SUBMISSION_FUND] })} /> : <p className="text-sm">Loading…</p>}</div>
    </section>
  );
}

/** Fictional custom services: switch between the Sales writer and a Product Reviewer. No AI, Slack or quotes are touched. */
function QaCustomServicesArea() {
  const { state } = useQa();
  const qc = useQueryClient();
  const cs = (state.customServices ??= createQaCustomServices());
  const [actor, setActor] = useState<QaCustomActor>(cs.actor);
  const pick = (a: QaCustomActor) => { cs.actor = a; setActor(a); void qc.invalidateQueries({ queryKey: ["custom-services"] }); };
  return (
    <section aria-label="Custom services" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Signed in as">
        <span className="text-sm text-muted-foreground">Signed in as:</span>
        <Button size="sm" variant={actor === "writer" ? "default" : "outline"} onClick={() => pick("writer")}>Sales writer</Button>
        <Button size="sm" variant={actor === "reviewer" ? "default" : "outline"} onClick={() => pick("reviewer")}>Product reviewer</Button>
        <Button size="sm" variant={actor === "ceo" ? "default" : "outline"} onClick={() => pick("ceo")}>CEO</Button>
      </div>
      {cs.notices.length > 0 && <p className="text-xs text-muted-foreground" aria-label="Fictional notices">Notices that would go to the review team: {cs.notices.join(" · ")}</p>}
      <CustomServicesWorkspace key={actor} hideTabs />
    </section>
  );
}

/** Fictional Foundation Administration: the Ops workspace plus the quote configurator, answered by the in-memory fixture. */
function QaFoundationArea() {
  const [added, setAdded] = useState<{ label: string; unitCents: number; billing: string }[]>([]);
  const [view, setView] = useState<"staff" | "client">("staff");
  return (
    <section aria-label="Foundation Administration" className="space-y-6">
      <p className="text-sm text-muted-foreground">Fictional client with Fablewood Community Foundation. Nothing here reaches the real backend, and nothing is sent, contracted or billed.</p>
      <div className="flex gap-2"><Button size="sm" variant={view === "staff" ? "default" : "outline"} onClick={() => setView("staff")}>Harmonious view</Button><Button size="sm" variant={view === "client" ? "default" : "outline"} onClick={() => setView("client")}>Client view</Button></div>
      {view === "client" ? <FoundationClientOnboarding /> : <FoundationWorkspace clientId={QA_FOUNDATION_CLIENT} />}
      <FoundationConfigurator clientId={QA_FOUNDATION_CLIENT} rateCents={() => null} onAdd={(l) => setAdded((a) => [...a, { label: l.label, unitCents: l.unitCents, billing: l.billingFrequency ?? "one_time" }])} onClose={() => undefined} />
      {added.length > 0 && <ul aria-label="Fictional quote lines" className="space-y-1 text-sm">{added.map((l, i) => <li key={i}>{l.label} · ${(l.unitCents / 100).toLocaleString()} · {l.billing}</li>)}</ul>}
    </section>
  );
}

/** Invented bank lines only; every save is answered by the in-memory fixture. */
function QaBankActivity({ staff }: { staff: boolean }) {
  const [view, setView] = useState<"edit" | "readOnly">("edit");
  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Fictional bank lines, vendors and investors only. Nothing is counted, paid or saved to real records.</p>
    <div className="flex gap-2" aria-label="Bank activity test view"><Button size="sm" variant={view === "edit" ? "default" : "outline"} onClick={() => setView("edit")}>Working view</Button><Button size="sm" variant={view === "readOnly" ? "default" : "outline"} onClick={() => setView("readOnly")}>Read-only view</Button></div>
    <BankTransactionsSection fundId={QA_FUND_ID} staff={staff} readOnly={view === "readOnly"} />
  </div>;
}

/** The real list is answered only by the isolated in-memory fictional statement fixture. */
function QaStatementReview({ staff }: { staff: boolean }) {
  const fundId = "11111111-1111-4111-8111-111111111111";
  const [view, setView] = useState<"review" | "readOnly">("review");
  return <div className="space-y-4">
    <div className="flex gap-2" aria-label="Statement test view"><Button size="sm" variant={view === "review" ? "default" : "outline"} onClick={() => setView("review")}>Review view</Button><Button size="sm" variant={view === "readOnly" ? "default" : "outline"} onClick={() => setView("readOnly")}>Read-only view</Button></div>
    {view === "readOnly" ? <SharedStatements fundId={fundId} /> : <StatementUpload fundId={fundId} investors={[]} canEnter={staff} />}
  </div>;
}


function QaIdentityReview() {
  const [scenario, setScenario] = useState("review");
  const rd = buildReviewDetails({
    status: scenario === "review" ? "In Review" : "Approved",
    id_verification: { status: scenario === "review" ? "In Review" : "Approved", full_name: "Casey Example", warnings: [{ short_description: "Full name mismatch with provided information", log_type: "warning" }, "Barcode not detected"] },
    liveness: { status: "Approved", score: 99.98, warnings: ["Selfie matches an approved session"] },
    face_match: { status: "Approved", score: 90, warnings: [] },
    aml: { status: "Approved", total_hits: 1, hits: [{ caption: "Fictional possible match", match_score: 100 }], warnings: [{ short_description: "Possible match recorded", log_type: "info" }] },
    email: { status: "Approved", warnings: [{ short_description: "Breached email detected", log_type: "info" }] },
    ip_analysis: { status: "Approved", warnings: ["Duplicated device fingerprint"] },
  }, "2026-12-23T17:00:00Z")!;
  return <section aria-label="Fictional identity review" className="space-y-4">
    <p className="text-sm text-muted-foreground">Fictional evidence only. No identity decisions or records are changed.</p>
    <div className="flex flex-wrap gap-2"><Button onClick={() => setScenario("review")}>ID needs review</Button><Button onClick={() => setScenario("approved")}>All checks passed</Button></div>
    <KycReviewReasons rd={rd} /><KycReviewPanel rd={rd} checkId={null} />
  </section>;
}
