import { useEffect, useState } from "react";
import { Link, createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { ArrowRight, Clock } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { useClientWorkspace } from "@/components/client-workspace";
import { LoadError } from "@/components/load-error";
import { PartialResultsNotice } from "@/components/partial-results-notice";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAccessControlAccess } from "@/lib/access-control.functions";
import {
  RETIRED_AREA_REDIRECTS,
  allowedScreens,
  areaVisible,
  opsWorkArea,
  visibleScreens,
  type OpsCapability,
  type OpsStep,
} from "@/lib/ops-capabilities";
import { getOpsWorkQueue } from "@/lib/ops-work-queue.functions";
import { readRecent, type RecentScreen } from "@/lib/recent-screens";

export const Route = createFileRoute("/_authenticated/ops/areas/$area")({
  loader: ({ params }) => {
    if (params.area === "administration") throw redirect({ to: "/ops/dashboards/$team", params: { team: "leadership" }, replace: true });
    const moved = RETIRED_AREA_REDIRECTS[params.area];
    if (moved) throw redirect({ to: "/ops/areas/$area", params: { area: moved }, replace: true });
    const area = opsWorkArea(params.area);
    if (!area) throw notFound();
    return { areaId: area.id };
  },
  head: ({ loaderData }) => {
    const title = loaderData ? opsWorkArea(loaderData.areaId)?.title : "Work area";
    return {
      meta: [
        { title: `${title} | Harmonious Operations` },
        { name: "description", content: `What's waiting in ${title} and every screen for that process.` },
        { property: "og:title", content: `${title} | Harmonious Operations` },
        { property: "og:description", content: `What's waiting in ${title} and every screen for that process.` },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
      ],
    };
  },
  component: WorkAreaPage,
});

const STEP_ORDER: OpsStep[] = ["Start", "Prepare", "Review", "Approve", "Track", "Reference"];
const STEP_LABEL: Record<OpsStep, string> = {
  Start: "Start here",
  Prepare: "Prepare",
  Review: "Review",
  Approve: "Approve",
  Track: "Track",
  Reference: "Records & settings",
};

function waitingLabel(at?: string | null) {
  if (!at) return null;
  const days = Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000);
  if (Number.isNaN(days)) return null;
  return days <= 0 ? "Waiting since today" : `Waiting ${days} day${days === 1 ? "" : "s"}`;
}

/** Work page for one process: what's waiting, then the screens in process order. */
function WorkAreaPage() {
  const { areaId } = Route.useLoaderData();
  const area = opsWorkArea(areaId)!;
  const { session, loading } = useClientWorkspace();
  const caps = (session as { operationsCapabilities?: OpsCapability[] } | null)?.operationsCapabilities ?? [];
  const allowed = areaVisible(area, caps);
  const accessFn = useServerFn(getAccessControlAccess);
  // UX only - the server functions re-check on every call.
  const { data: acl } = useQuery({ queryKey: ["access-control-access"], queryFn: () => accessFn(), enabled: area.id === "administration" });
  const screens = visibleScreens(allowedScreens(area, caps), { accessControl: acl?.allowed === true });

  const queueFn = useServerFn(getOpsWorkQueue);
  const [view, setView] = useState<"all" | "mine" | "unassigned">("all");
  const [page, setPage] = useState(1);
  const queues = (area.queues ?? [area.id]) as any[];
  useEffect(() => { setView("all"); setPage(1); }, [areaId]);
  const queue = useQuery({
    queryKey: ["ops-work-queue", "area-page", areaId, view, page],
    queryFn: () => queueFn({ data: { page, pageSize: 8, filters: {
      areas: queues,
      ...(view === "mine" ? { scope: "mine" as const } : {}),
      ...(view === "unassigned" ? { unassigned: true } : {}),
    } } }),
    enabled: allowed,
  });
  const waiting = queue.data?.items ?? [];

  const [recent, setRecent] = useState<RecentScreen[]>([]);
  useEffect(() => setRecent(readRecent()), []);

  return (
    <div className="mx-auto w-full max-w-none space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Work area</p>
          <h1 className="font-heading text-2xl font-semibold">{area.title}</h1>
        </div>
        {allowed && area.url !== `/ops/areas/${area.id}` && (
          <Link to={area.url as never} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
            Open {area.title} list <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </header>

      {loading ? null : !allowed ? (
        <p className="text-sm text-muted-foreground">You don't have access to this work area.</p>
      ) : (
        <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                Waiting now
                {queue.data && !queue.isError && <Badge variant="secondary">{queue.data.total}</Badge>}
              </CardTitle>
              <div className="flex flex-wrap gap-2 pt-2" role="group" aria-label="Whose work">
                {([["all", "All work"], ["mine", "My work"], ["unassigned", "Needs owner"]] as const).map(([v, label]) => (
                  <Button key={v} size="sm" variant={view === v ? "default" : "outline"} onClick={() => { setView(v); setPage(1); }}>{label}</Button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              <PartialResultsNotice partial={queue.data?.partial} failedAreas={queue.data?.failedAreas} failedSources={queue.data?.failedSources} truncatedSources={queue.data?.truncatedSources} />
              {queue.isLoading ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : queue.isError ? (
                <LoadError error={queue.error} what="Work" onRetry={() => queue.refetch()} />
              ) : waiting.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {queue.data?.partial ? "Nothing found in what loaded." : view === "mine" ? "Nothing assigned to you here." : view === "unassigned" ? "Everything here has an owner." : "Nothing is waiting here right now."}
                </p>
              ) : (
                <ul className="divide-y">
                  {waiting.map((i) => {
                    const w = waitingLabel(i.at);
                    const aging = w && /\d/.test(w) && Number(w.match(/\d+/)![0]) >= 3;
                    const owner = i.assignedToName ?? (i.assignedTo ? "Assigned" : (i as any).assignable ? "Needs owner" : "No owner field");
                    return (
                      <li key={i.id}>
                        <Link to={i.destination as never} className="flex items-center justify-between gap-3 py-2 hover:text-primary">
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{i.title}</span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {[i.fundName ?? i.clientName, (i as any).nextAction ?? i.reason].filter(Boolean).join(" · ")}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {[`Owner: ${owner}`, `Action: ${i.requiredAction}`, i.dueDate ? `Due ${i.dueDate}` : null, i.blocked ? `Needs review${i.blockReason ? `: ${i.blockReason}` : ""}` : null, (i as any).followUpDate ? `Follow up ${(i as any).followUpDate}` : null].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                            {aging && <Badge variant="outline">Aging</Badge>}
                            {w}
                            <ArrowRight className="size-3.5" aria-hidden />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              {queue.data && queue.data.pages > 1 && (
                <div className="flex items-center justify-between gap-2 pt-2 text-sm">
                  <Button size="sm" variant="outline" disabled={queue.data.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</Button>
                  <span className="text-muted-foreground">Page {queue.data.page} of {queue.data.pages}</span>
                  <Button size="sm" variant="outline" disabled={queue.data.page >= queue.data.pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
                </div>
              )}
            </CardContent>
          </Card>

          {recent.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="inline-flex items-center gap-1 text-muted-foreground"><Clock className="size-3.5" aria-hidden /> Recent:</span>
              {recent.map((r) => (
                <Link key={r.url} to={r.url as never} className="rounded-full border px-2.5 py-0.5 hover:border-primary/50">{r.title}</Link>
              ))}
            </div>
          )}

          {STEP_ORDER.map((step) => {
            const items = screens.filter((s) => (s.step ?? "Reference") === step);
            if (!items.length) return null;
            return (
              <section key={step} className="space-y-2">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{STEP_LABEL[step]}</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  {items.map((s) => (
                    <Link key={s.url} to={s.url as never} className="group">
                      <Card className="h-full transition-colors group-hover:border-primary/50">
                        <CardHeader className="py-4">
                          <CardTitle className="flex items-center justify-between gap-2 text-base">
                            <span className="truncate">{s.title}</span>
                            <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                          </CardTitle>
                          <CardDescription>{s.description}</CardDescription>
                        </CardHeader>
                      </Card>
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
