import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ChannelChip, MkPage, StatusBadge, fmt, mkHead } from "@/components/marketing-ui";
import { getMarketingPosts } from "@/lib/marketing.functions";
import { LinkedInPersonal } from "@/components/marketing/linkedin-personal";

export const Route = createFileRoute("/_authenticated/marketing_/posts")({
  validateSearch: (s: Record<string, unknown>): { profile?: "personal" } => (s["profile"] === "personal" ? { profile: "personal" } : {}),
  head: mkHead("Social posts", "Design and schedule LinkedIn, Facebook and Instagram posts."),
  component: Posts,
});

const FILTERS = [["all", "All"], ["draft", "Drafts"], ["submitted", "Awaiting approval"], ["scheduled", "Scheduled"], ["published", "Published"], ["failed", "Failed"]] as const;

const where = (on: boolean) => `rounded-md border px-3 py-1.5 text-sm ${on ? "border-primary bg-accent text-accent-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`;

function Posts() {
  const { profile } = Route.useSearch();
  const personal = profile === "personal";
  return (
    <MkPage title="Social posts" intro={personal ? "Posts for a personal LinkedIn profile. The profile owner approves each one before it can be published." : "Write once, pick the channels, add images, submit for approval."}
      actions={personal ? <Button variant="outline" asChild><Link to="/marketing/linkedin">Profile access</Link></Button> : <Button asChild><Link to="/marketing/posts/$id" params={{ id: "new" }}>New post</Link></Button>}>
      <nav aria-label="Where posts go" className="flex flex-wrap gap-1">
        <Link to="/marketing/posts" aria-current={personal ? undefined : "page"} className={where(!personal)}>Company pages</Link>
        <Link to="/marketing/posts" search={{ profile: "personal" }} aria-current={personal ? "page" : undefined} className={where(personal)}>Personal LinkedIn</Link>
      </nav>
      {personal ? <LinkedInPersonal view="posts" /> : <CompanyPosts />}
    </MkPage>
  );
}

function CompanyPosts() {
  const load = useServerFn(getMarketingPosts);
  const q = useQuery({ queryKey: ["mk-posts"], queryFn: () => load(), retry: false });
  const [f, setF] = useState<string>("all");
  const posts = q.data ?? [];
  const rows = posts.filter((p: any) => f === "all" || p.status === f || (f === "draft" && p.status === "rejected"));
  const countFor = (k: string) => k === "all" ? posts.length : posts.filter((p: any) => p.status === k || (k === "draft" && p.status === "rejected")).length;
  return (
    <>
      <div className="flex flex-wrap gap-2">{FILTERS.map(([k, l]) => <Button key={k} size="sm" variant={f === k ? "default" : "outline"} onClick={() => setF(k)}>{l}<span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs">{countFor(k)}</span></Button>)}</div>
      {q.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
      {q.data && (rows.length === 0 ? <p className="text-sm text-muted-foreground">No posts here yet.</p> : (
        <Table>
          <TableHeader><TableRow><TableHead>Title</TableHead><TableHead>Channels</TableHead><TableHead>Status</TableHead><TableHead>When</TableHead><TableHead>Author</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((p: any) => (
            <TableRow key={p.id}>
              <TableCell><Link to="/marketing/posts/$id" params={{ id: p.id }} className="font-medium hover:underline">{p.title || "Untitled"}</Link></TableCell>
              <TableCell><span className="flex gap-1">{p.channels.map((c: string) => <ChannelChip key={c} c={c} />)}</span></TableCell>
              <TableCell><StatusBadge status={p.status} /></TableCell>
              <TableCell className="text-sm text-muted-foreground">{fmt(p.published_at ?? p.scheduled_at)}</TableCell>
              <TableCell className="text-sm">{p.author_name}</TableCell>
            </TableRow>))}</TableBody>
        </Table>
      ))}
    </>
  );
}
