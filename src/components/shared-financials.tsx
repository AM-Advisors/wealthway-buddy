import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CopyDialog } from "@/components/fund-tabs/financial-share";
import { fmtDate } from "@/components/fund-tabs/shared";
import { periodLabel } from "@/lib/fund-statements-model";
import { myFinancialSharesFn } from "@/lib/fund-shares.functions";

function useMyCopies() {
  const load = useServerFn(myFinancialSharesFn);
  return useQuery({ queryKey: ["my-financial-shares"], queryFn: () => load(), retry: false });
}

/** On the investor's Reports page: says when a fund has shared its financials, and where to read them. */
export function SharedFinancialsNotice() {
  const q = useMyCopies();
  const count = q.data?.shares.length ?? 0;
  if (!count) return null;
  const unread = q.data?.shares.filter((s) => !s.opened).length ?? 0;
  return (
    <Card>
      <CardContent className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4">
        <p className="min-w-0 text-base">
          {unread > 0
            ? `${unread} new fund ${unread === 1 ? "financial copy has" : "financial copies have"} been shared with you.`
            : "Financial statements your funds have shared with you."}
        </p>
        <Button asChild className="shrink-0">
          <Link to="/financial-copies">Open fund financials</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

/** Every fixed copy shared with the signed-in person: fund managers, auditors and investors alike. */
export function SharedFinancialsPage({ openId }: { openId?: string | undefined }) {
  const q = useMyCopies();
  const [viewing, setViewing] = useState<string | null>(openId ?? null);
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-semibold">Fund financials</h1>
        <p className="text-base text-muted-foreground">
          Financial statements and ledgers that a fund has shared with you. Each one is a fixed copy
          from the date it was prepared.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Shared with you</CardTitle>
          <CardDescription>Open a copy to read it or download a PDF.</CardDescription>
        </CardHeader>
        <CardContent>
          {q.isPending ? (
            <p className="text-base text-muted-foreground">Loading…</p>
          ) : q.error ? (
            <p role="alert" className="text-base text-destructive">
              {(q.error as Error).message}
            </p>
          ) : q.data.shares.length === 0 ? (
            <p className="rounded-md border border-dashed p-4 text-base text-muted-foreground">
              Nothing has been shared with you yet.
            </p>
          ) : (
            <ul className="divide-y rounded-md border">
              {q.data.shares.map((s) => (
                <li
                  key={s.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-base font-medium">{s.fundName}</p>
                    <p className="text-sm text-muted-foreground">
                      {s.what} · {periodLabel(s.start, s.end)}
                      {s.approvedAt ? ` · shared ${fmtDate(s.approvedAt)}` : ""}
                    </p>
                    {s.note ? (
                      <p className="text-sm text-muted-foreground">Note: {s.note}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!s.opened ? <Badge>New</Badge> : null}
                    <Button size="sm" variant="outline" onClick={() => setViewing(s.id)}>
                      Open
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <CopyDialog
        shareId={viewing}
        onClose={() => {
          setViewing(null);
          void q.refetch();
        }}
      />
    </div>
  );
}
