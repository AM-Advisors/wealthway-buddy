/**
 * The one Marketing calendar. Pure: joins planned content items with the
 * posts and emails they link to, so each piece of work appears once.
 * Display only; approving, scheduling and publishing keep their own engines.
 */
export const CALENDAR_SHOW = ["all", "plan", "posts", "emails", "campaigns"] as const;
export type CalendarShow = (typeof CALENDAR_SHOW)[number];
export const CALENDAR_SHOW_LABEL: Record<CalendarShow, string> = { all: "All", plan: "Planned content", posts: "Posts", emails: "Emails", campaigns: "Campaigns" };

export type PublishRow = { kind: "post" | "email"; id: string; title: string; status: string; channels: string[]; at: string; campaignId: string | null; source: string | null; canApprove: boolean };
export type PlanRow = { id: string; publish_at?: string | null; post_id?: string | null; email_id?: string | null; campaign_id?: string | null; platforms?: string[] | null };
/** A planned item with the posts/emails it links to, or one post/email that has no plan item. */
export type CalendarEntry<P extends PlanRow = PlanRow> = { key: string; at: string | null; plan: P | null; publish: PublishRow[] };

export function parseCalendarShow(v: unknown): CalendarShow {
  return (CALENDAR_SHOW as readonly unknown[]).includes(v) ? (v as CalendarShow) : "all";
}

export function mergeCalendar<P extends PlanRow>(plan: readonly P[], publish: readonly PublishRow[]): CalendarEntry<P>[] {
  const free = new Map(publish.map((r) => [`${r.kind}:${r.id}`, r]));
  const take = (key: string | null) => { if (!key) return null; const r = free.get(key); if (r) free.delete(key); return r ?? null; };
  const out: CalendarEntry<P>[] = plan.map((p) => {
    const linked = [take(p.post_id ? `post:${p.post_id}` : null), take(p.email_id ? `email:${p.email_id}` : null)].filter((r): r is PublishRow => !!r);
    return { key: `plan:${p.id}`, at: p.publish_at ?? linked[0]?.at ?? null, plan: p, publish: linked };
  });
  for (const r of free.values()) out.push({ key: `${r.kind}:${r.id}`, at: r.at, plan: null, publish: [r] });
  return out.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
}

export function entryCampaignId(e: CalendarEntry): string | null {
  return e.plan?.campaign_id ?? e.publish.find((r) => r.campaignId)?.campaignId ?? null;
}

export function entryShown(e: CalendarEntry, show: CalendarShow): boolean {
  if (show === "plan") return !!e.plan;
  if (show === "posts") return e.publish.some((r) => r.kind === "post");
  if (show === "emails") return e.publish.some((r) => r.kind === "email");
  if (show === "campaigns") return !!entryCampaignId(e);
  return true;
}

export function entryOnPlatform(e: CalendarEntry, platform: string): boolean {
  return platform === "all" || (e.plan?.platforms ?? []).includes(platform) || e.publish.some((r) => r.channels.includes(platform));
}
