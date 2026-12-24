import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { booksFiguresFn } from "@/lib/fund-books.functions";
import type { BooksWarning } from "@/lib/fund-ledger-model";

const FIX_LABEL: Record<BooksWarning["fix"], string> = {
  statements: "Open statement review",
  transactions: "Open bank activity",
  assets: "Open assets",
};

/** What is unfinished in the books, with a link to fix each item. Warnings only: nothing is blocked. */
export function BooksStatus({
  fundId,
  staff,
  warnings,
}: {
  fundId: string;
  staff: boolean;
  warnings: BooksWarning[];
}) {
  if (warnings.length === 0)
    return (
      <p className="rounded-md border bg-muted/40 p-3 text-sm">
        Books status: nothing is waiting. Statements are applied, bank lines are assigned and asset
        values are current.
      </p>
    );
  return (
    <div
      role="status"
      className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
    >
      <p className="font-medium">
        Books status: {warnings.length} {warnings.length === 1 ? "item" : "items"} to finish
      </p>
      <ul className="mt-2 space-y-1">
        {warnings.map((w) => (
          <li key={w.key} className="flex flex-wrap items-center justify-between gap-2">
            <span>{w.text}</span>
            {staff ? (
              <Link
                to="/ops/fund/$fundId"
                params={{ fundId }}
                search={{ tab: w.fix }}
                resetScroll={false}
                className="underline"
              >
                {FIX_LABEL[w.fix]}
              </Link>
            ) : (
              <Link
                to="/client/funds/$fundId"
                params={{ fundId }}
                search={{ tab: w.fix }}
                resetScroll={false}
                className="underline"
              >
                {FIX_LABEL[w.fix]}
              </Link>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs">
        Reports can still be built. Harmonious sees these notes on the draft.
      </p>
    </div>
  );
}

/** Books status for the year to date, for the Summary section. */
export function BooksStatusSummary({ fundId, staff }: { fundId: string; staff: boolean }) {
  const load = useServerFn(booksFiguresFn);
  const end = new Date().toISOString().slice(0, 10);
  const start = `${end.slice(0, 4)}-01-01`;
  const q = useQuery({
    queryKey: ["fund-books-figures", fundId, start, end],
    queryFn: () => load({ data: { fundId, start, end, taxYear: Number(end.slice(0, 4)) } }),
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Checking the books…</p>;
  if (q.error || !q.data)
    return (
      <p role="alert" className="text-sm text-destructive">
        Books status couldn't load. Please try again.
      </p>
    );
  return <BooksStatus fundId={fundId} staff={staff} warnings={q.data.status as BooksWarning[]} />;
}
