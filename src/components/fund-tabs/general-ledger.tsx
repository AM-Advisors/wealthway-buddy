import { useState } from "react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fundLedgerFn } from "@/lib/fund-books.functions";
import { ledgerCsv, type LedgerAccount } from "@/lib/fund-ledger-model";
import { isAllTime, LEDGER_GROUPS, type FinancialSnapshot } from "@/lib/fund-statements-model";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ShareFinancialsButton } from "./financial-share";
import { LedgerGroups, LedgerSummary, PeriodBar, useFundPeriod } from "./financial-tables";
import { fmtDate, usd } from "./shared";

/** Read-only general ledger built from the fund's bookkeeping, asset list and liabilities. Entries are made in Bookkeeping. */
export function GeneralLedger({
  fundId,
  staff,
  onOpenBookkeeping,
  links = true,
}: {
  fundId: string;
  staff: boolean;
  onOpenBookkeeping?: () => void;
  links?: boolean;
}) {
  const load = useServerFn(fundLedgerFn);
  const [period, setPeriod] = useFundPeriod(fundId);
  const [corrections, setCorrections] = useState(false);
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("all");
  const [pdfBusy, setPdfBusy] = useState(false);
  const q = useQuery({
    queryKey: ["fund-ledger", fundId, period.start, period.end],
    queryFn: () => load({ data: { fundId, ...period } }),
    enabled: period.start <= period.end,
  });
  const d = q.data;
  const download = () => {
    if (!d) return;
    const url = URL.createObjectURL(
      new Blob([ledgerCsv(d.accounts as LedgerAccount[])], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = isAllTime(period.start)
      ? "general-ledger-all-time.csv"
      : `general-ledger-${period.start}-to-${period.end}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  // Read-only viewers such as auditors have no fund workspace to link into, so they get plain text.
  const bankLink = (label: string) =>
    !links ? (
      <span>{label}</span>
    ) : staff ? (
      <Link
        to="/ops/fund/$fundId"
        params={{ fundId }}
        search={{ tab: "transactions" }}
        resetScroll={false}
        className="underline"
      >
        {label}
      </Link>
    ) : (
      <Link
        to="/client/funds/$fundId"
        params={{ fundId }}
        search={{ tab: "transactions" }}
        resetScroll={false}
        className="underline"
      >
        {label}
      </Link>
    );
  const tabLink = (tab: "assets", label: string) =>
    !links ? (
      <span>{label}</span>
    ) : staff ? (
      <Link
        to="/ops/fund/$fundId"
        params={{ fundId }}
        search={{ tab }}
        resetScroll={false}
        className="underline"
      >
        {label}
      </Link>
    ) : (
      <Link
        to="/client/funds/$fundId"
        params={{ fundId }}
        search={{ tab }}
        resetScroll={false}
        className="underline"
      >
        {label}
      </Link>
    );

  const pdf = async () => {
    if (!d) return;
    setPdfBusy(true);
    try {
      const snapshot: FinancialSnapshot = {
        version: 1,
        fundName: d.fundName,
        start: d.start,
        end: d.end,
        preparedAt: new Date().toISOString(),
        statements: null,
        ledger: {
          accounts: d.accounts as LedgerAccount[],
          agrees: d.agrees,
          differenceCents: d.differenceCents,
          register: d.register,
        },
      };
      await (
        await import("@/lib/financial-copy-pdf")
      ).downloadFinancialPdf(snapshot, "Draft, live from the books");
    } catch {
      toast.error("The PDF could not be made. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  };
  const nothing = !d || d.accounts.every((a) => a.lines.length === 0 && a.openingCents === 0);

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 space-y-0">
          <div className="min-w-0">
            <CardTitle className="text-lg">General ledger</CardTitle>
            <CardDescription>
              Every account for the period, built from the fund's bookkeeping entries. It is
              read-only:{" "}
              {onOpenBookkeeping ? (
                <button type="button" className="underline" onClick={onOpenBookkeeping}>
                  add or correct entries in Bookkeeping
                </button>
              ) : (
                "entries are added or corrected in Bookkeeping"
              )}
              .
            </CardDescription>
          </div>
          {links ? (
            <div className="shrink-0">
              <ShareFinancialsButton fundId={fundId} period={period} start="ledger" />
            </div>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-5">
          <PeriodBar value={period} onChange={setPeriod} idPrefix="gl" showAllTime />
          {period.start > period.end ? null : q.isLoading ? (
            <p className="text-base text-muted-foreground">Loading the ledger…</p>
          ) : q.error || !d ? (
            <p role="alert" className="text-base text-destructive">
              {(q.error as Error | null)?.message ?? "The ledger couldn't load. Please try again."}
            </p>
          ) : (
            <>
              <LedgerSummary
                accounts={d.accounts as LedgerAccount[]}
                agrees={d.agrees}
                differenceCents={d.differenceCents}
              />
              {d.transfersLeftOut > 0 ? (
                <p className="text-sm text-muted-foreground">
                  {d.transfersLeftOut} transfer{" "}
                  {d.transfersLeftOut === 1 ? "entry is" : "entries are"} left out because transfers
                  are not income or cash movement in the books.
                </p>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto_auto_auto] sm:items-end">
                <div className="space-y-1">
                  <Label htmlFor="gl-search">Search entries</Label>
                  <Input
                    id="gl-search"
                    type="search"
                    autoComplete="off"
                    placeholder="Description, vendor, category or amount"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="gl-group">Show</Label>
                  <Select value={group} onValueChange={setGroup}>
                    <SelectTrigger id="gl-group">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All accounts</SelectItem>
                      {LEDGER_GROUPS.map((g) => (
                        <SelectItem key={g.key} value={g.key}>
                          {g.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline">Filters{corrections ? " (1)" : ""}</Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuCheckboxItem
                      checked={corrections}
                      onCheckedChange={(v) => setCorrections(Boolean(v))}
                    >
                      Show corrections (voided entries)
                    </DropdownMenuCheckboxItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button variant="outline" disabled={nothing} onClick={download}>
                  Spreadsheet
                </Button>
                <Button variant="outline" disabled={nothing || pdfBusy} onClick={pdf}>
                  {pdfBusy ? "Preparing…" : "PDF"}
                </Button>
              </div>
              <LedgerGroups
                accounts={d.accounts as LedgerAccount[]}
                query={search}
                showVoided={corrections}
                group={group}
                source={(bankTransactionId) =>
                  bankTransactionId ? bankLink("Bank activity") : "Entered in Bookkeeping"
                }
              />
            </>
          )}
        </CardContent>
      </Card>

      {d ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">
              Investments and liabilities as of {fmtDate(d.end)}
            </CardTitle>
            <CardDescription>
              These come from the fund's asset list and recorded liabilities, not from bank entries.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {(
                [
                  ["Investments at cost", d.register.investmentsCostCents],
                  ["Change in value", d.register.changeInValueCents],
                  ["Investments at approved value", d.register.investmentsValueCents],
                  ["Liabilities", d.register.liabilitiesCents],
                  ["Net assets", d.register.netAssetsCents],
                ] as [string, number][]
              ).map(([l, v]) => (
                <div key={l}>
                  <dt className="text-sm text-muted-foreground">{l}</dt>
                  <dd className="text-base font-medium">{usd(v)}</dd>
                </div>
              ))}
            </dl>
            {d.register.purchasesVsAssetListCents !== 0 ? (
              <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                Investment purchases in Bookkeeping differ from the cost on the asset list by{" "}
                {usd(Math.abs(d.register.purchasesVsAssetListCents))}. Check that every purchase is
                entered and every asset has its cost. {tabLink("assets", "Open assets")}
              </p>
            ) : null}
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <h3 className="text-sm font-medium">
                  Assets held · {tabLink("assets", "open assets")}
                </h3>
                {d.register.assets.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">No assets recorded.</p>
                ) : (
                  <ul className="mt-2 divide-y rounded-md border text-sm">
                    {d.register.assets.map((a) => (
                      <li key={a.id} className="flex flex-wrap justify-between gap-2 p-2">
                        <span>{a.name}</span>
                        <span className="text-muted-foreground">
                          Cost {usd(a.costCents)} ·{" "}
                          {a.valueCents == null
                            ? "no approved value, cost used"
                            : `value ${usd(a.valueCents)}${a.valueDate ? ` as of ${fmtDate(a.valueDate)}` : ""}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3 className="text-sm font-medium">Liabilities still open</h3>
                {d.register.liabilities.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">No open liabilities.</p>
                ) : (
                  <ul className="mt-2 divide-y rounded-md border text-sm">
                    {d.register.liabilities.map((l) => (
                      <li key={l.id} className="flex flex-wrap justify-between gap-2 p-2">
                        <span>{l.description || "Liability"}</span>
                        <span className="text-muted-foreground">
                          {usd(l.amountCents)} · since {fmtDate(l.incurredOn)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
