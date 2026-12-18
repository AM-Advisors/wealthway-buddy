import { Link } from "@tanstack/react-router";

import { TestInvestorBadge } from "@/components/test-investor-control";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MISMATCH_COPY, MISMATCH_KINDS, type MismatchRow } from "@/lib/funding-mismatch-model";

const money = (cents: number | null) =>
  cents == null ? "" : (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Read-only list. It shows where records disagree; nothing here changes a record. */
export function FundingMismatchList({ rows, checkedAt, linkFunds = true }: { rows: MismatchRow[]; checkedAt?: string | null; linkFunds?: boolean }) {
  return (
    <section aria-label="Funding mismatches" className="space-y-4">
      <p role="status" className="text-base">
        {rows.length === 0
          ? "No mismatches found. Every funding record checked agrees."
          : `${rows.length} record${rows.length === 1 ? "" : "s"} to review.`}
        {checkedAt ? ` Checked ${new Date(checkedAt).toLocaleString()}.` : ""}
      </p>
      {MISMATCH_KINDS.map((kind) => {
        const list = rows.filter((r) => r.kind === kind);
        if (list.length === 0) return null;
        const copy = MISMATCH_COPY[kind];
        return (
          <Card key={kind}>
            <CardHeader>
              <CardTitle className="text-xl">{copy.title} ({list.length})</CardTitle>
              <CardDescription className="text-base">{copy.meaning} <span className="text-foreground">Next step: {copy.next}</span></CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {list.map((r) => (
                  <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-base font-medium">
                        {r.investorName} {r.testInvestor && <TestInvestorBadge />}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {linkFunds ? (
                          <Link to="/admin/fund/$fundId" params={{ fundId: r.fundId }} className="underline">{r.fundName}</Link>
                        ) : r.fundName}
                        {r.date ? ` · ${r.date}` : ""} · {r.detail}
                      </p>
                    </div>
                    <p className="shrink-0 text-base font-medium tabular-nums">{money(r.amountCents)}</p>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}
