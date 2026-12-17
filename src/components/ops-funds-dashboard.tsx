import { LoadError } from "@/components/load-error";
import { setupDisplay } from "@/lib/fund-launch-summary";
import { setFundDemoFn } from "@/lib/staff-funds.functions";
import { DeleteFundDialog } from "@/components/delete-fund-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MoreHorizontal, Search } from "lucide-react";
import { toast } from "sonner";
import { opsFundsDashboardFn } from "@/lib/ops-funds.functions";
import { getFundLinkFn } from "@/lib/fund-onboarding-link.functions";
import { attentionLines, matchesFilter, type FundFilter } from "@/lib/ops-funds-model";
import { copyText } from "@/components/fund-onboarding-link";
import { ViewAsPicker } from "@/components/view-as";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

const FILTERS: [FundFilter, string][] = [["all", "All"], ["active", "Active"], ["onboarding", "Onboarding"], ["needs_harmonious", "Needs Harmonious"], ["blocked", "With blockers"], ["ready", "Ready to Close"], ["closing_soon", "Closing in 30 days"], ["agreement_follow_up", "Agreement Follow-Up"]];
const fmt = (d: string | null) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "-");

function RowActions({ f, canDelete }: { f: any; canDelete?: boolean }) {
  const load = useServerFn(getFundLinkFn);
  const setDemo = useServerFn(setFundDemoFn);
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["ops-funds-dashboard"] });
  const toggleDemo = async () => {
    const reason = window.prompt(f.isDemo ? "Why is this a real fund again?" : "Why is this a demo fund?");
    if (!reason || reason.trim().length < 3) return;
    try { await setDemo({ data: { fundId: f.id, isDemo: !f.isDemo, reason } }); toast.success(f.isDemo ? "Now shown as a real fund" : "Marked as demo fund"); refresh(); }
    catch (e) { toast.error((e as Error).message); }
  };
  const copy = async () => {
    try { const d = await load({ data: { offeringId: f.id } }); if (d.url) await copyText(d.url, "Onboarding link copied"); else toast.message("No active onboarding link. Open the fund's Onboarding Link tab to set one up."); }
    catch (e) { toast.error((e as Error).message); }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label={`Actions for ${f.name}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild><Link to="/ops/fund/$fundId" params={{ fundId: f.id }} search={{ tab: undefined }}>Open fund</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link to="/ops/fund/$fundId" params={{ fundId: f.id }} search={{ tab: undefined }}>Setup checklist</Link></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link to="/manager/fund/$fundId/investors" params={{ fundId: f.id }} search={{ add: "existing" } as never}>Add investor</Link></DropdownMenuItem>
        <DropdownMenuItem onClick={copy}>Copy Investor Onboarding Link</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={toggleDemo}>{f.isDemo ? "Unmark demo fund" : "Mark as demo fund"}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Operations → Funds: which funds need attention, and what's next. */
/** `onSettled` fires once the table has loaded or failed, so lower sections can start after it instead of competing with it. */
export function OpsFundsDashboard({ initialFilter, onSettled }: { initialFilter?: FundFilter | undefined; onSettled?: (() => void) | undefined } = {}) {
  const load = useServerFn(opsFundsDashboardFn);
  const q = useQuery({ queryKey: ["ops-funds-dashboard"], queryFn: () => load(), retry: false, staleTime: 60_000, gcTime: 30 * 60_000, refetchOnWindowFocus: false });
  const settled = !q.isPending;
  useEffect(() => { if (settled) onSettled?.(); }, [settled, onSettled]);
  const [filter, setFilter] = useState<FundFilter>(initialFilter ?? "all");
  const [term, setTerm] = useState("");
  const [client, setClient] = useState("any");
  const [owner, setOwner] = useState("any");
  const [manager, setManager] = useState("any");
  const [showDemo, setShowDemo] = useState(false);
  const qc = useQueryClient();
  const rows = ((q.data as any)?.rows ?? []) as any[];
  const opts = useMemo(() => {
    const c = new Map<string, string>(), o = new Map<string, string>(), m = new Map<string, string>();
    for (const r of rows) { if (r.clientId) c.set(r.clientId, r.clientName ?? "Client"); if (r.owner) o.set(r.owner.id, r.owner.name); for (const x of r.managers) m.set(x.id, x.name); }
    const sort = (x: Map<string, string>) => [...x.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    return { clients: sort(c), owners: sort(o), managers: sort(m) };
  }, [rows]);
  if (q.isPending) return (
    <div className="mx-auto max-w-none space-y-6 px-4 py-6 sm:px-6" aria-busy="true">
      <div><h1 className="font-heading text-2xl font-semibold">Funds</h1><p className="text-sm text-muted-foreground">Loading funds…</p></div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      <div className="space-y-2">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-14 rounded-lg" />)}</div>
    </div>
  );
  if (q.isError) { console.error("ops funds dashboard failed", q.error); return <LoadError error={q.error} what="Funds" onRetry={() => q.refetch()} />; }
  const t = (q.data as any).totals;
  const shown = rows
    .filter((r) => showDemo || !r.isDemo)
    .filter((r) => matchesFilter(r, filter))
    .filter((r) => !term || r.name.toLowerCase().includes(term.toLowerCase()))
    .filter((r) => client === "any" || r.clientId === client)
    .filter((r) => owner === "any" || r.owner?.id === owner)
    .filter((r) => manager === "any" || r.managers.some((m: any) => m.id === manager))
    .sort((a, b) => (b.metrics.blocked + b.metrics.needsHarmonious) - (a.metrics.blocked + a.metrics.needsHarmonious));
  const metric: [string, number, boolean, FundFilter][] = [["Active Funds", t.activeFunds, false, "active"], ["Funds Onboarding", t.onboarding, false, "onboarding"], ["Funds Ready to Close", t.ready, false, "ready"], ["Funds Needing Harmonious", t.needsHarmonious, false, "needs_harmonious"], ["Funds with Blockers", t.blocked, true, "blocked"]];
  return (
    <div className="mx-auto max-w-none space-y-6 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold">Funds</h1>
          <p className="text-sm text-muted-foreground">Every fund in one place — setup progress, investors and the next step.</p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={showDemo} onCheckedChange={(v) => setShowDemo(!!v)} />Show demo funds ({rows.filter((r) => r.isDemo).length})</label>
          <Button asChild size="sm"><Link to="/ops/fund-setup/new">Add Fund or SPV</Link></Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-5">
        {metric.map(([l, v, warn, fk]) => (
          <button type="button" key={l} onClick={() => setFilter(filter === fk ? "all" : fk)} aria-pressed={filter === fk} className={cn("bg-card p-4 text-left transition-colors hover:bg-muted/50 last:col-span-2 sm:last:col-span-1", filter === fk && "bg-muted")}><p className="text-xs uppercase tracking-wide text-muted-foreground">{l}</p><p className={cn("font-heading text-2xl font-semibold", warn && v ? "text-destructive" : "")}>{v}</p></button>
        ))}
      </div>
      {(() => {
        const list = rows.filter((r: any) => !r.isDemo && r.receivedUnrecorded > 0);
        if (!list.length) return null;
        return (
          <section className="rounded-xl border bg-card p-4">
            <h2 className="font-heading text-base font-semibold">Received, amount not recorded</h2>
            <p className="text-sm text-muted-foreground">These investors are marked as having sent money, but no received amount is recorded, so they don't count as funded. Record each amount through the fund's funding review.</p>
            <ul className="mt-3 divide-y text-sm">
              {list.map((r: any) => (
                <li key={r.id} className="flex items-center justify-between gap-3 py-2">
                  <Link to="/ops/fund/$fundId" params={{ fundId: r.id }} search={{ tab: "investors" }} className="min-w-0 truncate font-medium hover:underline">{r.name}</Link>
                  <span className="shrink-0 text-muted-foreground">{r.receivedUnrecorded} investor{r.receivedUnrecorded === 1 ? "" : "s"}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })()}
      <div className="space-y-3">
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {FILTERS.map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFilter(k)} className={cn("whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium", filter === k ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{l}</button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          <div className="relative"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search fund" className="h-9 pl-8" /></div>
          {([["Client", client, setClient, opts.clients], ["Harmonious owner", owner, setOwner, opts.owners], ["Fund manager", manager, setManager, opts.managers]] as const).map(([label, v, set, list]) => (
            <Select key={label} value={v} onValueChange={set as (x: string) => void}>
              <SelectTrigger className="h-9"><SelectValue placeholder={label} /></SelectTrigger>
              <SelectContent><SelectItem value="any">Any {label.toLowerCase()}</SelectItem>{list.map(([id, n]) => <SelectItem key={id} value={id}>{n}</SelectItem>)}</SelectContent>
            </Select>
          ))}
        </div>
      </div>
      {!rows.length ? (
        <div className="rounded-xl border border-dashed px-6 py-12 text-center"><p className="font-heading font-semibold">No funds yet</p><p className="text-sm text-muted-foreground">Funds appear here once they are set up.</p></div>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="hidden grid-cols-[2fr_1.2fr_1fr_0.9fr_1.6fr_1fr_6rem] gap-3 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground lg:grid">
            <span>Fund</span><span>Client</span><span>Setup</span><span>Investors</span><span>Next step</span><span>Owner</span><span />
          </div>
          {!shown.length ? <p className="px-4 py-6 text-sm text-muted-foreground">No funds match these filters.</p> : shown.map((f) => {
            const lines = attentionLines(f.metrics).filter((l) => !l.includes("ready"));
            const pct = f.setupCompletion;
            const sd = setupDisplay(pct, f.metrics.operating ?? 0);
            const stage = !f.isOpen ? "Closed" : pct != null && pct < 100 && !sd.operating ? "In setup" : "Live";
            const next = lines[0] ?? (pct != null && pct < 100 ? (sd.operating ? "Tidy setup items" : "Finish fund setup") : " · ");
            return (
              <div key={f.id} className="grid grid-cols-2 gap-x-3 gap-y-1 border-b px-4 py-3 text-sm last:border-b-0 hover:bg-muted/30 lg:grid-cols-[2fr_1.2fr_1fr_0.9fr_1.6fr_1fr_6rem] lg:items-center">
                <div className="col-span-2 min-w-0 lg:col-span-1">
                  <Link to="/ops/fund/$fundId" params={{ fundId: f.id }} search={{ tab: f.metrics.blocked + f.metrics.needsHarmonious > 0 ? "investors" : undefined }} className="font-medium hover:underline">{f.name}</Link>
                  <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{stage}</span>
                  {f.isDemo ? <span className="ml-1 rounded-full border px-2 py-0.5 text-xs text-muted-foreground">Demo</span> : null}
                </div>
                <span className="text-muted-foreground">{f.clientName ?? "-"}</span>
                <span className="flex flex-col items-end gap-1 text-right lg:items-start lg:text-left">
                  <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-muted lg:inline-block"><span className="block h-full bg-primary" style={{ width: `${pct ?? 0}%` }} /></span>
                  <span className={sd.operating && pct != null && pct < 100 ? "text-xs leading-tight text-muted-foreground" : undefined}>{sd.text}</span>
                </span>
                <span><span className="lg:hidden text-muted-foreground">Investors </span>{f.metrics.ready}/{f.metrics.investors} ready</span>
                <span className={cn("text-right text-xs lg:text-left", f.metrics.needsAttention ? "font-medium" : "text-muted-foreground")}>{next}</span>
                <span className="text-xs text-muted-foreground lg:text-sm lg:text-foreground">{f.owner?.name ?? "Unassigned"}</span>
                <span className="flex items-center justify-end gap-1">
                  <ViewAsPicker offeringId={f.id} label="Preview" />
                  <RowActions f={f} canDelete={(q.data as any).canDelete} />
                  {(q.data as any).canDelete ? <DeleteFundDialog fundId={f.id} fundName={f.name} onDeleted={() => qc.invalidateQueries({ queryKey: ["ops-funds-dashboard"] })} /> : null}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-xs text-muted-foreground">Each count above is a number of funds. Investor counts are on the Investors page. Counts come from each investment's readiness checklist and open work items.</p>
    </div>
  );
}
