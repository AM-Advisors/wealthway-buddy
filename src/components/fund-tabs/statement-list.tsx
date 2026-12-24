import { BankRelatedPicker } from "@/components/bank-related-picker";
import { InBooksLink } from "./book-entry-source";
import { WireFundingStatus } from "@/components/wire-funding-status";
import { waitingStatementDeposits, wireFundingStatus } from "@/lib/bank-activity-funding";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { managementFeeRecipient } from "@/lib/management-fee-attribution";
import { feeLabelName } from "@/lib/fund-money-names";
import { statementNameSuggestions, type StatementNameSuggestion } from "@/lib/statement-name-suggestions";
import { STATEMENT_CATEGORIES, isWireTransferFee } from "@/lib/fund-books-model";
import { activityAssetLabel, activityNote, assignmentLabel } from "@/lib/statement-activity-link";
import { applyStatementFn, listStatementsFn, removeStatementFn, statementDetailFn, updateStatementLineFn } from "@/lib/fund-books.functions";
import { invalidateFund, invalidateFundMoney } from "@/lib/fund-query-keys";
import { patchRows, restoreRows, withStatementLine } from "@/lib/money-optimistic";
import {
  filterStatements, lineNeedsAttention, lineReviewLabel, normalizeStatementListOptions, sortStatementLines,
  statementAccountLabel, statementDate, statementDateSource, statementReviewLabel, statementSourceLabel,
  type StatementLine, type StatementListItem,
} from "@/lib/statement-list-model";
import { statementSuggestionSave } from "@/lib/statement-suggestion-batch";
import { ManualLineForm, RemoveManualLine } from "./manual-books-entry";
import { StatementSuggestionsReview } from "./statement-suggestions-review";
import { fmtDate, usd } from "./shared";

const keep = (line: any) => ({ onboardingId: line.matched_onboarding_id ?? null, assetId: line.matched_asset_id ?? null, vendor: line.matched_vendor ?? null });
const assignValue = (line: any) => [line.matched_onboarding_id, line.matched_asset_id, line.matched_vendor].filter(Boolean).length > 1 ? "conflict" : line.matched_onboarding_id ? `inv:${line.matched_onboarding_id}` : line.matched_asset_id ? `asset:${line.matched_asset_id}` : line.matched_vendor ? `vendor:${line.matched_vendor}` : "none";
const assignLabel = (line: any, investors: { id: string; name: string }[], statement: any) => {
  const investor = line.matched_onboarding_id ? (investors.find((item) => item.id === line.matched_onboarding_id)?.name ?? "Investor") : null;
  const asset = line.matched_asset_id ? (statement.investments?.find((item: any) => item.id === line.matched_asset_id)?.name ?? "Investment") : null;
  // A line in Bank activity can hold an investor, an asset and a vendor together; show them all.
  if (line.activity?.state === "applied") return assignmentLabel({ investor, asset: asset ?? activityAssetLabel(line.activity), vendor: line.matched_vendor ?? null });
  return investor ?? asset ?? line.matched_vendor ?? "None";
};

type StatementListProps = {
  fundId: string;
  investors?: { id: string; name: string }[];
  canEnter?: boolean;
  readOnly?: boolean;
  onOpenFile?: ((uploadId: string) => void) | undefined;
  openPending?: boolean;
};

/** One compact statement history for staff, managers and authorized read-only viewers. */
export function StatementList({ fundId, investors = [], canEnter = false, readOnly = false, onOpenFile, openPending = false }: StatementListProps) {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const load = useServerFn(listStatementsFn);
  const detail = useServerFn(statementDetailFn);
  const options = normalizeStatementListOptions({
    query: search["statementQuery"] as string | undefined,
    status: search["statementStatus"] as string | undefined,
    copies: search["statementCopies"] as string | undefined,
    source: search["statementSource"] as string | undefined,
    account: search["statementAccount"] as string | undefined,
    from: search["statementFrom"] as string | undefined,
    to: search["statementTo"] as string | undefined,
    sort: search["statementSort"] as string | undefined,
    direction: search["statementDirection"] as string | undefined,
    page: search["statementPage"] as number | undefined,
  });
  const query = useQuery({
    queryKey: ["bank-statements", fundId, options],
    queryFn: () => load({ data: { fundId, ...options } }),
    placeholderData: (previous) => previous,
  });
  const [queryText, setQueryText] = useState(options.query);
  useEffect(() => setQueryText(options.query), [options.query]);
  const expandedId = typeof search["statementOpen"] === "string" ? search["statementOpen"] : null;
  const detailQuery = useQuery({
    queryKey: ["bank-statement-detail", fundId, expandedId],
    queryFn: () => {
      if (!expandedId) throw new Error("Choose a statement.");
      return detail({ data: { fundId, uploadId: expandedId } });
    },
    enabled: Boolean(expandedId),
  });

  const setParams = (patch: Record<string, string | number | boolean | undefined>) => {
    void navigate({ to: ".", search: (previous) => ({ ...previous, ...patch }), replace: true, resetScroll: false });
  };
  const changeList = (patch: Record<string, string | number | boolean | undefined>) => setParams({ statementPage: 1, statementOpen: undefined, ...patch });
  const sort = (field: string) => changeList({
    statementSort: field,
    statementDirection: options.sort === field ? (options.direction === "asc" ? "desc" : "asc") : "asc",
  });
  const clearFilters = () => {
    setQueryText("");
    changeList({ statementQuery: undefined, statementStatus: undefined, statementCopies: undefined, statementSource: undefined, statementAccount: undefined, statementFrom: undefined, statementTo: undefined });
  };
  const data = query.data;
  const statements = (data?.statements ?? []) as StatementListItem[];
  const accounts = (data?.accounts ?? []) as { value: string; label: string }[];
  const hasFilters = Boolean(options.query || options.status !== "all" || options.copies !== "all" || options.source !== "all" || options.account || options.from || options.to);
  const expanded = statements.find((statement) => statement.id === expandedId);
  const opener = useRef<HTMLButtonElement | null>(null);
  const toggleStatement = (id: string, button: HTMLButtonElement) => {
    opener.current = button;
    setParams({ statementOpen: id === expandedId ? undefined : id });
  };
  const closeStatement = () => {
    setParams({ statementOpen: undefined });
    opener.current?.focus({ preventScroll: true });
    opener.current?.scrollIntoView({ block: "nearest" });
  };
  const openDetail = (layout: string) => expandedId && (
    <section id={`statement-detail-${layout}-${expandedId}`} aria-label="Open statement" className="min-w-0 space-y-4 border-l-2 border-primary bg-muted/20 p-3 sm:p-5">
      {detailQuery.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading statement lines…</p> : detailQuery.isError ? <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{detailQuery.error.message}</p><Button size="sm" variant="outline" onClick={() => void detailQuery.refetch()}>Try again</Button></div> : detailQuery.data ? (
        <StatementDetail statement={detailQuery.data} summary={expanded} fundId={fundId} investors={investors} canEnter={canEnter} readOnly={readOnly} onOpenFile={onOpenFile} openPending={openPending} />
      ) : null}
      <div className="flex justify-end border-t pt-3"><Button size="sm" variant="outline" onClick={closeStatement}>Close statement</Button></div>
    </section>
  );

  return (
    <section aria-label="Statement history" className="space-y-4">
      <div className="grid grid-cols-3 gap-2" aria-label="Review summary">
        <SummaryCount label="Needs review" value={data?.summary.needsReview} />
        <SummaryCount label="Balance mismatch" value={data?.summary.balanceMismatches} />
        <SummaryCount label="Possible copies" value={data?.summary.possibleCopies} />
      </div>

      <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
        <form className="grid grid-cols-[minmax(0,1fr)_auto] gap-2" onSubmit={(event) => { event.preventDefault(); changeList({ statementQuery: queryText.trim() || undefined }); }}>
          <div className="space-y-1">
            <Label htmlFor={`statement-search-${fundId}`}>Search statements</Label>
            <Input id={`statement-search-${fundId}`} value={queryText} onChange={(event) => setQueryText(event.target.value)} placeholder="File, bank or account last 4" />
          </div>
          <Button type="submit" variant="secondary" className="self-end">Search</Button>
        </form>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <FilterSelect label="Review status" value={options.status} onChange={(value) => changeList({ statementStatus: value === "all" ? undefined : value })} choices={[["all", "All statuses"], ["needs_review", "Needs review"], ["applied", "Applied"], ["balance_mismatch", "Balance mismatch"], ["already_applied", "Already applied"]]} />
          <FilterSelect label="Copies" value={options.copies} onChange={(value) => changeList({ statementCopies: value === "all" ? undefined : value })} choices={[["all", "All statements"], ["possible", "Possible copies"], ["none", "No copy warning"]]} />
          <FilterSelect label="Type" value={options.source} onChange={(value) => changeList({ statementSource: value === "all" ? undefined : value })} choices={[["all", "All types"], ["pdf", "PDF"], ["csv", "CSV"], ["text", "Text"], ["manual", "Typed by hand"]]} />
          <FilterSelect label="Account" value={options.account ?? "all"} onChange={(value) => changeList({ statementAccount: value === "all" ? undefined : value })} choices={[["all", "All accounts"], ...accounts.map((account) => [account.value, account.label] as [string, string])]} />
          <div className="space-y-1"><Label htmlFor={`statement-from-${fundId}`}>Statement from</Label><Input id={`statement-from-${fundId}`} type="date" value={options.from ?? ""} onChange={(event) => changeList({ statementFrom: event.target.value || undefined })} /></div>
          <div className="space-y-1"><Label htmlFor={`statement-to-${fundId}`}>Statement to</Label><Input id={`statement-to-${fundId}`} type="date" value={options.to ?? ""} onChange={(event) => changeList({ statementTo: event.target.value || undefined })} /></div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground" aria-live="polite">{query.isPending ? "Loading statements…" : `${data?.total ?? 0} statement${data?.total === 1 ? "" : "s"} match`}</p>
          {hasFilters && <Button size="sm" variant="ghost" onClick={clearFilters}>Clear filters</Button>}
        </div>
      </div>

      {query.isError ? <p role="alert" className="text-sm text-destructive">{query.error.message}</p> : !query.isPending && statements.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">{hasFilters ? "No statements match these filters." : "No bank statements have been recorded."}</p>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-md border md:block">
            <table className="w-full table-fixed text-sm">
              <colgroup><col className="w-[13%]" /><col className="w-[23%]" /><col className="w-[19%]" /><col className="w-[8%]" /><col className="w-[13%]" /><col className="w-[13%]" /><col className="w-[11%]" /></colgroup>
              <thead className="bg-muted/40 text-left"><tr>
                <SortHeader label="Statement date" field="statement_date" sort={options.sort} direction={options.direction} onSort={sort} />
                <SortHeader label="Name" field="file_name" sort={options.sort} direction={options.direction} onSort={sort} />
                <SortHeader label="Bank and account" field="bank_account" sort={options.sort} direction={options.direction} onSort={sort} />
                <SortHeader label="Type" field="source" sort={options.sort} direction={options.direction} onSort={sort} />
                <SortHeader label="Status" field="status" sort={options.sort} direction={options.direction} onSort={sort} />
                <SortHeader label="Closing balance" field="closing_balance" sort={options.sort} direction={options.direction} onSort={sort} className="text-right" />
                <th className="px-3 py-2"><span className="sr-only">Open statement</span></th>
              </tr></thead>
              <tbody>{statements.map((statement) => <Fragment key={statement.id}>
                <StatementTableRow statement={statement} expanded={statement.id === expandedId} onToggle={(button) => toggleStatement(statement.id, button)} />
                {statement.id === expandedId && <tr><td colSpan={7} className="p-0">{openDetail("table")}</td></tr>}
              </Fragment>)}</tbody>
            </table>
          </div>
          <div className="space-y-2 md:hidden">{statements.map((statement) => <div key={statement.id} className={`overflow-hidden rounded-lg border ${statement.id === expandedId ? "border-primary/40" : ""}`}>
            <StatementCard statement={statement} expanded={statement.id === expandedId} onToggle={(button) => toggleStatement(statement.id, button)} />
            {statement.id === expandedId && openDetail("card")}
          </div>)}</div>
        </>
      )}

      {data && data.total > 0 && <nav aria-label="Statement pages" className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="outline" disabled={data.page <= 1} onClick={() => changeList({ statementPage: data.page - 1 })}><ChevronLeft className="mr-1 size-4" aria-hidden />Previous</Button>
        <p className="text-sm text-muted-foreground">Page {data.page} of {data.pageCount}</p>
        <Button size="sm" variant="outline" disabled={data.page >= data.pageCount} onClick={() => changeList({ statementPage: data.page + 1 })}>Next<ChevronRight className="ml-1 size-4" aria-hidden /></Button>
      </nav>}


    </section>
  );
}

function SummaryCount({ label, value }: { label: string; value: number | undefined }) {
  return <div className="rounded-md border bg-background p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold">{value ?? "…"}</p></div>;
}

function FilterSelect({ label, value, onChange, choices }: { label: string; value: string; onChange: (value: string) => void; choices: [string, string][] }) {
  return <div className="space-y-1"><Label>{label}</Label><Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label}><SelectValue /></SelectTrigger><SelectContent>{choices.map(([value, text]) => <SelectItem key={value} value={value}>{text}</SelectItem>)}</SelectContent></Select></div>;
}

function SortHeader({ label, field, sort, direction, onSort, className = "" }: { label: string; field: string; sort: string; direction: string; onSort: (field: string) => void; className?: string }) {
  const active = sort === field;
  return <th aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"} className={`px-3 py-2 ${className}`}>
    <button type="button" aria-label={`Sort by ${label}`} onClick={() => onSort(field)} className="inline-flex items-center gap-1 rounded-sm font-medium focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring">
      {label}{active ? direction === "asc" ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden /> : <ArrowUpDown className="size-3.5 text-muted-foreground" aria-hidden />}
    </button>
  </th>;
}

function StatusBadge({ statement }: { statement: Pick<StatementListItem, "status" | "copyOf" | "tie"> }) {
  const label = statementReviewLabel(statement);
  return <Badge variant={label === "Balance mismatch" ? "destructive" : label === "Applied" ? "secondary" : "outline"} className="self-start justify-self-start">{label}</Badge>;
}

function StatementFacts({ statement }: { statement: StatementListItem }) {
  const date = statementDate(statement);
  return <>
    <p className="text-xs text-muted-foreground">{statementAccountLabel(statement)}</p>
    <p className="mt-1 text-xs text-muted-foreground">{statementDateSource(statement)}: {date ? fmtDate(date) : "Not recorded"} · {statementSourceLabel(statement)}</p>
    {statement.lineCount != null && <p className="mt-1 text-xs text-muted-foreground">{statement.lineCount} transaction{statement.lineCount === 1 ? "" : "s"}{statement.attentionCount ? ` · ${statement.attentionCount} need attention` : ""}</p>}
  </>;
}

function StatementTableRow({ statement, expanded, onToggle }: { statement: StatementListItem; expanded: boolean; onToggle: (button: HTMLButtonElement) => void }) {
  return <tr className={`border-t align-top ${expanded ? "bg-primary/5" : "hover:bg-muted/20"}`}>
    <td className="px-3 py-3 break-words">{statementDate(statement) ? fmtDate(statementDate(statement)) : "Not recorded"}</td>
    <td className="max-w-64 px-3 py-3"><p className="break-words font-medium">{statement.file_name}</p></td>
    <td className="px-3 py-3">{statementAccountLabel(statement)}{statement.lineCount != null && <p className="mt-1 text-xs text-muted-foreground">{statement.lineCount} lines{statement.attentionCount ? ` · ${statement.attentionCount} need attention` : ""}</p>}</td>
    <td className="px-3 py-3 break-words">{statementSourceLabel(statement)}</td>
    <td className="px-3 py-3"><StatusBadge statement={statement} /></td>
    <td className="px-3 py-3 text-right break-words tabular-nums">{statement.closing_balance_cents == null ? "Not read" : usd(Number(statement.closing_balance_cents))}</td>
    <td className="px-3 py-3 text-right"><Button size="sm" variant={expanded ? "secondary" : "outline"} aria-expanded={expanded} aria-controls={expanded ? `statement-detail-table-${statement.id}` : undefined} onClick={(event) => onToggle(event.currentTarget)}>{expanded ? "Close" : "Open"}<span className="sr-only"> {statement.file_name}</span></Button></td>
  </tr>;
}

function StatementCard({ statement, expanded, onToggle }: { statement: StatementListItem; expanded: boolean; onToggle: (button: HTMLButtonElement) => void }) {
  return <article className={`p-3 ${expanded ? "bg-primary/5" : ""}`}>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
      <div className="min-w-0"><p className="break-words font-medium">{statement.file_name}</p><StatementFacts statement={statement} /></div>
      <StatusBadge statement={statement} />
    </div>
    <div className="mt-3 flex items-center justify-between gap-3">
      <p className="text-sm">Closing: {statement.closing_balance_cents == null ? "Not read" : usd(Number(statement.closing_balance_cents))}</p>
      <Button size="sm" variant={expanded ? "secondary" : "outline"} aria-expanded={expanded} aria-controls={expanded ? `statement-detail-card-${statement.id}` : undefined} onClick={(event) => onToggle(event.currentTarget)}>{expanded ? "Close" : "Open"}<span className="sr-only"> {statement.file_name}</span></Button>
    </div>
  </article>;
}

function StatementDetail({ statement, summary, fundId, investors, canEnter, readOnly, onOpenFile, openPending }: { statement: any; summary: StatementListItem | undefined; fundId: string; investors: { id: string; name: string }[]; canEnter: boolean; readOnly: boolean; onOpenFile: ((uploadId: string) => void) | undefined; openPending: boolean }) {
  const qc = useQueryClient();
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const update = useServerFn(updateStatementLineFn);
  const apply = useServerFn(applyStatementFn);
  const refresh = () => { void invalidateFund(qc, fundId); };
  // A line change shows straight away and reloads the money screens only; applying the statement still reloads the fund.
  const detailKey = ["bank-statement-detail", fundId, statement.id];
  const saveKey = ["fund-money-save", fundId];
  const [savingLines, setSavingLines] = useState<Set<string>>(new Set());
  const markSaving = (id: string, on: boolean) => setSavingLines((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  const lineMutation = useMutation({
    mutationKey: saveKey,
    mutationFn: (input: { lineId: string; category: string | null; onboardingId: string | null; assetId?: string | null; vendor?: string | null; skip: boolean; assignmentChanged?: boolean }) => update({ data: { fundId, ...input } }),
    onMutate: async (input) => {
      markSaving(input.lineId, true);
      await qc.cancelQueries({ queryKey: detailKey });
      let previous: any[] = [];
      qc.setQueryData(detailKey, (old: any) => { if (!old?.lines) return old; const r = patchRows(old.lines as any[], [input.lineId], (line) => withStatementLine(line, input)); previous = r.previous; return { ...old, lines: r.next }; });
      return { previous };
    },
    onError: (error: Error, _input, ctx) => { if (ctx) qc.setQueryData(detailKey, (old: any) => old?.lines ? { ...old, lines: restoreRows(old.lines as any[], ctx.previous) } : old); toast.error(error.message); },
    onSettled: (_r, _e, input) => { markSaving(input.lineId, false); if (qc.isMutating({ mutationKey: saveKey }) <= 1) void invalidateFundMoney(qc, fundId); },
  });
  const applyMutation = useMutation({ mutationFn: () => apply({ data: { fundId, uploadId: statement.id } }), onSuccess: (result: any) => { toast.success(`${result.applied} line(s) added to the books and Banking.${result.connected ? ` ${result.connected} already in Bank activity ${result.connected === 1 ? "was" : "were"} connected, not added again.` : ""}${(result.receiptNotes ?? []).length ? "" : " Investor deposits are recorded on their investments."}`); for (const note of (result.receiptNotes ?? []) as string[]) toast.warning(note); refresh(); }, onError: (error: Error) => toast.error(error.message) });
  const open = statement.status !== "applied";
  const lineSort = typeof search["lineSort"] === "string" ? search["lineSort"] : "posted_on";
  const lineDirection = typeof search["lineDirection"] === "string" ? search["lineDirection"] : "asc";
  const attentionOnly = search["lineAttention"] === true;
  const setLineParams = (patch: Record<string, string | boolean | undefined>) => void navigate({ to: ".", search: (previous) => ({ ...previous, ...patch }), replace: true, resetScroll: false });
  const lines = useMemo(() => {
    const labeled = (statement.lines as any[]).map((line) => ({ ...line, assignment_label: assignLabel(line, investors, statement) })) as StatementLine[];
    return sortStatementLines(attentionOnly ? labeled.filter(lineNeedsAttention) : labeled, lineSort, lineDirection);
  }, [statement, investors, attentionOnly, lineSort, lineDirection]);
  const listItem = summary ?? statement as StatementListItem;
  const waiting = waitingStatementDeposits(statement.lines as any[]);

  return <div className="space-y-4">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
      <div className="min-w-0"><h3 className="break-words text-base font-semibold text-primary">{statement.file_name}</h3><p className="mt-1 text-xs text-muted-foreground">{[statement.bank_name, statement.account_mask ? `••••${statement.account_mask}` : null, statement.period_start ? `${fmtDate(statement.period_start)} to ${fmtDate(statement.period_end)}` : null].filter(Boolean).join(" · ")}</p></div>
      {onOpenFile && <Button size="sm" variant="outline" disabled={openPending} onClick={() => onOpenFile(statement.id)}>Open file</Button>}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <StatusBadge statement={listItem} />
      {statement.tie.known && <Badge variant={statement.tie.ties ? "default" : "destructive"}>{statement.tie.ties ? "Balances tie" : `Off by ${usd(Math.abs(statement.tie.gapCents))}`}</Badge>}
      {statement.copyOf?.kind === "same_period" && <Badge variant="outline">Same period on file</Badge>}
      {!readOnly && canEnter && open && !(statement.lines ?? []).some((line: any) => line.applied_tx_id) && <RemoveStatement fundId={fundId} uploadId={statement.id} fileName={statement.file_name} onDone={refresh} />}
    </div>
    {statement.copyOf && <p className="text-sm break-words">{statement.copyOf.kind === "exact"
      ? `This covers ${fmtDate(statement.period_start)} to ${fmtDate(statement.period_end)}, which was already applied from ${statement.copyOf.fileName}. ${!readOnly && canEnter && !(statement.lines ?? []).some((line: any) => line.applied_tx_id) ? "Delete this copy." : "Ask Harmonious to review this copy."}`
      : "Another statement for these dates is already applied. Check before applying."}</p>}
    {statement.tie.known && <p className="text-xs text-muted-foreground">Opening {usd(Number(statement.opening_balance_cents))} · Closing {usd(Number(statement.closing_balance_cents))}</p>}

    <div className="grid items-end gap-3 rounded-md bg-muted/30 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
      <FilterSelect label="Sort transactions" value={lineSort} onChange={(value) => setLineParams({ lineSort: value })} choices={[["posted_on", "Date"], ["description", "Description"], ["category", "Category"], ["amount", "Amount"], ["assignment", "Assigned to"], ["status", "Review state"]]} />
      <Button size="sm" variant="outline" onClick={() => setLineParams({ lineDirection: lineDirection === "asc" ? "desc" : "asc" })}>{lineDirection === "asc" ? <ArrowUp className="mr-1 size-4" aria-hidden /> : <ArrowDown className="mr-1 size-4" aria-hidden />}{lineDirection === "asc" ? "Ascending" : "Descending"}</Button>
      <label className="flex min-h-9 items-center gap-2 text-sm"><Checkbox checked={attentionOnly} onCheckedChange={(checked) => setLineParams({ lineAttention: checked === true ? true : undefined })} aria-label="Needs attention only" />Needs attention</label>
    </div>
    {open && waiting.count > 0 && <div role="status" className="grid gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <p className="text-sm"><span className="font-medium">{waiting.count} investor {waiting.count === 1 ? "deposit" : "deposits"} ({usd(waiting.totalCents)}) {waiting.count === 1 ? "is" : "are"} waiting.</span> {waiting.count === 1 ? "It counts" : "They count"} toward funding only after this statement is applied.</p>
      {!readOnly && statement.copyOf?.kind !== "exact" && <Button size="sm" disabled={applyMutation.isPending || (statement.tie.known && !statement.tie.ties)} onClick={() => applyMutation.mutate()}>{applyMutation.isPending ? "Applying…" : "Apply statement"}</Button>}
    </div>}
    {!readOnly && open && <StatementSuggestionsReview fundId={fundId} statement={statement} investors={investors} />}
    <p className="text-sm text-muted-foreground" aria-live="polite">Showing {lines.length} of {statement.lines.length} transactions</p>
    <div className="space-y-2" aria-label="Statement transactions">{lines.map((line: any) => <StatementLineCard key={line.id} line={line} statement={statement} investors={investors} editable={!readOnly && open && !line.applied_tx_id && line.activity?.state !== "recorded"} editableNote={!readOnly} canEnter={canEnter && !readOnly} mutation={lineMutation} saving={savingLines.has(line.id)} />)}</div>
    {!statement.lines.length && <p className="text-sm text-muted-foreground">No lines yet.</p>}
    {statement.lines.length > 0 && !lines.length && <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">No transactions need attention in this statement.</p>}
    {!readOnly && open && statement.entered_manually && canEnter && <ManualLineForm fundId={fundId} uploadId={statement.id} names={{ vendors: statement.vendors ?? [], investors, assets: statement.investments ?? [], managers: statement.managers ?? [] }} />}
    {!readOnly && open && statement.copyOf?.kind !== "exact" && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background p-4"><p className="text-sm text-muted-foreground">Apply reviewed lines to the books. Existing Bank activity records stay connected.</p><Button size="sm" disabled={applyMutation.isPending || (statement.tie.known && !statement.tie.ties)} onClick={() => applyMutation.mutate()}>{applyMutation.isPending ? "Applying…" : "Apply to books"}</Button></div>}
  </div>;
}

function StatementLineCard({ line, statement, investors, editable: canEdit, canEnter, mutation, editableNote = false, saving = false }: { editableNote?: boolean; saving?: boolean; line: any; statement: any; investors: { id: string; name: string }[]; editable: boolean; canEnter: boolean; mutation: { mutate: (input: any) => void; mutateAsync: (input: any) => Promise<unknown> } }) {
  const [savingSuggestion, setSavingSuggestion] = useState(false);
  // Only this line waits while it saves; the picked values already show.
  const editable = canEdit && !saving;
  const category = line.confirmed_category ?? line.suggested_category ?? "";
  const suggestions = editable ? statementNameSuggestions(line, { bankName: statement.bank_name, vendors: statement.vendors ?? [], managers: statement.managers ?? [], investors, assets: statement.investments ?? [] }, statement.lines ?? []) : [];
  async function useSuggestion(suggestion: StatementNameSuggestion) {
    setSavingSuggestion(true);
    try {
      const save = statementSuggestionSave(line, suggestion.kind === "category" ? { category: suggestion } : { related: suggestion });
      if (!save) return;
      await mutation.mutateAsync(save);
      toast.success("Suggestion saved. Apply the statement after reviewing all lines.");
    } catch { /* The existing save handler shows the error; never claim a failed save succeeded. */ }
    finally { setSavingSuggestion(false); }
  }
  const attributedTo = managementFeeRecipient(line.confirmed_category, feeLabelName(line.matched_vendor, statement.managers ?? [], statement.managerName));
  const splitAllocations = (line.activity?.countedAllocations ?? []) as { onboardingId: string; amountCents: number }[];
  const splitLabel = splitAllocations.length > 1 ? `Split: ${splitAllocations.map((item) => `${investors.find((investor) => investor.id === item.onboardingId)?.name ?? "Investor"} ${usd(item.amountCents)}`).join(" · ")}` : null;
  const wireInvestor = splitLabel ? null : line.activity ? (line.activity.countedOnboardingId ?? line.activity.onboardingId ?? null) : (line.matched_onboarding_id ?? null);
  const wire = line.skip ? null : wireFundingStatus({ incoming: line.direction === "in", investorId: wireInvestor, countedOnboardingId: line.activity?.countedOnboardingId ?? null, counted: splitAllocations.length > 0, inBankActivity: Boolean(line.activity), earlierImportedReceipt: Boolean(line.activity?.earlierImportedReceipt), canCount: Boolean(statement.canCountFunding) });
  return <article className={`rounded-md border p-3 text-sm ${line.skip ? "opacity-60" : ""}`}>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
      <div className="min-w-0"><p className="break-words font-medium">{line.description}</p>{attributedTo && <p className="text-xs text-muted-foreground">{attributedTo}</p>}<p className="mt-1 text-xs text-muted-foreground">{fmtDate(line.posted_on)} · {lineReviewLabel(line)}{saving && <span role="status" className="ml-2">Saving…</span>}</p></div>
      <p className="text-right whitespace-nowrap font-medium">{line.direction === "in" ? "+" : "−"}{usd(Number(line.amount_cents))}</p>
    </div>
    {line.duplicate_of && !line.activity && <p className="mt-2 text-xs text-muted-foreground">A matching line is already in the books.</p>}
    {activityNote(line.activity) && <p className="mt-2 text-xs text-muted-foreground">{activityNote(line.activity)}{line.activity?.state === "applied" && editableNote ? " To change it, use Bank activity." : ""}</p>}
    {line.activity?.state === "applied" && <div className="mt-1"><InBooksLink fundId={statement.offering_id} category={line.activity.category} description={line.description} /></div>}
    {editable && isWireTransferFee(line.description) && !statement.bank_name?.trim() && <p role="status" className="mt-2 text-sm text-muted-foreground">Wire transfer fee recognized. The statement’s bank is not recorded; choose the correct bank under Related to.</p>}
    {wire && <WireFundingStatus fundId={statement.offering_id} status={wire.status} reason={wire.reason} bankTransactionId={line.activity?.bankTransactionId ?? null} onboardingId={wireInvestor} investorName={investors.find((item) => item.id === wireInvestor)?.name} amountCents={Number(line.amount_cents)} canCount={Boolean(statement.canCountFunding) && editableNote} staff={Boolean(statement.viewerIsStaff)} />}
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <div className="space-y-1"><Label>What it is</Label>{editable ? <Select value={category} onValueChange={(value) => mutation.mutate({ lineId: line.id, category: value, ...keep(line), skip: line.skip })}><SelectTrigger aria-label={`Category for ${line.description}`}><SelectValue placeholder="Pick one" /></SelectTrigger><SelectContent>{STATEMENT_CATEGORIES.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select> : <p>{category || "Not categorized"}</p>}</div>
      <div className="space-y-1"><Label>Related to</Label>{splitLabel ? <p>{splitLabel}</p> : editable ? <BankRelatedPicker value={assignValue(line)} label={`Assignment for ${line.description}`} vendors={statement.vendors ?? []} investors={investors} assets={statement.investments ?? []} managers={statement.managers ?? []} category={category} onSave={(choice) => mutation.mutateAsync({ lineId: line.id, category: line.confirmed_category ?? line.suggested_category ?? null, skip: line.skip, assignmentChanged: true, expectedAssignment: { investor: line.matched_onboarding_id ?? null, asset: line.matched_asset_id ?? null, vendor: line.matched_vendor ?? null }, onboardingId: choice.investor, assetId: choice.asset, vendor: choice.vendor })} /> : <p>{assignLabel(line, investors, statement)}</p>}</div>
      <div className="space-y-1"><Label>Skip this line</Label>{editable ? <div><Checkbox checked={Boolean(line.skip)} onCheckedChange={(checked) => mutation.mutate({ lineId: line.id, category: line.confirmed_category ?? line.suggested_category ?? null, ...keep(line), skip: checked === true })} aria-label={`Skip ${line.description}`} /></div> : <p>{line.skip ? "Yes" : "No"}</p>}</div>
    </div>
    {suggestions.length > 0 && <section aria-label={`Matching suggestions for ${line.description}`} className="mt-3 space-y-3 rounded-md border border-primary/20 bg-primary/5 p-3">
      <p className="font-medium">Review matching suggestions</p>
      <p className="text-sm text-muted-foreground">From this fund’s saved names and matching statement lines. Choose one Related to match. Nothing is associated until you choose it; funding still requires applying the statement.</p>
      {suggestions.filter((item) => item.kind !== "category").length > 1 && <p className="text-sm font-medium">More than one possible match. Check the intended person or item before choosing.</p>}
      {suggestions.map((item) => <div key={`${item.kind}:${item.value}`} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0"><p className="break-words">{item.kind === "category" ? "What it is" : "Related to"}: {item.label} <span className="text-muted-foreground">({item.kind === "manager" ? "Fund manager" : item.kind})</span></p><p className="text-xs text-muted-foreground">{item.evidence}</p></div>
        <Button size="sm" variant="outline" className="h-auto min-h-9 whitespace-normal" disabled={savingSuggestion} onClick={() => void useSuggestion(item)}>Use suggested {item.kind === "manager" ? "fund manager" : item.kind}: {item.label}</Button>
      </div>)}
    </section>}
    {editable && canEnter && statement.entered_manually && <div className="mt-2"><RemoveManualLine fundId={statement.offering_id} lineId={line.id} /></div>}
  </article>;
}

function RemoveStatement({ fundId, uploadId, fileName, onDone }: { fundId: string; uploadId: string; fileName: string; onDone: () => void }) {
  const remove = useServerFn(removeStatementFn);
  const mutation = useMutation({ mutationFn: () => remove({ data: { fundId, uploadId } }), onSuccess: () => { toast.success(`${fileName} deleted.`); onDone(); }, onError: (error: Error) => toast.error(error.message) });
  return <AlertDialog><AlertDialogTrigger asChild><Button size="sm" variant="ghost" disabled={mutation.isPending} aria-label={`Delete ${fileName}`}><Trash2 className="mr-1 size-4" aria-hidden />Delete</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Delete this statement?</AlertDialogTitle><AlertDialogDescription>{fileName} and its unchecked lines will be removed from this fund, along with the stored file. Nothing has been added to the books from it, so the books don't change.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep it</AlertDialogCancel><AlertDialogAction onClick={() => mutation.mutate()}>Delete</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>;
}
