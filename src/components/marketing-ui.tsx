import { Link, useRouterState } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { CHANNEL_LABEL, STATUS_LABEL, type Channel } from "@/lib/marketing-model";
import { mkSectionFor } from "@/lib/marketing-nav";

export function mkHead(title: string, description: string) {
  return () => ({
    meta: [
      { title: `${title} | Harmonious Marketing` },
      { name: "description", content: description },
      { property: "og:title", content: `${title} | Harmonious Marketing` },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  });
}

export function MkPage({ title, intro, actions, children }: { title: string; intro: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-10">
      <MkSectionTabs />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-3xl">{title}</h1><p className="mt-2 text-sm text-muted-foreground">{intro}</p></div>
        {actions}
      </header>
      {children}
    </main>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const v = status === "published" || status === "sent" ? "default" : status === "failed" || status === "rejected" ? "destructive" : "secondary";
  return <Badge variant={v as never}>{STATUS_LABEL[status] ?? status}</Badge>;
}

/** Channel colors use semantic tokens only. */
export const CHANNEL_CLS: Record<string, string> = {
  linkedin: "bg-primary text-primary-foreground",
  facebook: "bg-accent text-accent-foreground",
  instagram: "bg-secondary text-secondary-foreground border",
  email: "bg-muted text-foreground border",
};
export function ChannelChip({ c }: { c: string }) {
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${CHANNEL_CLS[c] ?? ""}`}>{c === "email" ? "Email" : CHANNEL_LABEL[c as Channel] ?? c}</span>;
}

export const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : " · ");

/** datetime-local value <-> ISO */
export const toLocalInput = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export async function fileToBase64(f: File): Promise<string> {
  const buf = new Uint8Array(await f.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

export { MK_SECTIONS, mkSectionFor } from "@/lib/marketing-nav";

const tabCls = (on: boolean) => `rounded-md px-3 py-1.5 text-base ${on ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"}`;
const subCls = (on: boolean) => `rounded-md border px-3 py-1 text-sm ${on ? "border-primary bg-accent text-accent-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`;

/** One tab row per marketing area, plus a second row for views inside a tab. Shown on list pages, not on editors. */
export function MkSectionTabs() {
  const path = useRouterState({ select: (r) => r.location.pathname });
  const hit = mkSectionFor(path);
  if (!hit || !hit.exact || (hit.section.tabs.length < 2 && !hit.subTabs)) return null;
  return (
    <div className="space-y-2 border-b pb-2">
      {hit.section.tabs.length > 1 && (
        <nav aria-label={hit.section.label} className="flex flex-wrap items-center gap-1">
          <span className="mr-2 font-heading text-xs uppercase tracking-[0.16em] text-muted-foreground">{hit.section.label}</span>
          {hit.section.tabs.map(([to, label]) => (
            <Link key={to} to={to as never} aria-current={hit.tab === to ? "page" : undefined} className={tabCls(hit.tab === to)}>{label}</Link>
          ))}
        </nav>
      )}
      {hit.subTabs && (
        <nav aria-label="Views" className="flex flex-wrap gap-1">
          {hit.subTabs.map(([to, label]) => (
            <Link key={to} to={to as never} aria-current={hit.sub === to ? "page" : undefined} className={subCls(hit.sub === to)}>{label}</Link>
          ))}
        </nav>
      )}
    </div>
  );
}
