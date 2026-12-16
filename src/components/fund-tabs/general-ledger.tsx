import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fundLedgerFn } from "@/lib/fund-books.functions";
import { LEDGER_KIND_LABELS, ledgerCsv, type LedgerAccount } from "@/lib/fund-ledger-model";
import { fmtDate, usd } from "./shared";

const iso = (d: Date) => d.toISOString().slice(0, 10);
function presets() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const q = Math.floor(now.getUTCMonth() / 3);
  return [
    { label: "This quarter", start: iso(new Date(Date.UTC(y, q * 3, 1))), end: iso(now) },
    {
      label: "Last quarter",
      start: iso(new Date(Date.UTC(y, q * 3 - 3, 1))),
      end: iso(new Date(Date.UTC(y, q * 3, 0))),
    },
    { label: "Year to date", start: `${y}-01-01`, end: iso(now) },
    { label: "Last year", start: `${y - 1}-01-01`, end: `${y - 1}-12-31` },
  ];
}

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
  const options = presets();
  const [period, setPeriod] = useState({ start: options[2]!.start, end: options[2]!.end });
  const [open, setOpen] = useState<string | null>(null);
  const [corrections, setCorrections] = useState(false);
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
    a.download = `general-ledger-${period.start}-to-${period.end}.csv`;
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

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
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
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
              {options.map((o) => (
                <Button
                  key={o.label}
                  size="sm"
                  variant={o.start === period.start && o.end === period.end ? "default" : "outline"}
                  onClick={() => setPeriod({ start: o.start, end: o.end })}
                >
                  {o.label}
                </Button>
              ))}
            </div>
            <div className="space-y-1">
              <Label htmlFor="gl-from">From</Label>
              <Input
                id="gl-from"
                type="date"
                value={period.start}
                onChange={(e) => setPeriod({ ...period, start: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gl-to">To</Label>
              <Input
                id="gl-to"
                type="date"
                value={period.end}
                onChange={(e) => setPeriod({ ...period, end: e.target.value })}
              />
            </div>
            <Button
              variant="outline"
              disabled={!d || d.accounts.every((a) => a.lines.length === 0 && a.openingCents === 0)}
              onClick={download}
            >
              Download spreadsheet
            </Button>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={corrections}
              onChange={(e) => setCorrections(e.target.checked)}
            />{" "}
            Show corrections (voided entries)
          </label>

          {period.start > period.end ? (
            <p role="alert" className="text-sm text-destructive">
              The start date must be on or before the end date.
            </p>
          ) : q.isLoading ? (
            <p className="text-base text-muted-foreground">Loading the ledger…</p>
          ) : q.error || !d ? (
            <p role="alert" className="text-sm text-destructive">
              {(q.error as Error | null)?.message ?? "The ledger couldn't load. Please try again."}
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2">Account</th>
                      <th>Type</th>
                      <th className="text-right">Opening</th>
                      <th className="text-right">Money in</th>
                      <th className="text-right">Money out</th>
                      <th className="text-right">Closing</th>
                      <th>
                        <span className="sr-only">Entries</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.accounts.map((a) => {
                      const lines = a.lines.filter((l) => corrections || !l.voided);
                      return [
                        <tr key={a.key} className="border-t">
                          <td className="py-2 font-medium">{a.name}</td>
                          <td>{LEDGER_KIND_LABELS[a.kind]}</td>
                          <td className="text-right">{usd(a.openingCents)}</td>
                          <td className="text-right">{usd(a.inCents)}</td>
                          <td className="text-right">{usd(a.outCents)}</td>
                          <td className="text-right font-medium">{usd(a.closingCents)}</td>
                          <td className="text-right">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-expanded={open === a.key}
                              disabled={lines.length === 0}
                              onClick={() => setOpen(open === a.key ? null : a.key)}
                            >
                              {open === a.key ? "Hide" : `Entries (${lines.length})`}
                            </Button>
                          </td>
                        </tr>,
                        open === a.key ? (
                          <tr key={`${a.key}-lines`}>
                            <td colSpan={7} className="bg-muted/30 p-3">
                              <table className="w-full text-sm">
                                <thead className="text-left text-xs text-muted-foreground">
                                  <tr>
                                    <th className="py-1">Date</th>
                                    <th>Description</th>
                                    <th className="text-right">In</th>
                                    <th className="text-right">Out</th>
                                    <th className="text-right">Balance</th>
                                    <th>Source</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr className="border-t">
                                    <td className="py-1" colSpan={4}>
                                      Opening balance
                                    </td>
                                    <td className="text-right">{usd(a.openingCents)}</td>
                                    <td />
                                  </tr>
                                  {lines.map((l) => (
                                    <tr
                                      key={l.id}
                                      className={`border-t ${l.voided ? "text-muted-foreground line-through" : ""}`}
                                    >
                                      <td className="py-1">{fmtDate(l.date)}</td>
                                      <td className="break-words">
                                        {l.description || l.category}
                                        {a.key === "cash" || a.key === "investments"
                                          ? ` · ${l.category}`
                                          : ""}
                                        {l.voided ? (
                                          <span className="no-underline">
                                            {" "}
                                            <Badge variant="outline">
                                              Voided{l.voidReason ? `: ${l.voidReason}` : ""}
                                            </Badge>
                                          </span>
                                        ) : null}
                                      </td>
                                      <td className="text-right">
                                        {l.inCents ? usd(l.inCents) : ""}
                                      </td>
                                      <td className="text-right">
                                        {l.outCents ? usd(l.outCents) : ""}
                                      </td>
                                      <td className="text-right">
                                        {l.balanceCents == null ? "" : usd(l.balanceCents)}
                                      </td>
                                      <td>
                                        {l.bankTransactionId
                                          ? bankLink("Bank activity")
                                          : "Entered in Bookkeeping"}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </td>
                          </tr>
                        ) : null,
                      ];
                    })}
                  </tbody>
                </table>
              </div>
              <p
                className={`text-sm ${d.agrees ? "text-muted-foreground" : "text-destructive"}`}
                role={d.agrees ? undefined : "alert"}
              >
                {d.agrees
                  ? "Totals agree: closing cash equals everything received less everything paid out."
                  : `Totals do not agree by ${usd(Math.abs(d.differenceCents))}. Please tell Harmonious.`}
                {d.transfersLeftOut > 0
                  ? ` ${d.transfersLeftOut} transfer ${d.transfersLeftOut === 1 ? "entry is" : "entries are"} left out because transfers are not income or cash movement in the books.`
                  : ""}
              </p>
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
