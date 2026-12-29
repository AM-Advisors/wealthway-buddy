import { InvestorFundAssets } from "@/components/investor-fund-assets";
import { InvestmentPartiesCard } from "@/components/investment-parties-card";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { ConfirmYourInformation } from "@/components/confirm-your-information";
import { InvestmentOfferingDocuments } from "@/components/investment-offering-documents";
import { InvestorSignedDocuments } from "@/components/investor-signed-documents";
import { ClassAgreementsCard } from "@/components/class-agreements-card";
import { InvestorCapitalSummary } from "@/components/investor-capital-summary";
import { InvestorFinancialsPanel } from "@/components/investor-financials-panel";
import { InvestorOnboardingJourney } from "@/components/investor-onboarding-journey";
import { InvestorPerformancePanel } from "@/components/investor-performance-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { onboardingDetailFn } from "@/lib/investor-onboarding.functions";
import { investmentTabsFor, normalizeInvestmentTab } from "@/lib/investment-workspace";
import { investorClassesFn } from "@/lib/investor-signed-documents.functions";
import { LoadError } from "@/components/load-error";
import { PageLoading } from "@/components/page-loading";
import { UpdatedSignatureCard } from "@/components/updated-signature-card";

export const Route = createFileRoute("/_authenticated/investment/$onboardingId")({
  head: () => ({
    meta: [
      { title: "Your investment | Harmonious" },
      {
        name: "description",
        content:
          "One place for each investment: onboarding steps, capital, performance, reports, documents and tax.",
      },
      { property: "og:title", content: "Your investment | Harmonious" },
      { property: "og:description", content: "Your investment workspace in the Harmonious portal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { step?: string; tab?: string; sign?: string; assetQuery?: string; assetSort?: string; assetPage?: number } => ({
    ...(typeof search["assetQuery"] === "string" ? { assetQuery: search["assetQuery"].slice(0, 100) } : {}),
    ...(typeof search["assetSort"] === "string" ? { assetSort: search["assetSort"] } : {}),
    ...(typeof search["assetPage"] === "number" && Number.isFinite(search["assetPage"]) ? { assetPage: search["assetPage"] } : {}),
    ...(typeof search["sign"] === "string" ? { sign: search["sign"] as string } : {}),
    ...(typeof search["step"] === "string" ? { step: search["step"] as string } : {}),
    ...(typeof search["tab"] === "string" ? { tab: search["tab"] as string } : {}),
  }),
  // Start reading the investment while its code downloads and the sign-in checks run (same authorized read).
  loader: ({ context, params }) => {
    void context.queryClient.prefetchQuery({
      queryKey: ["onboarding", params.onboardingId],
      queryFn: () => onboardingDetailFn({ data: { onboardingId: params.onboardingId } }),
      staleTime: 15_000,
    });
  },
  component: InvestmentPage,
});

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

function InvestmentPage() {
  const { onboardingId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const requested = normalizeInvestmentTab(search.tab, search.step);
  const load = useServerFn(onboardingDetailFn);
  // Reuse the canonical authorized read used by the journey, not a separate
  // fund join whose visibility depends on legacy application/access records.
  const ctx = useQuery({
    queryKey: ["onboarding", onboardingId],
    queryFn: () => load({ data: { onboardingId } }),
  });
  const loadClasses = useServerFn(investorClassesFn);
  // Display only; a failed read simply leaves the class lines out.
  const classesQ = useQuery({ queryKey: ["investor-classes", onboardingId], queryFn: () => loadClasses({ data: { onboardingId } }), retry: false, enabled: ctx.data?.actorRole === "investor" });
  const offeringId = ctx.data?.offering?.id ?? null;
  if (ctx.isPending) return <PageLoading label="Loading your investment" />;
  if (ctx.error) return <main className="mx-auto max-w-3xl px-4 py-10"><LoadError audience="account" error={ctx.error} what="Your investment details" onRetry={() => void ctx.refetch()} /></main>;

  // Until the investment closes, show only the guided steps and documents; reports come later.
  const onboarding = !["closed", "declined", "cancelled"].includes(String(ctx.data?.stage ?? ""));
  // Before close only the steps and documents exist; any other requested tab opens the steps.
  const tab = onboarding && requested !== "documents" ? "overview" : requested;
  const classes = classesQ.data ?? [];
  // Summary figures come from the same authorized read as the steps below; nothing is recalculated here.
  const amountCents = Number(ctx.data?.acceptedAmountCents ?? ctx.data?.requestedAmountCents ?? 0);
  const receivedCents = Number(ctx.data?.fundedAmountCents ?? 0);
  const stage = String(ctx.data?.stage ?? "");
  const statusLabel = stage === "closed" ? "Completed" : stage === "declined" || stage === "cancelled" ? "Not active" : "In progress";
  const goToVerification = () => {
    void navigate({ search: (prev) => ({ ...prev, step: "verify" }) });
    document.getElementById("investment-journey")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <header className="space-y-4">
        <Link to="/home" className="text-sm text-muted-foreground underline">My investments</Link>
        <div className="rounded-xl border bg-card p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h1 className="break-words text-2xl font-semibold tracking-tight">{ctx.data?.offering?.name ?? "Your investment"}</h1>
              {ctx.data?.profileLabel ? <p className="text-base text-muted-foreground">Investing as {ctx.data.profileLabel}</p> : null}
            </div>
            <Badge variant={statusLabel === "In progress" ? "outline" : "default"} className="text-sm">{statusLabel}</Badge>
          </div>
          {amountCents ? (
            <dl className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg bg-muted/50 p-3">
                <dt className="text-sm text-muted-foreground">Investment amount</dt>
                <dd className="text-xl font-semibold tabular-nums">{usd(amountCents)}</dd>
              </div>
              <div className="rounded-lg bg-muted/50 p-3">
                <dt className="text-sm text-muted-foreground">Received by the fund</dt>
                <dd className="text-xl font-semibold tabular-nums">{usd(receivedCents)}</dd>
              </div>
            </dl>
          ) : null}
          {classes.length ? (
            <div className="mt-4">
              <h2 className="text-sm text-muted-foreground">{classes.length > 1 ? "Your classes" : "Your class"}</h2>
              <ul className="mt-1 divide-y rounded-lg border">
                {classes.map((c) => <li key={c.name} className="flex items-center justify-between gap-3 px-3 py-2 text-base"><span className="font-medium">{c.name}</span><span className="tabular-nums">{usd(c.amountCents)}</span></li>)}
              </ul>
            </div>
          ) : null}
        </div>
      </header>
      <nav className="flex flex-wrap gap-1 border-b pb-2" aria-label="Investment sections">
        {investmentTabsFor(!onboarding).map((t) => (
          <Button key={t.id} asChild size="sm" variant={t.id === tab ? "default" : "ghost"}>
            <Link to="/investment/$onboardingId" params={{ onboardingId }} search={t.id === "overview" ? {} : { tab: t.id }}>
              {t.title}
            </Link>
          </Button>
        ))}
      </nav>

      {tab === "overview" ? (
        <>
          <UpdatedSignatureCard onboardingId={onboardingId} onGoToVerification={goToVerification} />
          {ctx.data?.actorRole === "investor" ? <ClassAgreementsCard onboardingId={onboardingId} audience="investor" /> : null}
          <InvestorOnboardingJourney onboardingId={onboardingId} requestedStep={search.step} />
          {ctx.data?.executedSnapshot ? <InvestorSignedDocuments onboardingId={onboardingId} /> : null}
          <InvestmentPartiesCard onboardingId={onboardingId} />
          {search.tab === "onboarding" ? <ConfirmYourInformation onboardingId={onboardingId} /> : null}
        </>
      ) : null}
      {tab === "assets" || tab === "fundDetails" ? <InvestorFundAssets onboardingId={onboardingId} section={tab} search={{ q: search.assetQuery ?? "", sort: search.assetSort === "type" || search.assetSort === "date" ? search.assetSort : "name", page: Math.max(1, Math.min(10000, Math.floor(search.assetPage ?? 1))) }} onSearch={(next) => void navigate({ search: (prev) => ({ ...prev, assetQuery: next.q, assetSort: next.sort, assetPage: next.page }) })} /> : null}
      {tab === "money" ? (
        <>
          <InvestorCapitalSummary offeringId={offeringId} />
          <Card><CardContent className="p-4 text-base">See every step and payment in <Link to="/activity" className="underline">Activity</Link>.</CardContent></Card>
        </>
      ) : null}
      {tab === "reports" ? (
        <>
          <InvestorPerformancePanel offeringId={offeringId} embedded />
          <InvestorFinancialsPanel offeringId={offeringId} embedded />
          <Jump to="statements" label="Capital account statements and distributions" />
        </>
      ) : null}
      {tab === "documents" ? (
        <>
          {ctx.data?.actorRole === "investor" ? <ClassAgreementsCard onboardingId={onboardingId} audience="investor" /> : null}
          <InvestorSignedDocuments onboardingId={onboardingId} />
          <InvestmentOfferingDocuments onboardingId={onboardingId} />
          {onboarding ? null : <Card><CardContent className="p-4 text-base">Your K-1s and tax forms are in <Link to="/tax" className="underline">Tax</Link>.</CardContent></Card>}
        </>
      ) : null}
    </main>
  );
}

function Jump({ to, label }: { to: string; label: string }) {
  return (
    <Link to="/investor-reporting" search={{ section: to }} className="text-sm underline">
      {label}
    </Link>
  );
}
