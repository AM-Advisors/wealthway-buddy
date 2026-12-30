import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { OnboardingDistributionGuideLink } from "@/components/help/guide-link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { itemGuidance } from "@/lib/investor-item-guidance";
import { askHarmoniousAboutItemFn, managerBoardFn, saveAttentionSettingsFn, sendItemReminderFn } from "@/lib/manager-board.functions";
import {
  BOARD_FILTERS, WAITING_LABEL, filterBoard, type AttentionSettings, type BoardFilter, type BoardOpenItem, type BoardRow, type InvestorReminderChoice, type SummaryFrequency,
} from "@/lib/manager-board-model";
import { useInvestorRecordRoute } from "@/lib/use-investor-record-route";

const PAGE = 25;
const days = (n: number | null) => (n === null ? "No activity recorded" : n === 0 ? "Active today" : `Quiet ${n} day${n === 1 ? "" : "s"}`);
const WAIT_TONE: Record<string, "default" | "secondary" | "outline"> = { you: "default", investor: "secondary", harmonious: "outline" };

/**
 * Where every investor in the fund stands: the step, who it is waiting on, how long it has been
 * quiet and the one next action, with a plain explanation of how to finish each open item.
 */
export function ManagerInvestorBoard({ fundId, helpLink }: { fundId: string; helpLink?: ReactNode }) {
  const qc = useQueryClient();
  const load = useServerFn(managerBoardFn);
  const remind = useServerFn(sendItemReminderFn);
  const ask = useServerFn(askHarmoniousAboutItemFn);
  const saveSettings = useServerFn(saveAttentionSettingsFn);
  const recordTo = useInvestorRecordRoute();
  const q = useQuery({ queryKey: ["manager-investor-board", fundId], queryFn: () => load({ data: { fundId } }), retry: false });
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [term, setTerm] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [focus, setFocus] = useState<{ onboardingId: string; key: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const rows = (q.data?.rows ?? []) as BoardRow[];
  const list = useMemo(() => filterBoard(rows, filter, term), [rows, filter, term]);
  const counts = q.data?.counts;
  const settings = q.data?.settings as AttentionSettings | undefined;
  const focusRow = focus ? rows.find((r) => r.onboardingId === focus.onboardingId) ?? null : null;
  const focusItem: BoardOpenItem | null = focusRow ? focusRow.open.find((o) => o.key === focus?.key) ?? focusRow.open.find((o) => o.key === focusRow.nextKey) ?? focusRow.open[0] ?? null : null;
  const refresh = () => qc.invalidateQueries({ queryKey: ["manager-investor-board", fundId] });

  const sendReminder = async (row: BoardRow, item: BoardOpenItem) => {
    const what = row.hasAccount ? `a reminder about "${item.title}"` : "their invitation, which opens this step";
    if (!window.confirm(`Email ${row.name} ${what}? They will not be emailed about it again for 7 days.`)) return;
    setBusy(`${row.onboardingId}:${item.key}`);
    try {
      const r = await remind({ data: { fundId, onboardingId: row.onboardingId, itemKey: item.key } });
      if (r.outcome === "sent") toast.success(r.invitation ? `Invitation sent to ${row.name}.` : `Reminder sent to ${row.name}.`);
      else toast.error(r.reason ?? "The reminder was not sent.");
      await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "The reminder was not sent."); }
    finally { setBusy(null); }
  };
  const askHarmonious = async (row: BoardRow, item: BoardOpenItem) => {
    setBusy(`ask:${row.onboardingId}:${item.key}`);
    try {
      const r = await ask({ data: { fundId, onboardingId: row.onboardingId, itemKey: item.key, note } });
      toast.success(r.existing ? "There is already an open request about this. It is in this fund's Requests." : "Request sent. You can follow it in this fund's Requests.");
      setAsking(false); setNote("");
    } catch (e) { toast.error(e instanceof Error ? e.message : "The request was not sent."); }
    finally { setBusy(null); }
  };
  const changeSettings = async (patch: Partial<AttentionSettings>) => {
    if (!settings) return;
    try {
      await saveSettings({ data: { fundId, ...settings, ...patch } });
      toast.success("Saved");
      await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); }
  };

  const primary = (row: BoardRow) => {
    const item = row.open.find((o) => o.key === row.nextKey) ?? row.open[0] ?? null;
    if (row.closeReady || !item) return <Button asChild size="sm" variant="outline"><Link to={recordTo} params={{ fundId, onboardingId: row.onboardingId }}>Open investor</Link></Button>;
    if (item.waitingOn === "you") return <Button asChild size="sm"><Link to={recordTo} params={{ fundId, onboardingId: row.onboardingId }} search={{ tab: itemGuidance(item.key).tab }}>{itemGuidance(item.key).action}</Link></Button>;
    if (item.waitingOn === "harmonious") return <Button size="sm" variant="outline" onClick={() => { setFocus({ onboardingId: row.onboardingId, key: item.key }); setAsking(true); }}>Ask Harmonious about this</Button>;
    if (!row.hasEmail) return <Button asChild size="sm"><Link to={recordTo} params={{ fundId, onboardingId: row.onboardingId }} search={{ tab: "profile" }}>Add an email</Link></Button>;
    if (item.canRemind) return <Button size="sm" disabled={busy === `${row.onboardingId}:${item.key}`} onClick={() => sendReminder(row, item)}>{busy === `${row.onboardingId}:${item.key}` ? "Sending…" : row.hasAccount ? "Send reminder" : "Send invitation"}</Button>;
    return <span className="text-sm text-muted-foreground">{item.remindNote}</span>;
  };

  const guide = focusItem ? itemGuidance(focusItem.key) : null;

  return (
    <Card data-testid="manager-investor-board">
      <CardHeader className="gap-1">
        <CardTitle className="text-lg">Investor progress</CardTitle>
        <CardDescription className="text-sm">Where every investor stands, who each step is waiting on and what to do next. Select a count to see only those investors.</CardDescription>
        <OnboardingDistributionGuideLink />
      </CardHeader>
      <CardContent className="space-y-4">
        {q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
        {q.isError ? <div className="space-y-2"><p className="text-sm text-destructive">{(q.error as Error)?.message ?? "Investor progress could not be loaded."}</p><Button size="sm" variant="outline" onClick={() => q.refetch()}>Try again</Button></div> : null}
        {counts ? <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show investors">
            <Button size="sm" variant={filter === "all" ? "default" : "outline"} aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setShown(PAGE); }}>Everyone <span className="ml-1 tabular-nums">{counts.all}</span></Button>
            {BOARD_FILTERS.map((f) => (
              <Button key={f.key} size="sm" variant={filter === f.key ? "default" : "outline"} aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); setShown(PAGE); }}>
                {f.label} <span className="ml-1 tabular-nums">{counts[f.key]}</span>
              </Button>
            ))}
          </div>
          <Input value={term} onChange={(e) => { setTerm(e.target.value); setShown(PAGE); }} placeholder="Search investors by name" aria-label="Search investors by name" className="max-w-sm" />
          {list.length === 0 ? <p className="text-sm text-muted-foreground">{rows.length === 0 ? "No investors in progress yet." : "No investors match this view."}</p> : null}
          <ul className="space-y-2">
            {list.slice(0, shown).map((row) => (
              <li key={row.onboardingId} className="rounded-lg border p-3" data-testid="board-row">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={recordTo} params={{ fundId, onboardingId: row.onboardingId }} className="min-w-0 truncate text-base font-semibold text-primary underline-offset-2 hover:underline">{row.name}</Link>
                  {row.waitingOn ? <Badge variant={WAIT_TONE[row.waitingOn] ?? "outline"}>Waiting on: {WAITING_LABEL[row.waitingOn]}</Badge> : <Badge variant="secondary">Ready to close</Badge>}
                  {row.stalled ? <Badge variant="destructive">Stalled</Badge> : null}
                  {!row.hasAccount ? <Badge variant="outline">No account yet</Badge> : null}
                  {!row.hasEmail ? <Badge variant="outline">No email on file</Badge> : null}
                </div>
                <p className="mt-1 text-sm"><span className="text-muted-foreground">Step:</span> {row.step} <span className="text-muted-foreground">· {days(row.daysQuiet)}</span></p>
                <p className="text-sm"><span className="text-muted-foreground">Next:</span> {row.nextAction}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {primary(row)}
                  {row.open.length > 0 ? <Button size="sm" variant="ghost" onClick={() => { setFocus({ onboardingId: row.onboardingId, key: row.nextKey }); setAsking(false); }}>How to finish this{row.open.length > 1 ? ` (${row.open.length} open)` : ""}</Button> : null}
                </div>
              </li>
            ))}
          </ul>
          {list.length > shown ? <Button variant="outline" size="sm" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, list.length - shown)} more</Button> : null}

          {settings ? <div className="rounded-lg border p-3">
            <button type="button" className="flex w-full items-center justify-between text-left text-sm font-medium" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>
              <span>Alerts and reminders for this fund</span><span className="text-muted-foreground">{settingsOpen ? "Hide" : "Open"}</span>
            </button>
            {settingsOpen ? <div className="mt-3 space-y-4 text-sm">
              {!q.data?.canChangeSettings ? <p className="text-muted-foreground">Only this fund's manager or Harmonious can change these.</p> : null}
              <div className="flex items-center justify-between gap-3"><Label htmlFor="att-needs" className="text-sm font-normal">Email this fund's managers when something needs them</Label><Switch id="att-needs" checked={settings.needsYou} disabled={!q.data?.canChangeSettings} onCheckedChange={(v) => changeSettings({ needsYou: v })} /></div>
              <div className="flex items-center justify-between gap-3"><Label htmlFor="att-stalled" className="text-sm font-normal">Email this fund's managers when an investor has stalled (no movement for 7 days)</Label><Switch id="att-stalled" checked={settings.stalled} disabled={!q.data?.canChangeSettings} onCheckedChange={(v) => changeSettings({ stalled: v })} /></div>
              <div className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-center"><Label className="text-sm font-normal">Summary email for this fund</Label>
                <Select value={settings.summary} disabled={!q.data?.canChangeSettings} onValueChange={(v) => changeSettings({ summary: v as SummaryFrequency })}><SelectTrigger aria-label="Summary email for this fund"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="off">Off</SelectItem><SelectItem value="daily">Daily</SelectItem><SelectItem value="weekly">Weekly</SelectItem></SelectContent></Select></div>
              <div className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-center"><Label className="text-sm font-normal">Automatic reminders to investors who stopped part way</Label>
                <Select value={settings.investorReminders} disabled={!q.data?.canChangeSettings} onValueChange={(v) => changeSettings({ investorReminders: v as InvestorReminderChoice })}><SelectTrigger aria-label="Automatic reminders to investors"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="off">Off</SelectItem><SelectItem value="3">Every 3 days</SelectItem><SelectItem value="7">Every 7 days</SelectItem><SelectItem value="14">Every 14 days</SelectItem></SelectContent></Select></div>
              <p className="text-muted-foreground">Automatic reminders go only to investors who already have an account, name their one next step and stop after four. New alerts also appear under the bell at the top of the screen.</p>
            </div> : null}
          </div> : null}
        </> : null}
      </CardContent>

      <Dialog open={!!focusRow && !!focusItem} onOpenChange={(o) => { if (!o) { setFocus(null); setAsking(false); setNote(""); } }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {focusRow && focusItem && guide ? <>
            <DialogHeader>
              <DialogTitle>{asking ? "Ask Harmonious about this" : "How to finish this"}</DialogTitle>
              <DialogDescription>{focusRow.name} · {focusItem.title}</DialogDescription>
            </DialogHeader>
            {focusRow.open.length > 1 ? <div className="flex flex-wrap gap-2" role="group" aria-label="Open items">
              {focusRow.open.map((o) => <Button key={o.key} size="sm" variant={o.key === focusItem.key ? "default" : "outline"} aria-pressed={o.key === focusItem.key} onClick={() => setFocus({ onboardingId: focusRow.onboardingId, key: o.key })}>{o.title}</Button>)}
            </div> : null}
            <div className="space-y-3 text-sm">
              <p><Badge variant={WAIT_TONE[focusItem.waitingOn] ?? "outline"}>Waiting on: {WAITING_LABEL[focusItem.waitingOn]}</Badge>{focusItem.daysWaiting !== null ? <span className="ml-2 text-muted-foreground">for {focusItem.daysWaiting} day{focusItem.daysWaiting === 1 ? "" : "s"}</span> : null}</p>
              {focusItem.reason ? <p className="rounded-md bg-muted p-2">{focusItem.reason}</p> : null}
              {asking ? <>
                <p>This creates a request in this fund's Requests, tied to this investor and item, so it has an owner and a history. You can keep working on other investors meanwhile.</p>
                <Label htmlFor="ask-note">What do you need to know? (optional)</Label>
                <Textarea id="ask-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={4} />
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy === `ask:${focusRow.onboardingId}:${focusItem.key}`} onClick={() => askHarmonious(focusRow, focusItem)}>{busy ? "Sending…" : "Send request"}</Button>
                  <Button variant="ghost" onClick={() => setAsking(false)}>Back</Button>
                </div>
              </> : <>
                <section><h4 className="font-semibold">Why it is needed</h4><p>{guide.why}</p></section>
                <section><h4 className="font-semibold">Who can finish it</h4><p>{guide.who}</p></section>
                <section><h4 className="font-semibold">What to do</h4><ol className="list-decimal space-y-1 pl-5">{guide.steps.map((s) => <li key={s}>{s}</li>)}</ol></section>
                <section><h4 className="font-semibold">What the investor sees</h4><p>{guide.investorSees}</p></section>
                <section><h4 className="font-semibold">What happens next</h4><p>{guide.after}</p></section>
                {focusItem.waitingOn === "harmonious" ? <p className="rounded-md border p-2">{focusItem.stuckWithHarmonious ? "This has waited on Harmonious for more than 5 business days and has been flagged to them." : "Harmonious has this item. Nothing is needed from you unless they ask."}</p> : null}
                {focusItem.lastReminderAt ? <p className="text-muted-foreground">Last reminder sent {new Date(focusItem.lastReminderAt).toLocaleDateString()}.</p> : null}
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button asChild><Link to={recordTo} params={{ fundId, onboardingId: focusRow.onboardingId }} search={{ tab: guide.tab }}>{guide.action}</Link></Button>
                  {focusItem.canRemind ? <Button variant="outline" disabled={busy === `${focusRow.onboardingId}:${focusItem.key}`} onClick={() => sendReminder(focusRow, focusItem)}>{focusRow.hasAccount ? "Send reminder" : "Send invitation"}</Button> : null}
                  <Button variant="outline" onClick={() => setAsking(true)}>Ask Harmonious about this</Button>
                </div>
                {!focusItem.canRemind && focusItem.waitingOn === "investor" && focusItem.remindNote ? <p className="text-muted-foreground">{focusItem.remindNote}</p> : null}
                {helpLink ?? null}
              </>}
            </div>
          </> : null}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
