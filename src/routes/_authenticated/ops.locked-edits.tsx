import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { decideLockedEditFn, listLockedEditsFn } from "@/lib/record-locks.functions";

export const Route = createFileRoute("/_authenticated/ops/locked-edits")({
  validateSearch: z.object({ request: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Locked edit approvals | Harmonious operations" },
      { name: "description", content: "Approve or reject changes to locked fund, investor and client information." },
      { property: "og:title", content: "Locked edit approvals | Harmonious operations" },
      { property: "og:description", content: "Review protected edits to saved information." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: LockedEditsPage,
});

function LockedEditsPage() {
  const { request } = Route.useSearch();
  const qc = useQueryClient();
  const list = useServerFn(listLockedEditsFn);
  const decide = useServerFn(decideLockedEditFn);
  const { data = [], isLoading, error } = useQuery({ queryKey: ["locked-edits"], queryFn: () => list() });
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const rows = data.filter((r: any) => request ? r.id === request : tab === "all" || r.status === "pending");
  const act = async (id: string, decision: "approve" | "reject") => {
    const note = decision === "reject" ? window.prompt("Reason for rejecting (optional)") : null;
    try {
      await decide({ data: { requestId: id, decision, note } });
      toast.success(decision === "approve" ? "Change approved and saved." : "Change rejected.");
      qc.invalidateQueries();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <div className="mx-auto max-w-none space-y-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Locked edit approvals</h1>
        <p className="text-sm text-muted-foreground">Review protected changes requested by people outside Harmonious. Authorized Harmonious staff edits save directly and stay in change history.</p>
      </div>
      {request ? <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 p-3">
        <p className="text-sm">Showing the requested change.</p>
        <Button size="sm" variant="outline" asChild><Link to="/ops/locked-edits" search={{}}>Show all waiting</Link></Button>
      </div> : <div className="flex gap-2">
        <Button size="sm" variant={tab === "pending" ? "default" : "outline"} onClick={() => setTab("pending")}>Waiting</Button>
        <Button size="sm" variant={tab === "all" ? "default" : "outline"} onClick={() => setTab("all")}>All</Button>
      </div>}
      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      {!isLoading && !rows.length && <p className="text-sm text-muted-foreground">Nothing waiting for approval.</p>}
      {rows.map((r: any) => (
        <Card key={r.id}>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between text-base">
              {r.label}
              <Badge variant={r.status === "pending" ? "default" : "secondary"}>{r.status}</Badge>
            </CardTitle>
            <CardDescription>Requested by {r.requester} · {new Date(r.created_at).toLocaleString()}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(r.investorName || r.fundName || r.clientName) && (
              <p className="text-sm">
                {[r.investorName, r.fundName, r.clientName].filter(Boolean).join(" · ")}
              </p>
            )}
            {r.changes?.length ? (
              <dl className="grid grid-cols-1 gap-x-6 gap-y-2 rounded bg-muted p-3 text-sm sm:grid-cols-[max-content_1fr]">
                {r.changes.map((c: { label: string; value: string }, i: number) => (
                  <div key={i} className="contents">
                    <dt className="text-muted-foreground">{c.label}</dt>
                    <dd className="font-medium break-words">{c.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">No change details recorded.</p>
            )}
            {r.note && <p className="text-xs text-muted-foreground">Note: {r.note}</p>}
            {["pending", "failed"].includes(r.status) && <div className="space-y-2">
              {r.mine && <p className="text-xs text-muted-foreground">You prepared this change. Approving here is a separate step and will be logged as self-approved.</p>}
              <div className="flex gap-2">
                <Button size="sm" onClick={() => act(r.id, "approve")}>Approve & save</Button>
                <Button size="sm" variant="outline" onClick={() => act(r.id, "reject")}>Reject</Button>
              </div>
            </div>}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
