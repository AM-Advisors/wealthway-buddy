import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  addLiabilityFn,
  booksFiguresFn,
  fundLedgerFn,
  listLiabilitiesFn,
  saveStatementDraftFn,
  settleLiabilityFn,
} from "@/lib/fund-books.functions";
import type { LedgerAccount } from "@/lib/fund-ledger-model";
import { isAllTime, periodLabel, type FinancialSnapshot } from "@/lib/fund-statements-model";
import { CentsBarChart, CentsDonut } from "./charts";
import { ShareFinancialsButton, SharedCopies } from "./financial-share";
import {
  LedgerEntries,
  PeriodBar,
  StatementHeader,
  StatementTable,
  useFundPeriod,
  type Period,
} from "./financial-tables";
import { fmtDate, toCents, usd } from "./shared";

const KINDS: Record<string, string> = {
  accrued_expense: "Accrued expense",
  payable: "Bill to pay",
  loan: "Loan",
  management_fee_payable: "Management fee owed",
  other: "Other",
};
const today = () => new Date().toISOString().slice(0, 10);
const DRAFT = "Draft, live from the books";

/** The fund's financial statements, built from bookkeeping, approved asset values and recorded liabilities. Nothing is typed in. */
export function BooksStatements({
  fundId,
  readOnly = false,
  period,
}: {
  fundId: string;
  readOnly?: boolean;
  period?: Period | null;
}) {
  const qc = useQueryClient();
  const [range, setRange] = useFundPeriod(fundId);
  // Follows the period chosen for the reports above, so both read the same books for the same dates.
  useEffect(() => {
    if (period && period.start <= period.end) setRange({ start: period.start, end: period.end });
  }, [period?.start, period?.end]);
  const { start, end } = range;
  const build = useServerFn(booksFiguresFn);
  const save = useServerFn(saveStatementDraftFn);
  const [pdfBusy, setPdfBusy] = useState(false);
  const q = useQuery({
    queryKey: ["fund-books-figures", fundId, start, end],
    queryFn: () => build({ data: { fundId, start, end, taxYear: Number(end.slice(0, 4)) } }),
    enabled: start <= end,
  });
  const sm = useMutation({
    mutationFn: () =>
      save({
        data: {
          fundId,
          start,
          end,
          periodType:
            start.slice(5) === "01-01" && end.slice(5) === "12-31" ? "annual" : "quarterly",
        },
      }),
    onSuccess: () => toast.success("Saved as a draft statement package for Harmonious to review."),
    onError: (e: Error) => toast.error(e.message),
  });
  const f = q.data;
  const v = f?.view;
  const empty = !f || !f.entryCount;
  const fundName = f?.fundName ?? "Fund";
  const periodText = periodLabel(start, end);
  const entries = (category: string) => (
    <CategoryEntries fundId={fundId} period={range} category={category} />
  );
  async function pdf() {
    if (!f || !v) return;
    setPdfBusy(true);
    try {
      const snapshot: FinancialSnapshot = {
        version: 1,
        fundName,
        start,
        end,
        preparedAt: f.readAt,
        statements: v,
        ledger: null,
      };
      await (await import("@/lib/financial-copy-pdf")).downloadFinancialPdf(snapshot, DRAFT);
    } catch {
      toast.error("The PDF could not be made. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 space-y-0">
          <div className="min-w-0">
            <CardTitle className="text-lg">Financial statements</CardTitle>
            <CardDescription>
              Built from bookkeeping, approved asset values and the liabilities below. Click an
              income or expense line to see the entries behind it.
            </CardDescription>
          </div>
          {!readOnly ? (
            <div className="shrink-0">
              <ShareFinancialsButton fundId={fundId} period={range} start="statements" />
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-5">
          <PeriodBar value={range} onChange={setRange} idPrefix="statements" />
          {start > end ? null : q.isLoading ? (
            <p className="text-base text-muted-foreground">Loading the statements…</p>
          ) : q.error ? (
            <p role="alert" className="text-base text-destructive">
              {(q.error as Error).message}
            </p>
          ) : empty || !v ? (
            <p className="rounded-md border border-dashed p-4 text-base text-muted-foreground">
              {readOnly
                ? "No bookkeeping entries, assets or liabilities have been recorded for this period."
                : "The books are empty. Apply a bank statement or connect the bank on the Banking tab, and the statements build themselves."}
            </p>
          ) : (
            <Tabs defaultValue="balance">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <TabsList className="flex h-auto min-w-0 flex-wrap justify-start">
                  <TabsTrigger value="balance">Balance sheet</TabsTrigger>
                  <TabsTrigger value="income">Income statement</TabsTrigger>
                  <TabsTrigger value="capital">Changes in capital</TabsTrigger>
                  <TabsTrigger value="charts">Charts</TabsTrigger>
                </TabsList>
                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                  <Button variant="outline" size="sm" disabled={pdfBusy} onClick={pdf}>
                    {pdfBusy ? "Preparing…" : "Download PDF"}
                  </Button>
                  {!readOnly ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={sm.isPending || isAllTime(start)}
                      title={
                        isAllTime(start)
                          ? "Choose a period with dates before saving a draft package."
                          : undefined
                      }
                      onClick={() => sm.mutate()}
                    >
                      Save as draft package
                    </Button>
                  ) : null}
                </div>
              </div>
              <TabsContent value="balance" className="mx-auto max-w-3xl space-y-3 pt-3">
                <StatementHeader
                  fundName={fundName}
                  title="Balance sheet"
                  period={`As of ${fmtDate(end)}`}
                  status={DRAFT}
                />
                <StatementTable
                  rows={v.balanceSheet}
                  currentLabel={fmtDate(end)}
                  priorLabel={v.prior ? fmtDate(v.prior.end) : "Earlier period"}
                />
              </TabsContent>
              <TabsContent value="income" className="mx-auto max-w-3xl space-y-3 pt-3">
                <StatementHeader
                  fundName={fundName}
                  title="Income statement"
                  period={periodText}
                  status={DRAFT}
                />
                <StatementTable
                  rows={v.incomeStatement}
                  currentLabel="This period"
                  priorLabel="Earlier period"
                  detail={entries}
                />
              </TabsContent>
              <TabsContent value="capital" className="mx-auto max-w-3xl space-y-3 pt-3">
                <StatementHeader
                  fundName={fundName}
                  title="Changes in partners' capital"
                  period={periodText}
                  status={DRAFT}
                />
                <StatementTable
                  rows={v.changesInCapital}
                  currentLabel="This period"
                  priorLabel="Earlier period"
                  detail={entries}
                />
                {v.capitalDifferenceCents !== 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Closing capital differs from partners' capital on the balance sheet by{" "}
                    {usd(Math.abs(v.capitalDifferenceCents))}. This is usually liabilities, or asset
                    purchases not yet entered in Bookkeeping.
                  </p>
                ) : null}
              </TabsContent>
              <TabsContent value="charts" className="grid gap-5 pt-3 lg:grid-cols-2">
                <div>
                  <p className="mb-1 text-base font-medium">Balance sheet by month</p>
                  <CentsBarChart
                    data={f.series}
                    xKey="label"
                    series={[
                      { key: "cash", label: "Cash" },
                      { key: "investments", label: "Investments" },
                      { key: "liabilities", label: "Liabilities" },
                    ]}
                  />
                </div>
                <div>
                  <p className="mb-1 text-base font-medium">
                    What the fund holds (as of {fmtDate(end)})
                  </p>
                  <CentsDonut
                    data={[
                      { name: "Cash", value: Math.max(0, f.statements.balanceSheet.cashCents) },
                      ...f.assets.map((a: { name: string; valueCents: number }) => ({
                        name: a.name,
                        value: a.valueCents,
                      })),
                    ]}
                  />
                </div>
              </TabsContent>
              <p className="mx-auto max-w-3xl pt-2 text-sm text-muted-foreground">
                {v.prior
                  ? `Earlier period: ${fmtDate(v.prior.start)} to ${fmtDate(v.prior.end)}. `
                  : "This period covers every entry in the fund's books, so there is no earlier period. "}
                Investment values are kept as of today only, so earlier investment figures show as
                n/a.
              </p>
            </Tabs>
          )}
        </CardContent>
      </Card>
      <SharedCopies fundId={fundId} />
      <Liabilities
        fundId={fundId}
        readOnly={readOnly}
        onChange={() => qc.invalidateQueries({ queryKey: ["fund-books-figures", fundId] })}
      />
    </div>
  );
}

/** The ledger entries behind one statement line, read from the same general ledger. */
function CategoryEntries({
  fundId,
  period,
  category,
}: {
  fundId: string;
  period: Period;
  category: string;
}) {
  const load = useServerFn(fundLedgerFn);
  const q = useQuery({
    queryKey: ["fund-ledger", fundId, period.start, period.end],
    queryFn: () => load({ data: { fundId, ...period } }),
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading entries…</p>;
  if (q.error || !q.data)
    return (
      <p role="alert" className="text-sm text-destructive">
        {(q.error as Error | null)?.message ?? "The entries couldn't load."}
      </p>
    );
  const account = (q.data.accounts as LedgerAccount[]).find((a) => a.key === category);
  if (!account) return <p className="text-sm text-muted-foreground">No entries in this period.</p>;
  return <LedgerEntries account={account} />;
}

function Liabilities({
  fundId,
  readOnly,
  onChange,
}: {
  fundId: string;
  readOnly: boolean;
  onChange: () => void;
}) {
  const qc = useQueryClient();
  const list = useServerFn(listLiabilitiesFn),
    add = useServerFn(addLiabilityFn),
    settle = useServerFn(settleLiabilityFn);
  const key = ["fund-liabilities", fundId];
  const q = useQuery({ queryKey: key, queryFn: () => list({ data: { fundId } }) });
  const [v, setV] = useState({
    description: "",
    kind: "accrued_expense",
    amount: "",
    incurredOn: today(),
  });
  const done = () => {
    qc.invalidateQueries({ queryKey: key });
    onChange();
  };
  const am = useMutation({
    mutationFn: () =>
      add({
        data: {
          fundId,
          description: v.description,
          kind: v.kind as "accrued_expense",
          amountCents: toCents(v.amount) ?? 0,
          incurredOn: v.incurredOn,
          note: null,
        },
      }),
    onSuccess: () => {
      setV({ ...v, description: "", amount: "" });
      done();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const sm = useMutation({
    mutationFn: (id: string) => settle({ data: { fundId, id, settledOn: today() } }),
    onSuccess: done,
    onError: (e: Error) => toast.error(e.message),
  });
  const ok = v.description.trim() && (toCents(v.amount) ?? 0) > 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Liabilities</CardTitle>
        <CardDescription>
          {readOnly
            ? "Recorded unpaid bills, accrued fees and loans. Settled items remain on earlier balance sheets."
            : "What the fund owes: unpaid bills, accrued fees and loans. They reduce net assets on the balance sheet until marked paid."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!readOnly && (
          <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end">
            <Input
              aria-label="Description"
              placeholder="Description (e.g. Audit fee accrued)"
              value={v.description}
              onChange={(e) => setV({ ...v, description: e.target.value })}
            />
            <Select value={v.kind} onValueChange={(k) => setV({ ...v, kind: k })}>
              <SelectTrigger aria-label="Type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(KINDS).map(([k, l]) => (
                  <SelectItem key={k} value={k}>
                    {l}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              aria-label="Amount"
              inputMode="decimal"
              placeholder="Amount $"
              value={v.amount}
              onChange={(e) => setV({ ...v, amount: e.target.value })}
            />
            <Input
              aria-label="Since"
              type="date"
              value={v.incurredOn}
              onChange={(e) => setV({ ...v, incurredOn: e.target.value })}
            />
            <Button disabled={!ok || am.isPending} onClick={() => am.mutate()}>
              Add
            </Button>
          </div>
        )}
        {q.data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-base">
              <thead className="text-left text-sm text-muted-foreground">
                <tr>
                  <th className="py-2 font-medium">Description</th>
                  <th className="font-medium">Type</th>
                  <th className="font-medium">Since</th>
                  <th className="text-right font-medium">Amount</th>
                  <th>
                    <span className="sr-only">Status</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {q.data.map(
                  (l: {
                    id: string;
                    description: string;
                    kind: string;
                    incurred_on: string;
                    amount_cents: number;
                    settled_on: string | null;
                  }) => (
                    <tr key={l.id} className="border-t">
                      <td className="py-2">{l.description}</td>
                      <td>{KINDS[l.kind] ?? l.kind}</td>
                      <td className="whitespace-nowrap">{fmtDate(l.incurred_on)}</td>
                      <td className="text-right tabular-nums">{usd(Number(l.amount_cents))}</td>
                      <td className="text-right">
                        {l.settled_on ? (
                          <Badge variant="outline">Paid {fmtDate(l.settled_on)}</Badge>
                        ) : !readOnly ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={sm.isPending}
                            onClick={() => sm.mutate(l.id)}
                          >
                            Mark paid
                          </Button>
                        ) : (
                          <span className="text-sm text-muted-foreground">Open</span>
                        )}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-base text-muted-foreground">No liabilities recorded.</p>
        )}
      </CardContent>
    </Card>
  );
}
