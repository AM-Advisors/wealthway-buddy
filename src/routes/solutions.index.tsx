import { Link, createFileRoute } from "@tanstack/react-router";
import { MarketingShell } from "@/components/marketing/MarketingShell";
import { CtaLink } from "@/components/marketing/cta-link";
import { marketingHead } from "@/lib/marketing/seo";

const DESCRIPTION =
  "Find the right Harmonious services for fund managers, founders, law firms and family offices: administration, investor onboarding and cap table records.";
export const Route = createFileRoute("/solutions/")({
  head: () =>
    marketingHead({
      path: "/solutions",
      title: "Solutions for funds, founders and partners | Harmonious",
      description: DESCRIPTION,
      breadcrumbs: [
        { name: "Home", path: "/" },
        { name: "Solutions", path: "/solutions" },
      ],
      extraSchema: [
        { "@type": "CollectionPage", name: "Harmonious solutions", description: DESCRIPTION },
      ],
    }),
  component: SolutionsPage,
});
const AUDIENCES = [
  {
    who: "Fund managers",
    title: "Run your fund from one connected workspace",
    body: "Bring setup, investor records, documents and capital activity together. Choose self-service or the administration support your fund needs. Track what is waiting on you without working across disconnected spreadsheets.",
    to: "/fund-administration",
    label: "Explore fund administration",
    other: "/spvs",
    otherLabel: "Planning an SPV?",
  },
  {
    who: "Founders and companies",
    title: "Keep a clear ownership record",
    body: "Connect share classes, securities and holder records. Bring an existing export across, review differences before accepting the import and keep corrections as history. Give holders access to the records they are entitled to see.",
    to: "/cap-table-management",
    label: "Explore cap table management",
    other: "/resources/pe-software-buyers-guide",
    otherLabel: "Compare software options",
  },
  {
    who: "Law firms and professional partners",
    title: "Work from the fund’s retained documents",
    body: "Keep offering materials, reviewed versions and signed copies connected to the fund. Fund teams control access to their documents. Reviewers and advisers work within their assigned permissions, while contractual signatures and required approvals stay separate.",
    to: "/platform",
    label: "Explore the platform",
    other: "/data-security",
    otherLabel: "Review security and privacy",
  },
  {
    who: "Family offices",
    title: "Bring multi-fund reporting into focus",
    body: "Explore a fund-of-funds operating model with linked capital records, underlying investments and tax coordination. Discuss your structure, reporting needs and source records with the team before selecting a service package.",
    to: "/solutions/fund-of-funds",
    label: "Read the Fund of Funds guide",
    other: "/pricing",
    otherLabel: "Review service options",
  },
] as const;
function SolutionsPage() {
  return (
    <MarketingShell>
      <section className="bg-brand-gradient text-brand-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:py-20">
          <p className="text-sm uppercase tracking-widest text-brand-teal">Who we help</p>
          <h1 className="mt-4 max-w-3xl text-4xl leading-tight sm:text-5xl">
            The right fit for your team
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-brand-white/85">{DESCRIPTION}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <CtaLink cta="schedule_demo" variant="secondary" size="lg" />
            <CtaLink
              cta="start_fund"
              variant="outline"
              size="lg"
              className="border-brand-white/40 bg-transparent text-brand-white hover:bg-brand-white/10"
            />
          </div>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 py-16">
        <div className="grid gap-6 md:grid-cols-2">
          {AUDIENCES.map((a) => (
            <article
              key={a.who}
              className="flex min-w-0 flex-col rounded-xl border bg-card p-6 sm:p-8"
            >
              <p className="text-sm font-medium text-muted-foreground">{a.who}</p>
              <h2 className="mt-3 text-2xl">{a.title}</h2>
              <p className="mt-4 flex-1 text-base leading-relaxed text-muted-foreground">
                {a.body}
              </p>
              <Link
                to={a.to}
                className="mt-6 py-2 font-medium text-primary underline underline-offset-4"
              >
                {a.label}
              </Link>
              <Link
                to={a.other}
                className="py-2 text-sm text-muted-foreground underline underline-offset-4"
              >
                {a.otherLabel}
              </Link>
            </article>
          ))}
        </div>
        <div className="mt-12 rounded-xl bg-secondary/40 p-8">
          <h2 className="text-2xl">Not sure which service fits?</h2>
          <p className="mt-3 max-w-2xl text-base text-muted-foreground">
            Tell us about your structure and current workflow. We will walk through the platform and
            explain the available services without changing your fund records.
          </p>
          <div className="mt-6">
            <CtaLink cta="schedule_demo" />
          </div>
        </div>
      </section>
    </MarketingShell>
  );
}
