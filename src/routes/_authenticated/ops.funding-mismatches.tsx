import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";

import { FundingMismatchList } from "@/components/funding-mismatch-report";
import { Button } from "@/components/ui/button";
import { fundingMismatchReportFn } from "@/lib/funding-mismatch.functions";

const TITLE = "Funding mismatches | Harmonious Operations";
const DESCRIPTION = "Read-only check of where money-received records disagree across bank matches, approvals, accounting and investor funding.";

export const Route = createFileRoute("/_authenticated/ops/funding-mismatches")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: FundingMismatchesPage,
});

function FundingMismatchesPage() {
  const load = useServerFn(fundingMismatchReportFn);
  const q = useQuery({ queryKey: ["funding-mismatches"], queryFn: () => load(), retry: false, staleTime: 5 * 60_000 });
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl">Funding mismatches</h1>
          <p className="text-base text-muted-foreground">
            A read-only check. It lists places where one record says money was received and a connected record does not. Nothing on this page changes a record.
          </p>
        </div>
        <Button variant="outline" onClick={() => void q.refetch()} disabled={q.isFetching}>
          {q.isFetching ? "Checking" : "Check again"}
        </Button>
      </div>
      {q.error && <p role="alert" className="text-destructive">{(q.error as Error).message}</p>}
      {q.isLoading && <p role="status">Checking funding records.</p>}
      {q.data && <FundingMismatchList rows={q.data.rows} checkedAt={q.data.checkedAt} />}
    </div>
  );
}
