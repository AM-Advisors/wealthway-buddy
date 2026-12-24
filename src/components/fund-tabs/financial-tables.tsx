import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { LEDGER_KIND_LABELS, type LedgerAccount } from "@/lib/fund-ledger-model";
import {
  ALL_TIME_START,
  filterLedgerLines,
  groupLedger,
  isAllTime,
  statementMoney,
  type StatementRow,
} from "@/lib/fund-statements-model";
import { fmtDate } from "./shared";

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export function periodPresets(now = new Date()) {
  const y = now.getUTCFullYear();
  const q = Math.floor(now.getUTCMonth() / 3);
  return [
    { label: "This quarter", start: isoDay(new Date(Date.UTC(y, q * 3, 1))), end: isoDay(now) },
    {
      label: "Last quarter",
      start: isoDay(new Date(Date.UTC(y, q * 3 - 3, 1))),
      end: isoDay(new Date(Date.UTC(y, q * 3, 0))),
    },
    { label: "Year to date", start: `${y}-01-01`, end: isoDay(now) },
    { label: "Last year", start: `${y - 1}-01-01`, end: `${y - 1}-12-31` },
  ];
}

export type Period = { start: string; end: string };

/** One period control for statements and the ledger: quick choices, optional all time, or custom dates. */
export function PeriodBar({
  value,
  onChange,
  idPrefix,
  showAllTime = false,
}: {
  value: Period;
  onChange: (p: Period) => void;
  idPrefix: string;
  /** Adds an "All time" choice covering every entry the fund has recorded. */
  showAllTime?: boolean;
}) {
  const options = periodPresets();
  const allTime = isAllTime(value.start);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {options.map((o) => (
            <Button
              key={o.label}
              size="sm"
              variant={o.start === value.start && o.end === value.end ? "default" : "outline"}
              onClick={() => onChange({ start: o.start, end: o.end })}
            >
              {o.label}
            </Button>
          ))}
          {showAllTime ? (
            <Button
              size="sm"
              variant={allTime ? "default" : "outline"}
              onClick={() => onChange({ start: ALL_TIME_START, end: isoDay(new Date()) })}
            >
              All time
            </Button>
          ) : null}
        </div>
        {allTime ? (
          <div className="space-y-1">
            <Label>From</Label>
            <p className="flex h-9 w-40 items-center rounded-md border bg-muted px-3 text-sm text-muted-foreground">
              All time
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-from`}>From</Label>
            <Input
              id={`${idPrefix}-from`}
              type="date"
              value={value.start}
              onChange={(e) => onChange({ ...value, start: e.target.value })}
            />
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-to`}>To</Label>
          <Input
            id={`${idPrefix}-to`}
            type="date"
            value={value.end}
            onChange={(e) => onChange({ ...value, end: e.target.value })}
          />
        </div>
      </div>
      {value.start > value.end ? (
        <p role="alert" className="text-sm text-destructive">
          The start date must be on or before the end date.
        </p>
      ) : null}
    </div>
  );
}

/** Fund name, statement name, period and whether this is a draft or an approved copy. */
export function StatementHeader({
  fundName,
  title,
  period,
  status,
}: {
  fundName: string;
  title: string;
  period: string;
  status: string;
}) {
  return (
    <div className="border-b pb-3 text-center">
      <p className="text-base font-semibold">{fundName}</p>
      <p className="text-lg font-semibold">{title}</p>
      <p className="text-sm text-muted-foreground">{period}</p>
      <p className="mt-1 text-xs uppercase tracking-wide text-muted-foreground">{status}</p>
    </div>
  );
}

/** A statement the way accountants lay one out: headings, indented lines, ruled subtotals and totals, even columns. */
export function StatementTable({
  rows,
  currentLabel,
  priorLabel,
  detail,
}: {
  rows: StatementRow[];
  currentLabel: string;
  priorLabel: string;
  /** Entries behind a category line, shown under it when the line is opened. */
  detail?: (category: string) => ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const num = "py-1.5 pl-4 text-right tabular-nums whitespace-nowrap";
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-base">
        <thead>
          <tr className="text-right text-sm text-muted-foreground">
            <th className="py-2 text-left font-normal">
              <span className="sr-only">Line</span>
            </th>
            <th className="pl-4 font-medium">{currentLabel}</th>
            <th className="pl-4 font-medium">{priorLabel}</th>
            <th className="hidden pl-4 font-medium sm:table-cell">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            if (r.style === "heading")
              return (
                <tr key={r.key}>
                  <th
                    colSpan={4}
                    scope="colgroup"
                    className="pb-1 pt-4 text-left text-sm font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    {r.label}
                  </th>
                </tr>
              );
            const change = r.priorCents == null || r.cents == null ? null : r.cents - r.priorCents;
            const canOpen = Boolean(detail && r.category && r.style === "line");
            return [
              <tr
                key={r.key}
                className={cn(
                  r.style === "subtotal" && "border-t font-semibold",
                  r.style === "total" &&
                    "border-t-2 border-b-4 border-double border-foreground/60 font-bold",
                )}
              >
                <th
                  scope="row"
                  className={cn(
                    "py-1.5 text-left font-[inherit]",
                    r.style === "line" && "pl-4 font-normal",
                  )}
                >
                  {canOpen ? (
                    <button
                      type="button"
                      className="text-left underline decoration-dotted underline-offset-4 hover:decoration-solid"
                      aria-expanded={open === r.key}
                      onClick={() => setOpen(open === r.key ? null : r.key)}
                    >
                      {r.label}
                    </button>
                  ) : (
                    r.label
                  )}
                </th>
                <td className={num}>{statementMoney(r.cents)}</td>
                <td className={cn(num, "text-muted-foreground")}>
                  {r.priorCents == null ? (
                    <span aria-label="Not available">n/a</span>
                  ) : (
                    statementMoney(r.priorCents)
                  )}
                </td>
                <td className={cn(num, "hidden text-muted-foreground sm:table-cell")}>
                  {change == null ? "" : statementMoney(change)}
                </td>
              </tr>,
              canOpen && open === r.key ? (
                <tr key={`${r.key}-detail`}>
                  <td colSpan={4} className="rounded-md bg-muted/40 p-3">
                    {detail?.(r.category!)}
                  </td>
                </tr>
              ) : null,
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}

const money = (c: number) => statementMoney(c);

/** Entries of one account: a table on wide screens, short cards on a phone. */
export function LedgerEntries({
  account,
  query = "",
  showVoided = false,
  source,
}: {
  account: LedgerAccount;
  query?: string;
  showVoided?: boolean;
  source?: (bankTransactionId: string | null) => ReactNode;
}) {
  const lines = filterLedgerLines(account.lines, query, showVoided);
  const showCategory = account.key === "cash" || account.key === "investments";
  const text = (l: (typeof lines)[number]) =>
    `${l.description || l.category}${showCategory && l.description && l.description !== l.category ? ` · ${l.category}` : ""}${l.attributedTo ? ` · ${l.attributedTo}` : ""}${l.vendor ? ` · ${l.vendor}` : ""}`;
  if (lines.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        {query ? "No entries match your search in this account." : "No entries in this period."}
      </p>
    );
  return (
    <>
      <div className="hidden max-h-[28rem] overflow-auto rounded-md border bg-background sm:block">
        <table className="w-full text-base">
          <thead className="sticky top-0 bg-muted text-left text-sm text-muted-foreground">
            <tr>
              <th className="w-32 px-3 py-2 font-medium">Date</th>
              <th className="px-3 font-medium">Description</th>
              <th className="w-32 px-3 text-right font-medium">Money in</th>
              <th className="w-32 px-3 text-right font-medium">Money out</th>
              <th className="w-36 px-3 text-right font-medium">Balance</th>
              {source ? <th className="w-40 px-3 font-medium">Source</th> : null}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t">
              <td className="px-3 py-2" colSpan={4}>
                Opening balance
              </td>
              <td className="px-3 text-right tabular-nums">{money(account.openingCents)}</td>
              {source ? <td /> : null}
            </tr>
            {lines.map((l) => (
              <tr key={l.id} className={cn("border-t", l.voided && "text-muted-foreground")}>
                <td className="whitespace-nowrap px-3 py-2">{fmtDate(l.date)}</td>
                <td className="break-words px-3">
                  <span className={cn(l.voided && "line-through")}>{text(l)}</span>
                  {l.voided ? (
                    <Badge variant="outline" className="ml-2">
                      Voided{l.voidReason ? `: ${l.voidReason}` : ""}
                    </Badge>
                  ) : null}
                </td>
                <td className="px-3 text-right tabular-nums">
                  {l.inCents ? money(l.inCents) : ""}
                </td>
                <td className="px-3 text-right tabular-nums">
                  {l.outCents ? money(l.outCents) : ""}
                </td>
                <td className="px-3 text-right tabular-nums">
                  {l.balanceCents == null ? "" : money(l.balanceCents)}
                </td>
                {source ? <td className="px-3 text-sm">{source(l.bankTransactionId)}</td> : null}
              </tr>
            ))}
            <tr className="border-t font-semibold">
              <td className="px-3 py-2" colSpan={2}>
                Closing balance
              </td>
              <td className="px-3 text-right tabular-nums">{money(account.inCents)}</td>
              <td className="px-3 text-right tabular-nums">{money(account.outCents)}</td>
              <td className="px-3 text-right tabular-nums">{money(account.closingCents)}</td>
              {source ? <td /> : null}
            </tr>
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 sm:hidden">
        <li className="flex justify-between rounded-md border bg-background p-3 text-base">
          <span>Opening balance</span>
          <span className="tabular-nums">{money(account.openingCents)}</span>
        </li>
        {lines.map((l) => (
          <li
            key={l.id}
            className={cn(
              "rounded-md border bg-background p-3 text-base",
              l.voided && "text-muted-foreground",
            )}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
              <span className={cn("min-w-0 break-words", l.voided && "line-through")}>
                {text(l)}
              </span>
              <span className="shrink-0 font-medium tabular-nums">
                {l.inCents ? `+${money(l.inCents)}` : `(${money(l.outCents)})`}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
              <span>{fmtDate(l.date)}</span>
              {l.balanceCents == null ? (
                <span>Voided</span>
              ) : (
                <span>Balance {money(l.balanceCents)}</span>
              )}
            </div>
            {source ? <div className="mt-1 text-sm">{source(l.bankTransactionId)}</div> : null}
          </li>
        ))}
        <li className="flex justify-between rounded-md border bg-background p-3 text-base font-semibold">
          <span>Closing balance</span>
          <span className="tabular-nums">{money(account.closingCents)}</span>
        </li>
      </ul>
    </>
  );
}

/** Accounts under Assets, Capital, Income and Expenses, each opening to its entries. */
export function LedgerGroups({
  accounts,
  query = "",
  showVoided = false,
  group = "all",
  source,
}: {
  accounts: LedgerAccount[];
  query?: string;
  showVoided?: boolean;
  group?: string;
  source?: (bankTransactionId: string | null) => ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const groups = groupLedger(accounts).filter((g) => group === "all" || g.key === group);
  const searching = query.trim() !== "";
  let shown = 0;
  const body = groups.map((g) => {
    const list = g.accounts
      .map((a) => ({ a, matches: filterLedgerLines(a.lines, query, showVoided).length }))
      .filter((x) => !searching || x.matches > 0);
    if (list.length === 0) return null;
    shown += list.length;
    return (
      <section key={g.key} aria-labelledby={`ledger-group-${g.key}`} className="space-y-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 border-b pb-1">
          <h3
            id={`ledger-group-${g.key}`}
            className="text-sm font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {g.label}
          </h3>
          <p className="text-sm text-muted-foreground">
            In {money(g.inCents)} · Out {money(g.outCents)}
          </p>
        </div>
        <ul className="space-y-2">
          {list.map(({ a, matches }) => {
            const isOpen = searching || open === a.key;
            return (
              <li key={a.key} className="rounded-md border">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(open === a.key ? null : a.key)}
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3 text-left hover:bg-muted/40"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-base font-medium">{a.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {LEDGER_KIND_LABELS[a.kind]} · {matches} {matches === 1 ? "entry" : "entries"}{" "}
                      · opening {money(a.openingCents)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-base font-semibold tabular-nums">
                      {money(a.closingCents)}
                    </span>
                    <span className="block text-sm text-muted-foreground">closing</span>
                  </span>
                </button>
                {isOpen ? (
                  <div className="border-t bg-muted/30 p-3">
                    <LedgerEntries
                      account={a}
                      query={query}
                      showVoided={showVoided}
                      {...(source ? { source } : {})}
                    />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    );
  });
  return (
    <div className="space-y-5">
      {body}
      {shown === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-base text-muted-foreground">
          {searching ? "No entries match your search." : "No accounts have entries in this period."}
        </p>
      ) : null}
    </div>
  );
}

/** Opening cash, money in, money out, closing cash and whether the totals agree. */
export function LedgerSummary({
  accounts,
  agrees,
  differenceCents,
}: {
  accounts: LedgerAccount[];
  agrees: boolean;
  differenceCents: number;
}) {
  const cash = accounts.find((a) => a.key === "cash");
  const tiles: [string, number][] = [
    ["Opening cash", cash?.openingCents ?? 0],
    ["Money in", cash?.inCents ?? 0],
    ["Money out", cash?.outCents ?? 0],
    ["Closing cash", cash?.closingCents ?? 0],
  ];
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([l, v]) => (
          <div key={l} className="rounded-md border p-3">
            <dt className="text-sm text-muted-foreground">{l}</dt>
            <dd className="text-xl font-semibold tabular-nums">{money(v)}</dd>
          </div>
        ))}
      </dl>
      <p
        className={cn("text-sm", agrees ? "text-muted-foreground" : "text-destructive")}
        role={agrees ? undefined : "alert"}
      >
        {agrees
          ? "Totals agree: closing cash equals everything received less everything paid out."
          : `Totals do not agree by ${money(Math.abs(differenceCents))}. Please tell Harmonious.`}
      </p>
    </div>
  );
}

/** The period chosen on a fund, shared by its statements and its general ledger so both read the same dates. */
export function useFundPeriod(fundId: string): [Period, (p: Period) => void] {
  const qc = useQueryClient();
  const key = ["fund-financial-period", fundId];
  const q = useQuery({
    queryKey: key,
    // A save elsewhere can refresh every query; keep the dates the person chose instead of resetting them.
    queryFn: () => {
      const chosen = qc.getQueryData<Period>(key);
      if (chosen) return chosen;
      const ytd = periodPresets()[2]!;
      return { start: ytd.start, end: ytd.end };
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const ytd = periodPresets()[2]!;
  return [q.data ?? { start: ytd.start, end: ytd.end }, (p) => qc.setQueryData(key, p)];
}
