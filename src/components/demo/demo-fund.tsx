/**
 * Clickable demo fund. Presentational only: it shows fictional data from
 * src/lib/demo/demo-fund.ts and never calls the server. Every action button
 * answers with the demo notice.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check, Home, Info } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CtaLink } from "@/components/marketing/cta-link";
import { cn } from "@/lib/utils";
import { DEMO_FUND, DEMO_LABEL, DEMO_NOTICE, DEMO_PAGES, demoMoney, demoStops, firstStopOn, type DemoPage } from "@/lib/demo/demo-fund";

const act = () => toast(DEMO_NOTICE);

function Spot({ id, target, children, className }: { id: string; target: string | undefined; children: ReactNode; className?: string }) {
  const on = target === id;
  return (
    <div data-demo-target={id} data-active={on ? "true" : undefined} className={cn("rounded-xl transition-shadow", on && "ring-3 ring-accent ring-offset-2 ring-offset-background", className)}>
      {children}
    </div>
  );
}

function Panel({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h3 className="min-w-0 text-lg">{title}</h3>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
    </div>
  );
}

function Steps({ done }: { done: number }) {
  return (
    <span className="flex items-center gap-1" aria-label={`${done} of 4 steps complete`}>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={cn("h-2 w-6 rounded-full", i < done ? "bg-accent" : "bg-muted")} />
      ))}
    </span>
  );
}

function Rows({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl className="divide-y">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 py-2.5 text-base">
          <dt className="min-w-0 text-muted-foreground">{k}</dt>
          <dd className="text-right font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DemoScreen({ page, target, go }: { page: DemoPage; target?: string; go?: (page: DemoPage) => void }) {
  const f = DEMO_FUND;
  const waiting = f.approvals.length;
  if (page === "home") {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:flex sm:items-center sm:justify-between">
          <h2 className="min-w-0 text-2xl">Welcome back, {f.manager.split(" ")[0]}</h2>
          <Spot id="home-add" target={target} className="flex flex-wrap gap-2 p-1">
            <Button onClick={act}>Request a fund or SPV</Button>
            <Button variant="outline" onClick={act}>Add an investor</Button>
          </Spot>
        </div>
        <Spot id="home-fund-card" target={target}>
          <Panel title={f.name} action={<Button size="sm" onClick={() => go?.("fund")}>Manage Fund</Button>}>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Investors" value={String(f.investors.length)} />
              <Stat label="Committed" value={demoMoney(f.committedCents)} />
              <Stat label="Received" value={demoMoney(f.receivedCents)} />
              <Stat label="Setup" value={`${f.setupPercent}%`} />
            </div>
            <p className="mt-4 text-base text-muted-foreground">{waiting} actions are waiting on you.</p>
          </Panel>
        </Spot>
        <Spot id="home-attention" target={target}>
          <Panel title="What needs you">
            <ul className="divide-y">
              {f.approvals.map((a) => (
                <li key={a.title} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-medium">{a.title}</p>
                    <p className="text-sm text-muted-foreground">{a.detail}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => go?.("fund-approvals")}>Open</Button>
                </li>
              ))}
            </ul>
          </Panel>
        </Spot>
      </div>
    );
  }
  if (page === "fund") {
    return (
      <div className="space-y-5">
        <Spot id="fund-progress" target={target}>
          <Panel title="Setup progress" action={<Badge variant="secondary">{f.stage}</Badge>}>
            <div className="h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Setup ${f.setupPercent}% complete`}>
              <div className="h-full rounded-full bg-accent" style={{ width: `${f.setupPercent}%` }} />
            </div>
            <p className="mt-3 text-base text-muted-foreground">{f.setupPercent}% complete. The fund has launched and is accepting investors.</p>
          </Panel>
        </Spot>
        <Panel title="Your next step" action={<Button onClick={() => go?.("fund-approvals")}>Review approvals</Button>}>
          <p className="text-base">Robin McAllister has finished verification and signed. Approve them to fund.</p>
        </Panel>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border bg-card p-5"><Stat label="Investors" value={String(f.investors.length)} /></div>
          <div className="rounded-xl border bg-card p-5"><Stat label="Committed" value={demoMoney(f.committedCents)} /></div>
          <div className="rounded-xl border bg-card p-5"><Stat label="Received" value={demoMoney(f.receivedCents)} /></div>
        </div>
      </div>
    );
  }
  if (page === "fund-settings") {
    return (
      <Spot id="fund-section:settings" target={target} className="space-y-5">
        <Panel title="Fund details" action={<Button size="sm" variant="outline" onClick={act}>Edit</Button>}><Rows rows={f.details} /></Panel>
        <Panel title="Fees and terms" action={<Badge variant="secondary">Approved by you</Badge>}><Rows rows={f.terms} /></Panel>
        <Panel title="Team" action={<Button size="sm" variant="outline" onClick={act}>Add a team member</Button>}>
          <Rows rows={f.team.map((t) => [t.name, t.role] as const)} />
        </Panel>
      </Spot>
    );
  }
  if (page === "fund-investors") {
    return (
      <div className="space-y-5">
        <Spot id="fund-section:investors" target={target}>
          <Panel
            title="Investors"
            action={<Spot id="fund-add" target={target} className="p-1"><Button size="sm" onClick={act}>Add</Button></Spot>}
          >
            <ul className="divide-y">
              {f.investors.map((i) => (
                <li key={i.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{i.name}</p>
                    <p className="text-sm text-muted-foreground">{i.type} · {i.step}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <span className="font-medium">{demoMoney(i.amountCents)}</span>
                    <Steps done={i.done} />
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        </Spot>
        <Spot id="fund-section:onboarding-link" target={target}>
          <Panel title="Onboarding link" action={<Button size="sm" variant="outline" onClick={act}>Copy link</Button>}>
            <p className="break-all rounded-md bg-muted px-3 py-2 text-sm">app.harmonious.co/join/demo-fablewood</p>
            <p className="mt-2 text-sm text-muted-foreground">Anyone who opens this link and signs in starts onboarding for this fund.</p>
          </Panel>
        </Spot>
      </div>
    );
  }
  if (page === "fund-documents") {
    return (
      <Spot id="fund-section:documents" target={target} className="space-y-5">
        <Panel title="Fund documents" action={<Button size="sm" onClick={act}>Upload or generate</Button>}>
          <ul className="divide-y">
            {f.documents.map((d) => (
              <li key={d.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
                <div className="min-w-0">
                  <p className="font-medium">{d.name}</p>
                  <p className="text-sm text-muted-foreground">{d.status}</p>
                </div>
                <Button size="sm" variant="outline" onClick={act}>Open</Button>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="How investors sign">
          <p className="text-base">Investors sign the Subscription Agreement on the platform, and you sign back once they are approved.</p>
        </Panel>
      </Spot>
    );
  }
  if (page === "fund-approvals") {
    return (
      <Spot id="fund-section:approvals" target={target}>
        <Panel title="Waiting for your decision">
          <ul className="divide-y">
            {f.approvals.map((a) => (
              <li key={a.title} className="grid grid-cols-[minmax(0,1fr)] gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="font-medium">{a.title}</p>
                  <p className="text-sm text-muted-foreground">{a.detail}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={act}>Approve</Button>
                  <Button size="sm" variant="outline" onClick={act}>Send back</Button>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted-foreground">One approval is enough. Each decision is kept in the fund's history.</p>
        </Panel>
      </Spot>
    );
  }
  return (
    <div className="space-y-5">
      <Spot id="fund-section:transactions" target={target} className="space-y-5">
        <Panel title="Bank account" action={<Badge variant="secondary">{f.bank.status}</Badge>}>
          <Rows rows={[["Bank", f.bank.name], ["Account", f.bank.account]]} />
        </Panel>
        <Panel title="Money received" action={<span className="font-semibold">{demoMoney(f.receivedCents)}</span>}>
          <ul className="divide-y">
            {f.money.map((m) => (
              <li key={m.label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-2.5">
                <span className="min-w-0"><span className="text-muted-foreground">{m.date}</span> · {m.label}</span>
                <span className="font-medium">{demoMoney(m.amountCents)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted-foreground">Nothing here sends money on its own.</p>
        </Panel>
      </Spot>
      <Spot id="fund-section:requests" target={target}>
        <Panel title="Requests" action={<Button size="sm" variant="outline" onClick={act}>New request</Button>}>
          <Rows rows={f.requests.map((r) => [r.title, r.status] as const)} />
        </Panel>
      </Spot>
    </div>
  );
}

export function DemoFund() {
  const [stops] = useState(demoStops);
  const [index, setIndex] = useState(0);
  const stop = stops[index] ?? stops[0]!;
  const last = index === stops.length - 1;
  const main = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = stop.target ? main.current?.querySelector(`[data-demo-target="${stop.target}"]`) : main.current;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  }, [stop]);

  const goPage = (page: DemoPage) => setIndex(firstStopOn(stops, page));
  const homeTarget = stop.target === "nav:/manager";

  return (
    <div className="min-h-screen bg-secondary/40 pb-56 sm:pb-44">
      <header className="sticky top-0 z-20 border-b bg-primary text-primary-foreground">
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold">{DEMO_FUND.name}</p>
            <p className="flex items-center gap-1.5 text-sm text-primary-foreground/80"><Info className="size-4 shrink-0" aria-hidden /> {DEMO_LABEL}</p>
          </div>
          <Button asChild size="sm" variant="secondary"><Link to="/demo">Leave demo</Link></Button>
        </div>
        <nav aria-label="Demo fund sections" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3 pb-2">
          {DEMO_PAGES.map((p) => {
            const active = stop.page === p.page;
            return (
              <button
                key={p.page}
                type="button"
                onClick={() => goPage(p.page)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-base outline-hidden focus-visible:ring-3 focus-visible:ring-accent",
                  active ? "bg-primary-foreground text-primary" : "text-primary-foreground/85 hover:bg-primary-foreground/10",
                  p.page === "home" && homeTarget && "ring-3 ring-accent",
                )}
              >
                {p.page === "home" && <Home className="size-4" aria-hidden />}
                {p.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main ref={main} className="mx-auto max-w-4xl scroll-mt-32 px-4 py-6">
        <DemoScreen page={stop.page} {...(stop.target ? { target: stop.target } : {})} go={goPage} />
      </main>

      <aside aria-label="Demo guide" className="fixed inset-x-0 bottom-0 z-30 border-t bg-card shadow-lg">
        <div className="mx-auto max-w-4xl px-4 py-4">
          <p className="text-sm text-muted-foreground" aria-live="polite">Step {index + 1} of {stops.length}</p>
          <h2 className="mt-1 text-xl">{stop.title}</h2>
          <p className="mt-1 text-base text-muted-foreground">{stop.body}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>
              <ArrowLeft className="size-4" aria-hidden /> Back
            </Button>
            {last ? (
              <>
                <CtaLink cta="schedule_demo" />
                <Button variant="ghost" onClick={() => setIndex(0)}><Check className="size-4" aria-hidden /> Start again</Button>
              </>
            ) : (
              <Button onClick={() => setIndex((i) => Math.min(stops.length - 1, i + 1))}>
                Next <ArrowRight className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
