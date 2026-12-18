import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { useApprovalsInbox } from "@/components/approvals-inbox-banner";
import { LoadError } from "@/components/load-error";
import { PartialResultsNotice } from "@/components/partial-results-notice";
import { ANY_OWNER, ownerFilterMatches, useOpsWorkOwners, WorkOwnerFilter, WorkOwnerSelect } from "@/components/work-owner";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { APPROVAL_CATEGORY_LABELS, approvalCategory, matchesSearch, type ApprovalCategory } from "@/lib/approvals-inbox";

export const Route = createFileRoute("/_authenticated/ops/approvals")({
  head: () => ({
    meta: [
      { title: "Approvals inbox | Harmonious Operations" },
      { name: "description", content: "Live reviews and approvals waiting on Harmonious, with clear owners and direct links." },
      { property: "og:title", content: "Approvals inbox | Harmonious Operations" },
      { property: "og:description", content: "Live Harmonious reviews and approvals in one owner-aware list." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ApprovalsInbox,
});

function ApprovalsInbox() {
  const q = useApprovalsInbox();
  const ownersQuery = useOpsWorkOwners();
  const [search, setSearch] = useState("");
  const [stalledOnly, setStalledOnly] = useState(false);
  const [category, setCategory] = useState<ApprovalCategory | "all">("all");
  const [owner, setOwner] = useState(ANY_OWNER);
  const items = q.data?.items ?? [];
  const owners = ownersQuery.data ?? [];
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of items) { const k = approvalCategory(i.source); c[k] = (c[k] ?? 0) + 1; }
    return c;
  }, [items]);
  const shown = useMemo(() => items.filter((i) =>
    matchesSearch(i, search)
    && (!stalledOnly || i.stalled)
    && (category === "all" || approvalCategory(i.source) === category)
    && ownerFilterMatches(i, owner, q.data?.viewerId)
  ), [items, search, stalledOnly, category, owner, q.data?.viewerId]);
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; rows: typeof shown }>();
    for (const i of shown) {
      const key = i.fundId ? `fund:${i.fundId}` : i.clientId ? `client:${i.clientId}` : "other";
      const name = i.fundName ?? i.clientName ?? "Not tied to a fund";
      const current = m.get(key) ?? { name, rows: [] };
      current.rows.push(i);
      m.set(key, current);
    }
    return [...m.values()];
  }, [shown]);

  return (
    <div className="mx-auto w-full max-w-none space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold">Approvals inbox</h1>
        <p className="text-base text-muted-foreground">Only live reviews and approvals appear here. Open the record to act, or assign investor work to its owner.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search approvals" className="h-11 pl-9 text-base" placeholder="Search fund, investor, owner or item" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <WorkOwnerFilter value={owner} onChange={setOwner} owners={owners} viewerId={q.data?.viewerId} />
        <button type="button" onClick={() => setStalledOnly((v) => !v)} className={`h-11 rounded-md border px-4 text-sm ${stalledOnly ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>
          Waiting 3+ days ({q.data?.stalled ?? 0})
        </button>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Kind of review">
        {(["all", "investor", "documents", "fund", "other"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={category === k} onClick={() => setCategory(k)}
            className={`h-11 rounded-full border px-4 text-sm font-medium ${category === k ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>
            {k === "all" ? "All" : APPROVAL_CATEGORY_LABELS[k]} ({k === "all" ? items.length : (counts[k] ?? 0)})
          </button>
        ))}
      </div>
      <PartialResultsNotice partial={q.data?.partial} failedAreas={q.data?.failedAreas} failedSources={q.data?.failedSources} truncatedSources={q.data?.truncatedSources} total={q.data?.total} shown={q.data?.shown} noun="approvals" />
      {q.isLoading ? <p className="text-muted-foreground">Loading…</p> :
       q.error ? <LoadError error={q.error} what="Approvals" onRetry={() => q.refetch()} /> :
       shown.length === 0 ? <Card><CardContent className="py-8 text-center text-base text-muted-foreground">{items.length ? "Nothing matches these filters." : q.data?.partial ? "No approvals found in what loaded." : "Nothing is waiting for approval."}</CardContent></Card> :
       groups.map((group) => (
        <section key={group.name} className="space-y-2">
          <h2 className="text-base font-semibold">{group.name} <span className="font-normal text-muted-foreground">({group.rows.length})</span></h2>
          <Card><CardContent className="divide-y p-0">
            {group.rows.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-4">
                <Link to={i.destination as never} className="flex min-w-0 flex-1 flex-wrap items-center gap-3 rounded-md hover:text-primary">
                  <Badge variant={i.requiredAction === "approve" ? "default" : "secondary"}>{i.requiredAction === "approve" ? "Approve" : "Review"}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-medium">{i.title}</p>
                    <p className="text-sm text-muted-foreground">{[i.investorName, i.reason, i.assignedToName ? `Owner: ${i.assignedToName}` : "No owner yet"].filter(Boolean).join(" · ")}</p>
                  </div>
                  <span className="text-sm font-medium text-primary">{i.requiredAction === "approve" ? "Open to approve →" : "Open to review →"}</span>
                  {i.stalled ? <Badge variant="destructive">Waiting {i.days} days</Badge> : <span className="text-sm text-muted-foreground">{i.days === 0 ? "Today" : `${i.days}d`}</span>}
                </Link>
                <WorkOwnerSelect item={i} owners={owners} />
              </div>
            ))}
          </CardContent></Card>
        </section>
      ))}
    </div>
  );
}
