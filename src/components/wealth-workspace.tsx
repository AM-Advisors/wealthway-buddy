import { Suspense, useState } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Link } from '@tanstack/react-router';
import { getWealthServices } from '@/lib/wealth-services.functions';
import { ReportCardsWorkspace } from '@/components/report-cards-workspace';
import { PersonalAccountFeeds } from '@/components/personal-account-feeds';
import { WealthDashboard } from '@/components/wealth-dashboard';
import { WealthPortfolio } from '@/components/wealth-portfolio';
import { WhatIOwn } from '@/components/what-i-own';
import { FamilyPortfolio } from '@/components/family-portfolio';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

const MORE = [
  { key: 'details', label: 'Ownership, returns and reports' },
  { key: 'cash', label: 'Money in and out' },
  { key: 'accounts', label: 'Linked accounts' },
  { key: 'report-cards', label: 'Report Cards' },
] as const;
type MoreKey = (typeof MORE)[number]['key'];

/** The person's private page: one "What I own" view first, deeper tools below on request. */
export function WealthWorkspace() {
  const load = useServerFn(getWealthServices);
  const { data } = useSuspenseQuery({ queryKey: ['wealth-services'], queryFn: () => load() });
  const [more, setMore] = useState<MoreKey | null>(null);
  return <main className="mx-auto max-w-5xl space-y-8 px-4 py-8">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-3xl">What I own</h1><p className="text-lg text-muted-foreground">Everything you own, owe and have committed, in one place.</p></div><Badge variant="outline">Private to you</Badge></header>
    <Suspense fallback={<p className="py-10 text-lg text-muted-foreground">Loading what you own…</p>}><WhatIOwn /></Suspense>
    <Suspense fallback={<p className="py-6 text-muted-foreground">Loading your family…</p>}><FamilyPortfolio /></Suspense>
    <section aria-label="More detail" className="space-y-4 border-t pt-6">
      <h2 className="text-xl font-semibold">More detail</h2>
      <div className="flex flex-wrap gap-2">{MORE.map(m => <Button key={m.key} variant={more === m.key ? 'default' : 'outline'} aria-pressed={more === m.key} onClick={() => setMore(more === m.key ? null : m.key)}>{m.label}</Button>)}<Button asChild variant="ghost"><Link to="/wealth/services">Service preferences</Link></Button></div>
      {more === 'details' ? <Suspense fallback={<p className="py-8 text-muted-foreground">Loading portfolio…</p>}><WealthPortfolio /></Suspense> : null}
      {more === 'cash' ? <Suspense fallback={<p className="py-8 text-muted-foreground">Loading money in and out…</p>}><WealthDashboard history={data.history} onAddHolding={() => {}} cashOnly /></Suspense> : null}
      {more === 'accounts' ? <PersonalAccountFeeds /> : null}
      {more === 'report-cards' ? <Suspense fallback={<p className="py-8 text-muted-foreground">Loading Report Cards…</p>}><ReportCardsWorkspace kind="investor" /></Suspense> : null}
    </section>
  </main>;
}
