import type { ReactNode } from "react";

import { initialsOf, stepPercent } from "@/lib/investor-display";

/** Shared look for investor screens: the same heading, facts, tabs and rows for fund managers and Harmonious. Display only. */

export function InvestorAvatar({ name, large = false }: { name: string | null | undefined; large?: boolean }) {
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-accent/25 font-heading font-semibold text-primary ${large ? "h-14 w-14 text-lg" : "h-9 w-9 text-sm"}`}
    >
      {initialsOf(name)}
    </span>
  );
}

/** Page heading used by every Investors page. */
export function InvestorsPageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-heading text-2xl font-semibold sm:text-3xl">{title}</h1>
        {description ? <p className="mt-1.5 max-w-3xl text-base text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export type InvestorFact = { label: string; value: ReactNode };

/** A row of labeled facts with thin dividers. */
export function InvestorFacts({ facts }: { facts: InvestorFact[] }) {
  if (!facts.length) return null;
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
    <dl className="-mb-px -mr-px grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]">
      {facts.map((f) => (
        <div key={f.label} className="min-w-0 border-b border-r p-3">
          <dt className="text-xs text-muted-foreground">{f.label}</dt>
          <dd className="mt-0.5 break-words text-base font-medium">{f.value}</dd>
        </div>
      ))}
    </dl>
    </div>
  );
}

/** Section tabs that show which section is open. */
export function InvestorSectionTabs<T extends string>({ tabs, value, onChange, label, sticky = false }: { tabs: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; sticky?: boolean }) {
  return (
    <nav aria-label={label} className={`flex gap-1 overflow-x-auto rounded-lg border bg-background/95 p-1 backdrop-blur ${sticky ? "sticky top-[60px] z-20" : ""}`}>
      {tabs.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => onChange(t.value)}
            className={`shrink-0 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
          >
            {t.label}
          </button>
        );
      })}
    </nav>
  );
}

/** Name with avatar and a smaller second line, used in every investor list. */
export function InvestorNameCell({ name, children, badges }: { name: string; children?: ReactNode; badges?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <InvestorAvatar name={name} />
      <div className="min-w-0">
        <p className="truncate text-base font-medium">{name}{badges}</p>
        {children}
      </div>
    </div>
  );
}

/** Thin progress bar with "Done X of Y" beside it. */
export function InvestorStepProgress({ done, total }: { done: number; total: number }) {
  const pct = stepPercent(done, total);
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <div role="progressbar" aria-label="Steps finished" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(done, total)} className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-muted-foreground">Done {done} of {total}</span>
    </div>
  );
}
