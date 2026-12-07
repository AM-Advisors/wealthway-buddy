import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { managerInvestorTodosFn } from "@/lib/manager-investor-todos.functions";
import type { ManagerInvestorTodo } from "@/lib/manager-investor-todos-model";
import { useInvestorRecordRoute } from "@/lib/use-investor-record-route";

/** Everything waiting on a fund's investors, in one list the manager can work through. */
export function ManagerInvestorTodoList({ fundId, title, hideWhenEmpty = false, collapsible = false }: { fundId: string; title?: string; hideWhenEmpty?: boolean; collapsible?: boolean }) {
  const [open, setOpen] = useState(!collapsible);
  const load = useServerFn(managerInvestorTodosFn);
  const recordTo = useInvestorRecordRoute();
  const q = useQuery({
    queryKey: ["manager-investor-todos", fundId],
    queryFn: () => load({ data: { fundId } }),
    retry: false,
    refetchInterval: 60_000,
  });
  const items = (q.data?.items ?? []) as ManagerInvestorTodo[];
  const byInvestor = new Map<string, ManagerInvestorTodo[]>();
  for (const it of items) {
    const list = byInvestor.get(it.investorName) ?? [];
    list.push(it);
    byInvestor.set(it.investorName, list);
  }
  if (hideWhenEmpty && !q.isLoading && !q.isError && items.length === 0) return null;
  const toSign = items.filter((it) => it.kind === "countersign" || it.kind === "signature" || it.kind === "admission").length;
  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle className="text-base">
          <button type="button" onClick={() => collapsible && setOpen((o) => !o)} aria-expanded={open} disabled={!collapsible} className="flex w-full items-center justify-between gap-2 text-left disabled:cursor-default">
          <span className="min-w-0">{title ?? "To dos across investors"}</span>
          <span className="flex shrink-0 items-center gap-1">
            {toSign > 0 ? <Badge>{toSign} to sign or approve</Badge> : null}
            {items.length > 0 ? <Badge variant="secondary">{items.length} open</Badge> : null}
            {collapsible ? <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} /> : null}
          </span>
          </button>
        </CardTitle>
        {open && <CardDescription>
          Everything waiting on this fund's investors, in one list. Open an investor to take care of it.
        </CardDescription>}
      </CardHeader>
      {open && <CardContent className="space-y-3">
        {q.isError ? <p className="text-sm text-destructive">{(q.error as any)?.message ?? "Could not load the to-do list."}</p> : null}
        {q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
        {!q.isLoading && !q.isError && items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing waiting on investors right now.</p>
        ) : null}
        {[...byInvestor.entries()].map(([name, list]) => (
          <div key={name} className="rounded-md border p-3">
            <p className="text-sm font-medium">{name}</p>
            <ul className="mt-1 space-y-1">
              {list.map((it, i) => (
                <li key={`${it.onboardingId}-${it.kind}-${i}`}>
                  <Link
                    to={recordTo}
                    params={{ fundId, onboardingId: it.onboardingId }}
                    className="text-sm text-primary underline-offset-2 hover:underline"
                  >
                    {it.label}
                    {it.detail ? <span className="text-muted-foreground"> · {it.detail}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </CardContent>}
    </Card>
  );
}
