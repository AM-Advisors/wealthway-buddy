import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TeamInvitationSummary } from "@/lib/team-invitation-status";
export function TeamInvitationStatus({ name, summary, checking, check }: { name: string; summary: TeamInvitationSummary; checking: boolean; check: () => void }) {
  return <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
    {summary.accountLabel && <Badge variant="secondary" className="text-xs">{summary.accountLabel}</Badge>}
    <Popover><PopoverTrigger asChild><Button variant="ghost" size="sm" className="h-auto p-0" aria-label={`Invitation status for ${name}`}><Badge variant={summary.emailStatus.tone === "bad" ? "destructive" : "outline"} className="text-xs">{summary.emailStatus.label}</Badge></Button></PopoverTrigger>
      <PopoverContent className="max-w-[calc(100vw-2rem)] space-y-2 text-sm">
        <p className="font-medium">Invitation delivery</p>
        {summary.accountLabel && <p>{summary.accountLabel}</p>}
        <p>{summary.sentAt ? `Last emailed ${new Date(summary.sentAt).toLocaleString()}` : "Send time not recorded"}</p>
        <p>{summary.emailStatus.label}</p>
        {summary.events.length > 0 && <ul className="max-h-48 space-y-1 overflow-auto">{summary.events.map((e, i) => <li key={`${e.event}-${e.at}-${i}`}>{e.event.replace(/_/g, " ")} · {new Date(e.at).toLocaleString()}</li>)}</ul>}
        <p className="text-xs text-muted-foreground">Opens and clicks may come from automated email scanners. Delivery does not confirm the message reached the inbox.</p>
        <Button size="sm" variant="outline" disabled={checking} onClick={check}>{checking ? "Checking…" : "Check delivery"}</Button>
        <p className="text-xs text-muted-foreground">Checks the last 30 days. Does not send another invitation.</p>
      </PopoverContent>
    </Popover>
    {summary.sentAt && <span className="text-muted-foreground">Last emailed {new Date(summary.sentAt).toLocaleDateString()}</span>}
  </div>;
}
