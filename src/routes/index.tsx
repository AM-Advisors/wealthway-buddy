import { createFileRoute, Link } from "@tanstack/react-router";
import { marketingHead } from "@/lib/marketing/seo";

import heroImage from "@/assets/harmonious-fund-demo.png.asset.json";
import { CtaLink } from "@/components/marketing/cta-link";
import { MetricStrip } from "@/components/marketing/marketing-blocks";

import { OfferingSection } from "@/components/marketing/offering-section";

import { Button } from "@/components/ui/button";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";


export const Route = createFileRoute("/")({
  head: () =>
    marketingHead({
      path: "/",
      title: "Fund Administration, SPVs & Cap Table Management | Harmonious",
      description: "Fund and SPV administration, investor onboarding, cap tables and reporting, connected in one Harmonious workspace for fund managers and founders.",
      
      
    }),
  component: Index,
});

const PILLARS = [
  {
    title: "Form the entity",
    body: "Streamlined SPV and fund entity formation, with the operating agreement, subscription documents and offering memorandum prepared alongside it.",
    to: "/spvs",
    cta: "Harmonized SPV",
  },
  {
    title: "Onboard the investors",
    body: "Identity verification, AML screening, accreditation under Rule 506(b) or 506(c), document e-signature and investor funding workflows, in one guided flow.",
    to: "/platform",
    cta: "See the platform",
  },
  {
    title: "Administer the fund",
    body: "Capital accounts and statements, wire instructions, closes, Form D and Blue Sky filings and tax, with every deadline tracked.",
    to: "/fund-administration",
    cta: "Fund administration",
  },
] as const;

const STEPS = [
  ["01", "About You", "Choose your investing profile and provide the personal or entity details that apply to you."],
  ["02", "Verification", "Complete identity, screening and any accreditation requirements for your investment."],
  ["03", "Sign", "Review the offering materials and sign the documents required for your investment."],
  ["04", "Fund", "Use the fund's approved capital instructions; receipt is confirmed after funds are matched and reconciled."],
] as const;

function Index() {


  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />

      <main>
        {/* Hero */}
        <section className="bg-brand-gradient text-brand-white">
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:py-20">
            <div>
              <p className="text-sm uppercase tracking-[0.22em] text-brand-teal">
                Harmonious Capital Administration
              </p>
              <h1 className="mt-6 text-4xl leading-[1.1] sm:text-5xl lg:text-6xl">
                Your funds on easy mode</h1>
              <p className="mt-6 max-w-lg text-lg text-brand-white/80">
                From your first investor to your final close, keep fund setup, onboarding,
                documents and capital activity connected. Run it yourself or choose the
                administration support that fits your fund.
              </p>
              <div className="mt-10 flex flex-wrap gap-3">
                <CtaLink cta="schedule_demo" size="lg" variant="secondary" />
                <CtaLink cta="start_fund" size="lg" variant="outline" className="border-brand-white/40 bg-transparent text-brand-white hover:bg-brand-white/10 hover:text-brand-white" />

              </div>
              <ul className="mt-10 flex flex-wrap gap-x-8 gap-y-2 text-sm text-brand-white/80">
                <li>Rapid entity formation</li>
                <li>Streamlined onboarding &amp; compliance</li>
                <li>Investor-ready from day one</li>
              </ul>
            </div>

            <img
              src={heroImage.url}
              alt="Illustrative demo: Sample Growth Fund with commitments, received capital, next steps and investor progress. All figures are fictional."
              width={1472}
              height={1104}
              fetchPriority="high"
              className="w-full rounded-2xl border border-primary-foreground/15 shadow-2xl"
            />
          </div>
        </section>

        <div className="mx-auto max-w-6xl px-4"><MetricStrip className="py-8" /></div>

        {/* Pillars */}
        <section className="mx-auto max-w-6xl px-4 py-20">
          <h2 className="max-w-2xl text-3xl leading-tight sm:text-4xl">
            One platform from formation to final close</h2>
          <p className="mt-4 max-w-2xl text-muted-foreground">
            Sponsors, fund managers and their investors work in the same place, on the same
            record, with every action timestamped.
          </p>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {PILLARS.map((p) => (
              <article
                key={p.title}
                className="flex flex-col rounded-xl border bg-card p-7 transition-shadow hover:shadow-lg"
              >
                <h3 className="text-xl">{p.title}</h3>
                <p className="mt-3 flex-1 text-sm text-muted-foreground">{p.body}</p>
                <Link
                  to={p.to}
                  className="mt-6 text-sm font-medium text-foreground underline-offset-4 hover:underline"
                >
                  {p.cta} →
                </Link>
              </article>
            ))}
          </div>
        </section>

        <OfferingSection />

        {/* CapTable */}
        <section className="border-t bg-card">
          <div className="mx-auto max-w-6xl px-4 py-20">
            <p className="text-sm uppercase tracking-[0.22em] text-muted-foreground">
              Harmonious CapTable
            </p>
            <h2 className="mt-4 max-w-2xl text-3xl leading-tight sm:text-4xl">
              Know exactly who owns your company</h2>
            <p className="mt-4 max-w-2xl text-muted-foreground">
              Control how your private shares move. Verify ownership, document exposure and maintain
              the record. Already on Carta or Pulley? Your history comes with you. Export the file,
              we recognize the format, and you approve every row before it is recorded.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild>
                <Link to="/cap-table-management" search={{ move: "carta" }}>
                  Move from Carta
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/cap-table-management" search={{ move: "pulley" }}>
                  Move from Pulley
                </Link>
              </Button>
              <Link
                to="/cap-table-management"
                className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
              >
                See Harmonious CapTable →
              </Link>
            </div>
          </div>
        </section>

        {/* Investor journey */}
        <section className="border-y bg-secondary/50">
          <div className="mx-auto max-w-6xl px-4 py-20">
            <p className="text-sm uppercase tracking-[0.22em] text-muted-foreground">
              The investor journey
            </p>
            <h2 className="mt-4 max-w-2xl text-3xl leading-tight sm:text-4xl">
              Four steps, one guided flow</h2>
            <ol className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(([num, title, body]) => (
                <li key={num} className="border-t border-foreground/15 pt-4">
                  <span className="font-mono text-sm text-accent-foreground/70">{num}</span>
                  <h3 className="mt-1 text-lg">{title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Trust */}
        <section className="mx-auto max-w-6xl px-4 py-20">
          <div className="grid gap-10 lg:grid-cols-2">
            <div>
              <h2 className="text-3xl leading-tight sm:text-4xl">
                Built on trust, integrity and a complete record</h2>
              <p className="mt-4 text-muted-foreground">
                Our mission is to foster financial prosperity and harmony for our clients:
                optimizing their resources, protecting their assets and helping them reach
                long-term goals through a seamless, secure experience.
              </p>
              <Button asChild className="mt-8" variant="outline">
                <Link to="/about">More about Harmonious</Link>
              </Button>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2">
              {[
                ["Encrypted document vault", "Offering materials and signed copies stored privately and filed automatically."],
                ["Access by invitation", "Investors see only the funds and documents they were granted."],
                ["Every action recorded", "Views, signatures, wires and approvals carry a timestamp and an owner."],
                ["Live capital picture", "Committed, in-transit and received capital update as money moves."],
              ].map(([title, body]) => (
                <li key={title} className="rounded-xl border bg-card p-5">
                  <h3 className="text-base">{title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* CTA */}
        <section className="bg-brand-deep-navy text-brand-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-3xl">Ready to simplify your fund operations?</h2>
              <p className="mt-2 text-brand-white/80">
                See how Harmonious fits your fund, or get started on your own.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button asChild size="lg" variant="secondary">
                <Link to="/contactus" search={{ cta: "schedule_demo", intent: "other" }}>Schedule a Demo</Link>
              </Button>
              <CtaLink cta="start_fund" size="lg" variant="outline" className="border-brand-white/40 bg-transparent text-brand-white hover:bg-brand-white/10 hover:text-brand-white" />
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
