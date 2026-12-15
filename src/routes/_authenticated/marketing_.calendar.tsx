import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ChannelChip, MkPage, mkHead } from "@/components/marketing-ui";
import { CampaignsPanel } from "@/components/marketing-campaigns-panel";
import { colorOf } from "@/components/marketing-campaigns-ui";
import { ItemDrawer, SeriesChip, StatusPill, useStudio, type Series } from "@/components/marketing/studio";
import { moveStudioItem, saveStudioItem } from "@/lib/marketing-studio.functions";
import { decideMarketingEmail, decideMarketingPost, getMarketingCalendar } from "@/lib/marketing.functions";
import { getCampaigns } from "@/lib/marketing-campaigns.functions";
import { STATUS_LABEL } from "@/lib/marketing-model";
import { STUDIO_STATUSES, STUDIO_STATUS_LABEL } from "@/lib/marketing-studio-model";
import { CALENDAR_SHOW, CALENDAR_SHOW_LABEL, entryCampaignId, entryOnPlatform, entryShown, mergeCalendar, parseCalendarShow, type CalendarEntry, type CalendarShow, type PublishRow } from "@/lib/marketing-calendar-model";
import { useOrgTz } from "@/components/marketing/use-org-tz";
import { addYmd, fmtYmd, mondayOf, moveToDay, weekdayOf, ymdIn, ymdStartUtc } from "@/lib/org-timezone";

export const Route = createFileRoute("/_authenticated/marketing_/calendar")({
  validateSearch: (s: Record<string, unknown>): { show?: CalendarShow | undefined; panel?: "campaigns" | undefined } => ({
    ...(parseCalendarShow(s["show"]) !== "all" ? { show: parseCalendarShow(s["show"]) } : {}),
    ...(s["panel"] === "campaigns" ? { panel: "campaigns" as const } : {}),
  }),
  head: mkHead("Marketing calendar", "One calendar for planned content, scheduled and published posts and emails, and campaigns."),
  component: CalendarPage,
});

const VIEWS = ["month", "week", "day", "board", "timeline"] as const;
type View = (typeof VIEWS)[number];
type Action = "submit" | "approve" | "reject";
type Entry = CalendarEntry<any>;

/** Quick approval actions on a post or email. The server enforces roles on every decision. */
function PublishActions({ it, busy, run }: { it: PublishRow; busy: boolean; run: (it: PublishRow, a: Action) => void }) {
  const btn = "rounded border px-1 py-0.5 text-[10px] font-medium disabled:opacity-50";
  const stop = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); fn(); };
  if (it.status === "draft" || it.status === "rejected")
    return <div className="mt-1 flex gap-1"><button className={`${btn} hover:bg-muted`} disabled={busy} onClick={stop(() => run(it, "submit"))}>Submit</button></div>;
  if (it.status === "submitted" && it.canApprove)
    return (
      <div className="mt-1 flex flex-wrap gap-1">
        <button className={`${btn} border-primary bg-primary text-primary-foreground`} disabled={busy} onClick={stop(() => run(it, "approve"))}>Approve & send</button>
        <button className={`${btn} hover:bg-muted`} disabled={busy} onClick={stop(() => run(it, "reject"))}>Send back</button>
      </div>
    );
  if (it.status === "submitted") return <div className="mt-1 text-[10px] text-muted-foreground">Waiting for an approver</div>;
  return null;
}

function CalendarPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const show = search.show ?? "all";
  const [view, setView] = useState<View>("month");
  const tz = useOrgTz();
  const [anchorRaw, setAnchor] = useState<string | null>(null);
  const today = ymdIn(new Date(), tz);
  const anchor = anchorRaw ?? today;
  const [fSeries, setFSeries] = useState("all");
  const [fStatus, setFStatus] = useState("all");
  const [fPlatform, setFPlatform] = useState("all");
  const [fOwner, setFOwner] = useState("all");
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const [draft, setDraft] = useState<any>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const save = useServerFn(saveStudioItem), move = useServerFn(moveStudioItem);
  const decidePost = useServerFn(decideMarketingPost), decideEmail = useServerFn(decideMarketingEmail);
  const loadPublish = useServerFn(getMarketingCalendar), loadCampaigns = useServerFn(getCampaigns);
  const qc = useQueryClient();

  // Day boundaries come from the organization time zone, not the viewer's device clock.
  const { from, to, days, firstDay, lastDay } = useMemo(() => {
    const span = (f: string, n: number, list: boolean) => ({ firstDay: f, lastDay: addYmd(f, n - 1), from: ymdStartUtc(f, tz), to: ymdStartUtc(addYmd(f, n), tz), days: list ? Array.from({ length: n }, (_, i) => addYmd(f, i)) : [] });
    if (view === "day") return span(anchor, 1, true);
    if (view === "week") return span(mondayOf(anchor), 7, true);
    if (view === "timeline") return span(mondayOf(anchor), 56, false);
    return span(mondayOf(anchor.slice(0, 8) + "01"), 42, true);
  }, [view, anchor, tz]);
  const fromIso = from.toISOString(), toIso = to.toISOString();

  // Three existing readers; each one a person may not open is simply left out.
  const q = useStudio(from, to);
  const pub = useQuery({ queryKey: ["mk-cal", fromIso, toIso], queryFn: () => loadPublish({ data: { from: fromIso, to: toIso } }), retry: false });
  const camps = useQuery({ queryKey: ["mk-campaigns", firstDay, lastDay], queryFn: () => loadCampaigns({ data: { from: fromIso, to: toIso } }), retry: false });
  const canPlan = !!q.data;
  const series = (q.data?.series ?? []) as Series[];
  const byKey = Object.fromEntries(series.map((s) => [s.key, s]));
  const people = q.data?.people ?? {};
  const campMap = useMemo(() => new Map(((camps.data ?? []) as any[]).map((c) => [c.id, c])), [camps.data]);

  const planFilter = fSeries !== "all" || fStatus !== "all" || fOwner !== "all";
  const planItems = ((q.data?.items ?? []) as any[]).filter((i) =>
    (fSeries === "all" || i.series_key === fSeries) && (fStatus === "all" || i.status === fStatus) && (fOwner === "all" || i.author_id === fOwner || i.reviewer_id === fOwner));
  const entries = useMemo(
    () => mergeCalendar(planItems, (pub.data ?? []) as PublishRow[]).filter((e) => (e.plan || !planFilter) && entryShown(e, show) && entryOnPlatform(e, fPlatform)) as Entry[],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q.data, pub.data, fSeries, fStatus, fOwner, fPlatform, show],
  );
  const planned = entries.filter((e) => e.plan).map((e) => e.plan);
  const onDay = (e: Entry, d: string) => !!e.at && ymdIn(e.at, tz) === d;
  const showBands = show === "all" || show === "campaigns";
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["studio"] }); void pub.refetch(); };
  const setShow = (v: CalendarShow) => void navigate({ search: (prev) => ({ ...prev, show: v === "all" ? undefined : v }), replace: true });
  const setPanel = (on: boolean) => void navigate({ search: (prev) => ({ ...prev, panel: on ? ("campaigns" as const) : undefined }), replace: true });

  const reschedule = async (id: string, day: string) => {
    const cur = planItems.find((i) => i.id === id); if (!cur) return;
    try { await save({ data: { id, publish_at: moveToDay(cur.publish_at, day, tz) } }); toast.success("Rescheduled"); refresh(); } catch (e: any) { toast.error(e.message); }
  };
  const restep = async (id: string, next: string) => {
    const cur = planItems.find((i) => i.id === id); if (!cur || cur.status === next) return;
    const back = STUDIO_STATUSES.indexOf(next as any) < STUDIO_STATUSES.indexOf(cur.status);
    const note = back ? window.prompt("Why are you sending it back?") : null;
    if (back && !note) return;
    try { await move({ data: { id, to: next as any, note } }); toast.success(`Moved to ${STUDIO_STATUS_LABEL[next as keyof typeof STUDIO_STATUS_LABEL]}`); refresh(); } catch (e: any) { toast.error(e.message); }
  };
  const decide = async (it: PublishRow, action: Action) => {
    setBusy(it.id);
    try {
      await (it.kind === "post" ? decidePost : decideEmail)({ data: { id: it.id, action } });
      toast.success(action === "submit" ? "Sent for approval" : action === "approve" ? "Approved, it goes live at its scheduled time" : "Sent back to the author");
      await pub.refetch();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  const dot = (e: Entry) => { const c = campMap.get(entryCampaignId(e) ?? ""); return c ? <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${colorOf((c as any).color).dot}`} title={(c as any).name} /> : null; };
  /** The post or email behind an entry: where it goes, its status, and its approval buttons. */
  const Publish = ({ it }: { it: PublishRow }) => (
    <div className="mt-1 border-t pt-1">
      <Link to={it.kind === "post" ? "/marketing/posts/$id" : "/marketing/emails/$id"} params={{ id: it.id }} onClick={(e) => e.stopPropagation()} className="flex flex-wrap items-center gap-0.5 hover:underline">
        {it.channels.map((c) => <ChannelChip key={c} c={c} />)}
        <span className="text-muted-foreground">{STATUS_LABEL[it.status] ?? it.status}</span>
      </Link>
      <PublishActions it={it} busy={busy === it.id} run={decide} />
    </div>
  );
  const Card = ({ e }: { e: Entry }) => {
    const i = e.plan;
    if (!i) {
      const it = e.publish[0]!;
      return (
        <div onClick={(ev) => ev.stopPropagation()} className="rounded-sm border bg-card px-1.5 py-1 text-[11px] shadow-sm hover:border-primary">
          <Link to={it.kind === "post" ? "/marketing/posts/$id" : "/marketing/emails/$id"} params={{ id: it.id }} className="block">
            <span className="flex flex-wrap items-center gap-1">{dot(e)}{it.channels.map((c) => <ChannelChip key={c} c={c} />)}<span className="text-muted-foreground tabular-nums">{time(it.at)}</span>{it.source === "clickup" && <span className="rounded bg-muted px-1 text-[9px] text-muted-foreground">ClickUp</span>}</span>
            <span className="mt-0.5 line-clamp-2 font-medium">{it.title || "Untitled"}</span>
            <span className="block text-muted-foreground">{STATUS_LABEL[it.status] ?? it.status}</span>
          </Link>
          <PublishActions it={it} busy={busy === it.id} run={decide} />
        </div>
      );
    }
    return (
      <div draggable onDragStart={(ev) => ev.dataTransfer.setData("text/plain", i.id)} onClick={(ev) => { ev.stopPropagation(); setOpen(i.id); }}
        className="cursor-pointer rounded-sm border-l-2 bg-card px-1.5 py-1 text-[11px] shadow-sm hover:bg-muted" style={{ borderColor: byKey[i.series_key]?.color }}>
        <div className="flex items-center gap-1">{dot(e)}<SeriesChip s={byKey[i.series_key]} short />{e.at && <span className="text-muted-foreground tabular-nums">{time(e.at)}</span>}</div>
        <div className="mt-0.5 line-clamp-2 font-medium">{i.article_title || i.topic || "Untitled"}</div>
        <StatusPill status={i.status} />
        {e.publish.map((it) => <Publish key={it.kind + it.id} it={it} />)}
      </div>
    );
  };
  const drop = (day: string) => ({ onDragOver: (e: React.DragEvent) => e.preventDefault(), onDrop: (e: React.DragEvent) => { e.preventDefault(); void reschedule(e.dataTransfer.getData("text/plain"), day); } });
  const newOn = (day: string) => { if (!canPlan) return; setDraft({ publish_at: moveToDay(null, day, tz), series_key: series.find((s) => s.weekday === ((weekdayOf(day) + 6) % 7) + 1)?.key ?? series[0]?.key }); setOpen(null); };
  const step = (n: number) => setAnchor(() => { if (view !== "month") return addYmd(anchor, n * (view === "day" ? 1 : view === "timeline" ? 28 : 7)); const [y, m] = anchor.split("-").map(Number); const t = new Date(Date.UTC(y!, m! - 1 + n, 1)); return t.toISOString().slice(0, 10); });
  const sel = "rounded-md border border-input bg-background px-2 py-1 text-sm";
  const bands = (d: string) => showBands ? ((camps.data ?? []) as any[]).filter((c) => c.starts_on <= d && c.ends_on >= d) : [];

  return (
    <MkPage title="Calendar" intro="Planned content, posts, emails and campaigns in one place. Drag a planned item to move it, or click a day to add one."
      actions={<div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setPanel(true)}>Campaigns</Button>
        <Button variant="outline" asChild><Link to="/marketing/emails/$id" params={{ id: "new" }}>New email</Link></Button>
        <Button asChild><Link to="/marketing/posts/$id" params={{ id: "new" }}>New post</Link></Button>
      </div>}>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Show">
        {CALENDAR_SHOW.map((s) => <Button key={s} size="sm" variant={show === s ? "default" : "outline"} aria-pressed={show === s} onClick={() => setShow(s)}>{CALENDAR_SHOW_LABEL[s]}</Button>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-border">{VIEWS.map((v) => <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={`px-3 py-1 text-sm capitalize ${view === v ? "bg-primary text-primary-foreground" : ""}`}>{v}</button>)}</div>
        {view !== "board" && <><Button size="icon" variant="ghost" onClick={() => step(-1)} aria-label="Previous"><ChevronLeft className="h-4 w-4" /></Button><Button size="sm" variant="ghost" onClick={() => setAnchor(null)}>Today</Button><Button size="icon" variant="ghost" onClick={() => step(1)} aria-label="Next"><ChevronRight className="h-4 w-4" /></Button></>}
        <span className="font-heading text-base font-semibold">{view === "month" ? fmtYmd(anchor, { month: "long", year: "numeric" }) : view === "day" ? fmtYmd(anchor, { weekday: "short", month: "short", day: "numeric", year: "numeric" }) : `${fmtYmd(firstDay, { month: "short", day: "numeric" })} to ${fmtYmd(lastDay, { month: "short", day: "numeric", year: "numeric" })}`}</span>
        <span className="text-xs text-muted-foreground">Times in {tz}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <select aria-label="Platform" className={sel} value={fPlatform} onChange={(e) => setFPlatform(e.target.value)}><option value="all">All platforms</option>{["linkedin", "facebook", "instagram", "website", "email"].map((p) => <option key={p} value={p}>{p}</option>)}</select>
          {canPlan && <>
            <select aria-label="Series" className={sel} value={fSeries} onChange={(e) => setFSeries(e.target.value)}><option value="all">All series</option>{series.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</select>
            <select aria-label="Step" className={sel} value={fStatus} onChange={(e) => setFStatus(e.target.value)}><option value="all">All steps</option>{STUDIO_STATUSES.map((s) => <option key={s} value={s}>{STUDIO_STATUS_LABEL[s]}</option>)}</select>
            <select aria-label="Person" className={sel} value={fOwner} onChange={(e) => setFOwner(e.target.value)}><option value="all">Everyone</option>{Object.entries(people).map(([id, n]) => <option key={id} value={id}>{n as string}</option>)}</select>
          </>}
        </div>
      </div>
      {q.isLoading || pub.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {q.error && pub.error ? <p className="text-sm text-destructive">{(pub.error as Error).message}</p> : null}
      {planFilter && show !== "plan" ? <p className="text-sm text-muted-foreground">Series, step and person apply to planned content, so posts and emails without a planned item are hidden.</p> : null}

      {(view === "month" || view === "week") && (
        <div className="overflow-x-auto"><div className="grid min-w-[700px] grid-cols-7 gap-px rounded-lg border border-border bg-border">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="bg-muted px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{d}</div>)}
          {days.map((d) => (
            <div key={d} {...drop(d)} onClick={() => newOn(d)} className={`space-y-1 bg-background p-1 ${view === "week" ? "min-h-64" : "min-h-28"} ${view === "month" && d.slice(0, 7) !== anchor.slice(0, 7) ? "opacity-50" : ""}`}>
              <div className={`text-[11px] tabular-nums ${d === today ? "font-bold text-primary" : "text-muted-foreground"}`}>{Number(d.slice(8))}</div>
              {bands(d).map((c) => (
                <Link key={c.id} to="/marketing/campaigns/$id" params={{ id: c.id }} onClick={(e) => e.stopPropagation()} title={c.theme ?? c.name}
                  className={`block truncate rounded-sm border-l-2 px-1 text-[10px] font-medium ${colorOf(c.color).band}`}>{c.starts_on === d || weekdayOf(d) === 1 || d === days[0] ? c.name : "\u00a0"}</Link>
              ))}
              {entries.filter((e) => onDay(e, d)).map((e) => <Card key={e.key} e={e} />)}
            </div>
          ))}
        </div></div>
      )}

      {view === "day" && (
        <div {...drop(days[0]!)} className="space-y-2 rounded-lg border border-border p-3">
          {bands(days[0]!).map((c) => <Link key={c.id} to="/marketing/campaigns/$id" params={{ id: c.id }} className={`block rounded-sm border-l-2 px-2 py-1 text-sm font-medium ${colorOf(c.color).band}`}>{c.name}</Link>)}
          {entries.filter((e) => onDay(e, days[0]!)).map((e) => <Card key={e.key} e={e} />)}
          {canPlan && <Button size="sm" variant="outline" onClick={() => newOn(days[0]!)}>Add item for this day</Button>}
        </div>
      )}

      {view === "board" && (canPlan ? (
        <div className="flex gap-2 overflow-x-auto pb-2">
          {STUDIO_STATUSES.map((st) => {
            const col = entries.filter((e) => e.plan?.status === st);
            return (
              <div key={st} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void restep(e.dataTransfer.getData("text/plain"), st); }} className="w-56 shrink-0 space-y-1 rounded-lg border border-border bg-muted/40 p-2">
                <div className="flex justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"><span>{STUDIO_STATUS_LABEL[st]}</span><span>{col.length}</span></div>
                {col.map((e) => <Card key={e.key} e={e} />)}
              </div>
            );
          })}
        </div>
      ) : <p className="text-sm text-muted-foreground">The board shows planned content, which is not available to you.</p>)}

      {view === "timeline" && (
        <div className="space-y-2 overflow-x-auto">
          {series.map((s) => (
            <div key={s.key} className="flex min-w-[800px] items-center gap-2">
              <div className="w-44 shrink-0 text-xs font-semibold" style={{ color: s.color }}>{s.name}</div>
              <div className="relative h-10 flex-1 rounded bg-muted">
                {planned.filter((i) => i.series_key === s.key && i.publish_at).map((i) => {
                  const pct = ((new Date(i.publish_at).getTime() - from.getTime()) / (to.getTime() - from.getTime())) * 100;
                  return pct >= 0 && pct <= 100 ? <button key={i.id} title={i.article_title || i.topic} aria-label={i.article_title || i.topic || "Planned item"} onClick={() => setOpen(i.id)} className="absolute top-1 h-8 w-2 rounded-sm" style={{ left: `${pct}%`, background: s.color }} /> : null;
                })}
              </div>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Eight weeks from {fmtYmd(firstDay, { month: "short", day: "numeric", year: "numeric" })} ({tz}). Each mark is one planned item.</p>
        </div>
      )}

      {open !== undefined && <ItemDrawer id={open} open draft={draft} series={series} people={people} onClose={() => { setOpen(undefined); setDraft(undefined); void pub.refetch(); }} />}
      <Sheet open={search.panel === "campaigns"} onOpenChange={setPanel}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader><SheetTitle>Campaigns</SheetTitle><SheetDescription>Themes and dates that group posts and emails. Each campaign shows as a colored band on the calendar.</SheetDescription></SheetHeader>
          <div className="px-4 pb-6"><CampaignsPanel /></div>
        </SheetContent>
      </Sheet>
    </MkPage>
  );
}
