import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { FinancialSnapshot } from "@/lib/fund-statements-model";
import { periodLabel } from "@/lib/fund-statements-model";
import { LedgerGroups, LedgerSummary, StatementHeader, StatementTable } from "./financial-tables";
import { fmtDate } from "./shared";

/** A fixed shared copy, read-only: the statements and/or ledger exactly as they stood when it was prepared. */
export function FinancialCopyView({
  snapshot,
  status,
  fullLedger,
}: {
  snapshot: FinancialSnapshot;
  status: string;
  fullLedger: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const v = snapshot.statements;
  const range = periodLabel(snapshot.start, snapshot.end);
  const tabs = [
    ...(v ? (["balance", "income", "capital"] as const) : []),
    ...(snapshot.ledger ? (["ledger"] as const) : []),
  ];
  async function pdf() {
    setBusy(true);
    try {
      const { downloadFinancialPdf } = await import("@/lib/financial-copy-pdf");
      await downloadFinancialPdf(snapshot, status);
    } catch {
      toast.error("The PDF could not be made. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="min-w-0 text-sm text-muted-foreground">
          Prepared {fmtDate(snapshot.preparedAt)}. This copy is fixed and does not change when the
          books change.
        </p>
        <Button variant="outline" size="sm" className="shrink-0" disabled={busy} onClick={pdf}>
          {busy ? "Preparing…" : "Download PDF"}
        </Button>
      </div>
      <Tabs defaultValue={tabs[0] ?? "balance"}>
        <TabsList className="flex h-auto flex-wrap justify-start">
          {v ? <TabsTrigger value="balance">Balance sheet</TabsTrigger> : null}
          {v ? <TabsTrigger value="income">Income statement</TabsTrigger> : null}
          {v ? <TabsTrigger value="capital">Changes in capital</TabsTrigger> : null}
          {snapshot.ledger ? <TabsTrigger value="ledger">General ledger</TabsTrigger> : null}
        </TabsList>
        {v ? (
          <>
            <TabsContent value="balance" className="space-y-3">
              <StatementHeader
                fundName={snapshot.fundName}
                title="Balance sheet"
                period={`As of ${fmtDate(v.end)}`}
                status={status}
              />
              <StatementTable
                rows={v.balanceSheet}
                currentLabel={fmtDate(v.end)}
                priorLabel={v.prior ? fmtDate(v.prior.end) : "Earlier period"}
              />
            </TabsContent>
            <TabsContent value="income" className="space-y-3">
              <StatementHeader
                fundName={snapshot.fundName}
                title="Income statement"
                period={range}
                status={status}
              />
              <StatementTable
                rows={v.incomeStatement}
                currentLabel="This period"
                priorLabel="Earlier period"
              />
            </TabsContent>
            <TabsContent value="capital" className="space-y-3">
              <StatementHeader
                fundName={snapshot.fundName}
                title="Changes in partners' capital"
                period={range}
                status={status}
              />
              <StatementTable
                rows={v.changesInCapital}
                currentLabel="This period"
                priorLabel="Earlier period"
              />
            </TabsContent>
          </>
        ) : null}
        {snapshot.ledger ? (
          <TabsContent value="ledger" className="space-y-4">
            <StatementHeader
              fundName={snapshot.fundName}
              title="General ledger"
              period={range}
              status={status}
            />
            <LedgerSummary
              accounts={snapshot.ledger.accounts}
              agrees={snapshot.ledger.agrees}
              differenceCents={snapshot.ledger.differenceCents}
            />
            {!fullLedger ? (
              <p className="text-sm text-muted-foreground">
                Contributions and distributions show their date and amount only, to keep each
                investor's details private.
              </p>
            ) : null}
            <LedgerGroups accounts={snapshot.ledger.accounts} showVoided={fullLedger} />
          </TabsContent>
        ) : null}
      </Tabs>
      {v ? (
        <p className="text-sm text-muted-foreground">
          {v.prior
            ? `Earlier period: ${fmtDate(v.prior.start)} to ${fmtDate(v.prior.end)}. `
            : "This copy covers every entry in the fund's books, so there is no earlier period. "}
          Investment values are kept as of today only, so earlier investment figures show as n/a.
        </p>
      ) : null}
    </div>
  );
}
