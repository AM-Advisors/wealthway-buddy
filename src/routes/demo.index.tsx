import { Link, createFileRoute } from "@tanstack/react-router";

import demoVideo from "@/assets/videos/harmonious-fund-manager-demo.mp4.asset.json";
import demoPoster from "@/assets/videos/harmonious-fund-manager-demo-poster.png.asset.json";
import demoCaptions from "@/assets/videos/harmonious-fund-manager-demo.en.vtt.asset.json";
import { DemoScreen } from "@/components/demo/demo-fund";
import { DemoVideo } from "@/components/demo/demo-video";
import { CtaLink } from "@/components/marketing/cta-link";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Button } from "@/components/ui/button";
import { appUrl } from "@/lib/app-origins";
import { DEMO_LABEL, DEMO_PAGES } from "@/lib/demo/demo-fund";
import { marketingHead } from "@/lib/marketing/seo";

export const Route = createFileRoute("/demo/")({
  head: () =>
    marketingHead({
      path: "/demo",
      title: "Harmonious Demo | See the Fund Manager Workspace",
      description:
        "Watch a 90-second demo, then click through a fictional fund to see setup, investors, documents, approvals and money in Harmonious. No sign-in needed.",
      breadcrumbs: [
        { name: "Home", path: "/" },
        { name: "Demo", path: "/demo" },
      ],
    }),
  component: DemoPage,
});

const SHOWS = [
  [
    "Set up the fund",
    "Fund details, fees and terms, and your team in one place, with setup progress always visible.",
  ],
  [
    "Onboard investors",
    "Add investors or share one link, then see exactly which step each investor is on.",
  ],
  [
    "Approve and sign",
    "Documents, investor approvals and capital calls wait in one list. One approval is enough.",
  ],
  [
    "Follow the money",
    "Bank details, money received, capital calls and distributions on one screen.",
  ],
] as const;

function DemoPage() {
  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main>
        <section className="bg-brand-gradient text-brand-white">
          <div className="mx-auto max-w-6xl px-4 py-16">
            <p className="text-sm uppercase tracking-[0.22em] text-brand-teal">Demo</p>
            <h1 className="mt-6 max-w-3xl text-4xl leading-[1.1] sm:text-5xl">
              See how a fund runs on Harmonious
            </h1>
            <p className="mt-6 max-w-2xl text-lg text-brand-white/80">
              Watch the 90-second introduction, then click through a demo fund at your own pace. No
              sign-in is needed, and everything in the demo is fictional.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg" variant="secondary">
                <Link to="/demo/fund">Try the demo fund</Link>
              </Button>
            </div>
          </div>
        </section>

        <DemoVideo src={demoVideo.url} poster={demoPoster.url} captions={demoCaptions.url} />

        <section className="mx-auto max-w-5xl px-4 py-14">
          <Link
            to="/demo/fund"
            aria-label="Try the demo fund"
            className="group block overflow-hidden rounded-2xl border bg-secondary/40 outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b bg-primary px-5 py-3 text-primary-foreground">
              <p className="min-w-0 truncate text-sm">{DEMO_LABEL}</p>
              <p className="hidden gap-4 text-sm text-primary-foreground/80 sm:flex">
                {DEMO_PAGES.map((p) => (
                  <span key={p.page}>{p.label}</span>
                ))}
              </p>
            </div>
            <div
              className="pointer-events-none max-h-[30rem] overflow-hidden p-5"
              inert
              aria-hidden
            >
              <DemoScreen page="home" />
            </div>
            <p className="border-t bg-card px-5 py-4 text-center text-lg font-medium text-primary group-hover:underline">
              Try the demo fund
            </p>
          </Link>
        </section>

        <section className="border-y bg-secondary/50">
          <div className="mx-auto max-w-6xl px-4 py-16">
            <h2 className="text-3xl leading-tight">What the demo shows</h2>
            <div className="mt-10 grid gap-6 md:grid-cols-2">
              {SHOWS.map(([title, body]) => (
                <article key={title} className="rounded-xl border bg-card p-7">
                  <h3 className="text-xl">{title}</h3>
                  <p className="mt-3 text-base text-muted-foreground">{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl">Ready to see it with your own fund?</h2>
            <p className="mt-2 text-base text-muted-foreground">
              Already a client? Sign in to open your fund.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <CtaLink cta="schedule_demo" size="lg" />
            <Button asChild size="lg" variant="outline">
              <a href={appUrl("client", "/manager-login")}>Sign in</a>
            </Button>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
