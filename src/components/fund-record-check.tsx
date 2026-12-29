import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fundRecordCheckFn, refreshFundTodoListsFn } from "@/lib/fund-record-check.functions";
import { recordCheckCsv } from "@/lib/fund-record-check-model";

const usd = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-US")}`;

/** Harmonious only. Compares what is recorded for every investor in the fund. Reading changes nothing. */
export function FundRecordCheck({ fundId }: { fundId: string }) {
  const load = useServerFn(fundRecordCheckFn);
  const refresh = useServerFn(refreshFundTodoListsFn);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["fund-record-check", fundId], queryFn: () => load({ data: { fundId } }), enabled: open, retry: false });

  async function refreshLists() {
    setRefreshing("Refreshing to-do lists");
    try {
      let done = 0;
      for (let pass = 0; pass < 60; pass++) {
        const r = await refresh({ data: { fundId } });
        done += r.refreshed;
        if (!r.remaining || !r.refreshed) break;
        setRefreshing(`Refreshing to-do lists, ${r.remaining} left`);
      }
      toast.success(done ? `Refreshed ${done} to-do list${done === 1 ? "" : "s"}. No emails were sent.` : "Every to-do list is already up to date.");
      await qc.invalidateQueries({ queryKey: ["fund-record-check", fundId] });
    } catch (e) { toast.error((e as Error).message); } finally { setRefreshing(null); }
  }

  function download() {
    if (!q.data) return;
    const url = URL.createObjectURL(new Blob([recordCheckCsv(q.data.groups)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "fund-record-check.csv"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // A refused read never leaves an earlier viewer's results on screen.
  const d = q.isError ? undefined : q.data;
  const misaligned = d?.groups.filter((g) => g.kind === "misaligned") ?? [];
  const missing = d?.groups.filter((g) => g.kind === "missing") ?? [];
  const stale = d?.groups.find((g) => g.key === "todo_stale")?.items.length ?? 0;
  return (
    <Card data-staff-only>
      <CardHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 space-y-0">
        <div className="min-w-0 space-y-1">
          <CardTitle className="text-lg">Record check <Badge variant="outline" className="ml-2 align-middle">Harmonious only</Badge></CardTitle>
          <p className="text-sm text-muted-foreground">Compares the step shown, money received, bank lines, identity, investor type and the current distribution for every investor. Looking changes nothing.</p>
        </div>
        <Button variant={open ? "ghost" : "default"} onClick={() => setOpen(!open)}>{open ? "Close" : "Run check"}</Button>
      </CardHeader>
      {open ? (
        <CardContent className="space-y-5">
          {q.isLoading ? <p className="text-base text-muted-foreground">Checking every investor…</p> : null}
          {q.isError ? <p className="text-base text-destructive">{(q.error as Error).message}</p> : null}
          {d ? (
            <>
              <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {[
                  ["Investments", String(d.summary.investments)],
                  ["Money received", `${usd(d.summary.fundedCents)} · ${d.summary.funded} investors`],
                  ["Records that disagree", String(d.summary.withFindings)],
                  ["Nothing left to do", String(d.summary.nothingLeft)],
                ].map(([k, v]) => <div key={k} className="rounded-md border p-3"><dt className="text-sm text-muted-foreground">{k}</dt><dd className="text-lg font-semibold">{v}</dd></div>)}
              </dl>
              {d.distribution && d.summary.distributionBasisCents !== null ? (
                <p className={`rounded-md border p-3 text-base ${d.summary.distributionBasisCents === d.summary.fundedCents ? "" : "border-destructive/50 bg-destructive/5"}`}>
                  {d.distribution.title} (version {d.distribution.version}) pays {usd(d.distribution.grossCents)} to {d.distribution.lines} investors on a basis of {usd(d.summary.distributionBasisCents)}.{" "}
                  {d.summary.distributionBasisCents === d.summary.fundedCents ? "This matches money received." : `Money received is ${usd(d.summary.fundedCents)}, a difference of ${usd(Math.abs(d.summary.distributionBasisCents - d.summary.fundedCents))}.`}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={q.isFetching || !!refreshing} onClick={() => q.refetch()}>Run again</Button>
                {stale ? <Button variant="outline" disabled={!!refreshing} onClick={refreshLists}>{refreshing ?? `Refresh ${stale} to-do list${stale === 1 ? "" : "s"}`}</Button> : null}
                <Button variant="outline" disabled={!d.groups.length} onClick={download}>Download list</Button>
              </div>
              {[["What disagrees", misaligned], ["What is missing", missing]].map(([title, list]) => (list as typeof misaligned).length ? (
                <section key={title as string} aria-label={title as string} className="space-y-2">
                  <h3 className="text-base font-semibold">{title as string}</h3>
                  <ul className="divide-y rounded-md border">{(list as typeof misaligned).map((g) => (
                    <li key={g.key} className="p-3">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                        <div className="min-w-0"><p className="text-base font-medium">{g.title} ({g.items.length})</p><p className="text-sm text-muted-foreground">{g.explain}</p></div>
                        <Button size="sm" variant="outline" aria-expanded={openGroup === g.key} onClick={() => setOpenGroup(openGroup === g.key ? null : g.key)}>{openGroup === g.key ? "Hide" : "Show"}</Button>
                      </div>
                      {openGroup === g.key ? (
                        <ul className="mt-3 space-y-2">{g.items.map((i, n) => (
                          <li key={`${i.onboardingId}-${n}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-md bg-muted/40 p-2">
                            <div className="min-w-0"><p className="text-base break-words">{i.name}</p><p className="text-sm text-muted-foreground break-words">{i.detail}</p></div>
                            <Link className="shrink-0 text-sm text-primary underline" to="/ops/fund/$fundId/investor/$onboardingId" params={{ fundId, onboardingId: i.onboardingId }} search={{}}>Open</Link>
                          </li>))}</ul>
                      ) : null}
                    </li>))}</ul>
                </section>
              ) : null)}
              {!d.groups.length ? <p className="text-base">Every record agrees.</p> : null}
              {d.openItems.length ? (
                <section aria-label="Still open" className="space-y-2">
                  <h3 className="text-base font-semibold">Still open across investors</h3>
                  <ul className="flex flex-wrap gap-2">{d.openItems.map((o) => <li key={o.label}><Badge variant="secondary" className="text-sm">{o.label}: {o.count}</Badge></li>)}</ul>
                </section>
              ) : null}
            </>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}
