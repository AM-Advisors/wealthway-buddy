import { BankRelatedPicker, type RelatedChoice } from "@/components/bank-related-picker";
import { WireFundingStatus } from "@/components/wire-funding-status";
import { wireFundingStatus } from "@/lib/bank-activity-funding";
import { bankAssignmentFromTag, bankAssignmentCount } from "@/lib/bank-line-assignment";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient, useInfiniteQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowDownLeft, ArrowUp, ArrowUpDown, ArrowUpRight, Check, ChevronLeft, ChevronRight, ChevronsUpDown, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";

import { BankActivitySuggestions, BankCompletionMatches } from "@/components/bank-activity-suggestions";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SearchableSelect, type SearchableOption } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  bankActivitySummary, categoryChoices, filterBankActivity, normalizeBankActivityView, rowAsset, rowDescription, rowInvestorId, rowNeeds,
  rowVendor, similarWithoutVendor, sortBankActivity, suggestedVendor, vendorChoices, VENDOR_SUGGESTION_GROUPS,
  type BankActivityShow, type BankActivitySort, type BankActivityView,
} from "@/lib/bank-activity-model";
import { managementFeeRecipient } from "@/lib/management-fee-attribution";
import { feeLabelName } from "@/lib/fund-money-names";
import { ruleCategory } from "@/lib/fund-books-model";
import { invalidateFund, invalidateFundMoney } from "@/lib/fund-query-keys";
import { patchRows, restoreRows, withBankCategory, withBankRelated, withBankVendor } from "@/lib/money-optimistic";
import { categorizeTransactionFn, categorizeTransactionsFn, setTransactionVendorFn, assignBankLineFn, bankAssignmentConflictsFn } from "@/lib/fund-tabs.functions";
import { cn } from "@/lib/utils";
import { fmtDate, usd } from "./shared";
import { InBooksLink } from "./book-entry-source";

const NONE = "__none";
const PAGE = 50;
const DEFAULT_VIEW = normalizeBankActivityView({});
const CELL = "h-8 border-transparent bg-transparent px-2 shadow-none hover:border-input hover:bg-background";
const SHOWS: [BankActivityShow, string][] = [["all", "All lines"], ["uncategorized", "No category yet"], ["unassigned", "Not assigned"], ["vendor", "Related to a vendor"], ["conflicts", "Review assignments"], ["unmatched", "Nothing set yet"], ["investor", "Matched to an investor"], ["asset", "Matched to an asset"]];

type Props = {
  fundId: string; d: any; readOnly?: boolean; staff?: boolean;
  /** Harmonious or a manager listed on this fund: picking an investor counts the wire toward funding. */
  canCount?: boolean;
  /** Sorting and filters kept in the page address when the page provides them; otherwise kept on this screen only. */
  view?: BankActivityView; onViewChange?: (view: BankActivityView) => void;
  /** One bank line to open, from a link in the books. */
  focusId?: string | null; onFocusDone?: () => void;
};

/** Bank activity: every bank line with its vendor, category, investor and asset. Saving uses the existing category and match rules. */
export function Transactions({ fundId, d, readOnly = false, staff = false, canCount = staff, view: givenView, onViewChange, focusId = null, onFocusDone }: Props) {
  const qc = useQueryClient();
  const [localView, setLocalView] = useState<BankActivityView>(DEFAULT_VIEW);
  const view = givenView ?? localView;
  const setView = (patch: Partial<BankActivityView>) => { const next = { ...view, ...patch }; setShown(PAGE); if (onViewChange) onViewChange(next); else setLocalView(next); };
  const [queryText, setQueryText] = useState(view.query);
  useEffect(() => setQueryText((current) => current.trim() === view.query ? current : view.query), [view.query]);
  const [shown, setShown] = useState(PAGE);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkReview, setBulkReview] = useState<string[] | null>(null);
  const [reviewSuggestions, setReviewSuggestions] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [completionSource, setCompletionSource] = useState<string | null>(null);
  // Opened from the books: show that line. A line older than the ones listed here says so instead of opening the wrong one.
  const focusFound = Boolean(focusId && (d.transactions as any[]).some((t) => t.id === focusId));
  useEffect(() => { if (focusId && focusFound) { setReviewSuggestions(false); setOpenId(focusId); } }, [focusId, focusFound]);

  const loadConflicts = useServerFn(bankAssignmentConflictsFn);
  const conflicts = useInfiniteQuery({ queryKey: ["bank-assignment-conflicts", fundId], initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => loadConflicts({ data: { fundId, after: pageParam } }),
    getNextPageParam: (last) => last.length ? String(last[last.length - 1].id) : undefined,
    enabled: view.show === "conflicts" && !readOnly,
  });
  const conflictRows = conflicts.data?.pages.flat() ?? [];
  const all = view.show === "conflicts" && !readOnly ? conflictRows : d.transactions as any[];
  const investors = d.investors as { id: string; name: string }[];
  const vendors = (d.vendors ?? []) as string[];
  const investorName = (id: string) => investors.find((i) => i.id === id)?.name ?? null;
  const nameOf = (id: string) => investorName(id) ?? "this investor";
  const rows = useMemo(() => sortBankActivity(filterBankActivity(all, view, investorName), view.sort, view.direction, investorName), [all, view, investors]); // eslint-disable-line react-hooks/exhaustive-deps
  // The server summary covers the whole fund; the visible list is still paged below.
  const summary = useMemo(() => d.summary ?? bankActivitySummary(d.transactions), [d.summary, d.transactions]);
  const visible = rows.slice(0, shown);
  const open = openId ? [...all, ...d.transactions].find((t: any) => t.id === openId) ?? null : null;
  const openIndex = open ? rows.findIndex((t) => t.id === open.id) : -1;
  const filtered = view.query !== "" || view.show !== "all" || view.flow !== "all" || view.category !== "all";
  const usedCategories = [...new Set(all.map((t) => t.books?.category).filter(Boolean))].sort() as string[];

  // A label or category change reloads the money screens only; the whole fund reloads when a wire is counted.
  const refreshBooks = () => { void invalidateFundMoney(qc, fundId); };
  const booksKey = ["fund-books", fundId];
  const saveKey = ["fund-money-save", fundId];
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const markSaving = (ids: string[], on: boolean) => setSaving((prev) => { const next = new Set(prev); for (const id of ids) { if (on) next.add(id); else next.delete(id); } return next; });
  type Preview = { ids: string[]; previous: any[] };
  /** Show the picked value on its line straight away. The save below stays the authority. */
  const preview = async (ids: string[], patch: (row: any) => any): Promise<Preview> => {
    markSaving(ids, true);
    await qc.cancelQueries({ queryKey: booksKey });
    let previous: any[] = [];
    qc.setQueryData(booksKey, (old: any) => { if (!old?.transactions) return old; const r = patchRows(old.transactions as any[], ids, patch); previous = r.previous; return { ...old, transactions: r.next }; });
    return { ids, previous };
  };
  const undo = (ctx: Preview | undefined) => { if (ctx) qc.setQueryData(booksKey, (old: any) => old?.transactions ? { ...old, transactions: restoreRows(old.transactions as any[], ctx.previous) } : old); };
  // Reload once the last save in a run finishes, so an earlier reload cannot overwrite a later pick.
  const settled = (ctx: Preview | undefined) => { if (ctx) markSaving(ctx.ids, false); if (qc.isMutating({ mutationKey: saveKey }) <= 1) refreshBooks(); };
  const categorize = useServerFn(categorizeTransactionFn);
  const cm = useMutation({
    mutationKey: saveKey,
    mutationFn: (v: { id: string; category: string | null }) => categorize({ data: { fundId, bankTransactionId: v.id, category: v.category } }),
    onMutate: (v) => preview([v.id], (row) => withBankCategory(row, v.category)),
    onError: (e: Error, _v, ctx) => { undo(ctx); toast.error(e.message); },
    onSettled: (_r, _e, _v, ctx) => settled(ctx),
  });
  const categorizeMany = useServerFn(categorizeTransactionsFn);
  const bulkCategory = useMutation({
    mutationFn: (v: { ids: string[]; category: string | null }) => categorizeMany({ data: { fundId, bankTransactionIds: v.ids, category: v.category } }),
    mutationKey: saveKey,
    onMutate: (v) => preview(v.ids, (row) => withBankCategory(row, v.category)),
    onSuccess: (_r, v) => { toast.success(`Category saved on ${v.ids.length} line${v.ids.length === 1 ? "" : "s"}.`); setPicked(new Set()); },
    onError: (e: Error, _v, ctx) => { undo(ctx); toast.error(e.message); },
    onSettled: (_r, _e, _v, ctx) => settled(ctx),
  });
  const saveVendor = useServerFn(setTransactionVendorFn);
  const vm = useMutation({
    mutationFn: (v: { ids: string[]; vendor: string | null; from?: any }) => saveVendor({ data: { fundId, bankTransactionIds: v.ids, vendor: v.vendor } }),
    mutationKey: saveKey,
    onMutate: (v) => preview(v.ids, (row) => withBankVendor(row, v.vendor)),
    onSuccess: (r: any, v) => { if (v.ids.length > 1) { toast.success(`Vendor saved on ${r.count} lines. ${r.skipped ?? 0} investor or asset lines left unchanged.`); setPicked(new Set()); } },
    onError: (e: Error, _v, ctx) => { undo(ctx); toast.error(e.message); },
    onSettled: (_r, _e, _v, ctx) => settled(ctx),
  });
  const tag = useServerFn(assignBankLineFn);
  const m = useMutation({
    mutationFn: (v: { row: any; choice: RelatedChoice }) => tag({ data: { fundId, bankTransactionId: v.row.id, ...v.choice, expected: bankAssignmentFromTag(v.row.tag) } }),
    mutationKey: saveKey,
    onMutate: (v) => preview([v.row.id], (row) => withBankRelated(row, v.choice)),
    onSettled: (_r, _e, _v, ctx) => settled(ctx),
    onSuccess: (r: any, v) => {
      setCompletionSource(v.choice.vendor || v.choice.investor || v.choice.asset ? v.row.id : null);
      if (r?.funding === "funded") toast.success("Wire counted. This investor is now funded.");
      else if (r?.funding === "counted") toast.success("Wire counted toward this investor. The amount doesn't equal their commitment yet.");
      else if (r?.funding === "not_counted") toast.error(`Investor saved on this line, but the wire was not counted toward funding. ${r.note ?? ""}`.trim());
      if (r?.funding === "funded" || r?.funding === "counted") {
        void invalidateFund(qc, fundId);
        void qc.invalidateQueries({ predicate: (x) => ["onboarding-review", "onboarding-queue", "fund-investor", "fund-investor-records", "investor-record", "investment-readiness", "onboarding"].includes(String(x.queryKey[0])) });
      }
    },
    onError: (e: Error, _v, ctx) => { undo(ctx); toast.error(e.message); },
  });
  const savingNote = <span role="status" className="ml-2 text-xs text-muted-foreground">Saving…</span>;
  const valueOf = (t: any) => bankAssignmentCount(bankAssignmentFromTag(t.tag)) > 1 ? "conflict" : rowInvestorId(t) ? `inv:${rowInvestorId(t)}` : rowAsset(t) ? `asset:${rowAsset(t)}` : rowVendor(t) ? `vendor:${rowVendor(t)}` : "none";
  const recordedChoices = (t: any) => [t.tag?.onboarding_id ? `Investor: ${nameOf(t.tag.onboarding_id)}` : null, rowAsset(t) ? `Asset: ${rowAsset(t)}` : null, rowVendor(t) ? `Vendor: ${rowVendor(t)}` : null].filter(Boolean).join(" · ");
  const relatedName = (t: any) => {
    const allocations = (t.countedAllocations ?? []) as { onboardingId: string; amountCents: number }[];
    if (allocations.length > 1) return `Split: ${allocations.map((item) => `${nameOf(item.onboardingId)} ${usd(item.amountCents)}`).join(" · ")}`;
    return bankAssignmentCount(bankAssignmentFromTag(t.tag)) > 1 ? "Review assignments" : rowInvestorId(t) ? nameOf(rowInvestorId(t)!) : rowAsset(t) ?? rowVendor(t) ?? "Not assigned";
  };
  const related = (t: any) => (t.countedAllocations?.length ?? 0) > 1 ? <span className="break-words">{relatedName(t)}</span> : readOnly ? <span className="break-words">{relatedName(t)}</span> : saving.has(t.id) ? <p className="min-h-9 break-words px-2 py-1.5">{relatedName(t)}{savingNote}</p> : <BankRelatedPicker key={`${t.id}-${valueOf(t)}`} value={valueOf(t)} label={`Related to ${rowDescription(t)}`} vendors={vendors} investors={investors} assets={(d.assets as string[]).map((a) => ({ id: a, name: a }))} managers={d.managers ?? []} category={t.books?.category} counted={!!t.countedOnboardingId} countedInvestor={t.countedOnboardingId ?? undefined} onSave={async (choice) => {
    if (canCount && choice.investor && t.direction !== "out" && Number(t.amount_cents) > 0 && !t.countedOnboardingId && !window.confirm(`Count this ${usd(Math.abs(Number(t.amount_cents)))} wire toward ${nameOf(choice.investor)}'s funding? This cannot be undone here.`)) throw new Error("Assignment not saved. Funding confirmation was canceled.");
    return m.mutateAsync({ row: t, choice });
  }} />;
  const wireStatus = (t: any) => {
    const st = wireFundingStatus({ incoming: t.direction !== "out" && Number(t.amount_cents) > 0, investorId: t.tag?.onboarding_id ?? null, countedOnboardingId: t.countedOnboardingId ?? null, counted: (t.countedAllocations?.length ?? 0) > 0, inBankActivity: true, earlierImportedReceipt: !!t.earlierImportedReceipt, canCount });
    return st ? <WireFundingStatus fundId={fundId} status={st.status} reason={st.reason} bankTransactionId={t.id} onboardingId={t.tag?.onboarding_id ?? null} investorName={t.tag?.onboarding_id ? nameOf(t.tag.onboarding_id) : undefined} amountCents={Number(t.amount_cents)} canCount={canCount && !readOnly} staff={staff} /> : null;
  };
  const categoryOptions = (t: any): SearchableOption[] => [{ value: NONE, label: "No category" }, ...categoryChoices(t.direction === "out" ? "out" : "in").map((c) => ({ value: c.value, label: c.label, detail: c.group }))];
  const suggestedCategory = (t: any) => t.books ? null : ruleCategory(rowDescription(t), t.direction === "out" ? "out" : "in");

  const sortBy = (field: BankActivitySort) => setView({ sort: field, direction: view.sort === field ? (view.direction === "asc" ? "desc" : "asc") : field === "posted_on" || field === "amount" ? "desc" : "asc" });
  const toggle = (id: string, on: boolean) => setPicked((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  const pickedIds = [...picked].filter((id) => rows.some((t) => t.id === id));
  const bulkVendorExcluded = pickedIds.filter((id) => { const t = rows.find((r) => r.id === id); return t && (rowInvestorId(t) || rowAsset(t)); }).length;
  const allVisiblePicked = visible.length > 0 && visible.every((t) => picked.has(t.id));
  const attribution = (t: any) => managementFeeRecipient(t.books?.category, feeLabelName(rowVendor(t), d.managers ?? [], d.managerName));
  const amount = (t: any) => <span className={cn("whitespace-nowrap font-medium tabular-nums", t.direction !== "out" && "text-success")}>{t.direction === "out" ? "-" : "+"}{usd(Math.abs(Number(t.amount_cents)))}</span>;

  const editors = {
    category: (t: any, className?: string) => <SearchableSelect aria-label="Category" placeholder="Add category" searchPlaceholder="Search categories…" className={className ?? ""} options={categoryOptions(t)} value={t.books?.category ?? ""} disabled={saving.has(t.id)} onValueChange={(v) => cm.mutate({ id: t.id, category: v === NONE ? null : v })} />,
  };
  const hints = {
    category: (t: any) => { if (saving.has(t.id)) return savingNote; const sug = suggestedCategory(t); return sug ? <button type="button" className="ml-2 mt-0.5 text-left text-xs text-primary underline" onClick={() => cm.mutate({ id: t.id, category: sug })}>Use suggested: {sug}</button> : null; },
  };
  const plain = (value: string | null, empty: string) => value ?? <span className="text-muted-foreground">{empty}</span>;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Bank activity</CardTitle>
        <CardDescription>Choose one related vendor, investor or asset per line. Management fee lines also offer this fund's managers. Category describes how it appears in the books. Original bank descriptions stay unchanged.{!readOnly && canCount ? " Confirming an incoming investor wire counts it toward funding through the existing checks." : ""}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!readOnly && completionSource && !open && <BankCompletionMatches key={completionSource} fundId={fundId} sourceId={completionSource} investors={investors} canCount={canCount} onClose={() => setCompletionSource(null)} />}
        {view.show === "conflicts" && <div className="space-y-2"><Button variant="outline" onClick={() => setView({ show: "all" })}>Back to all lines</Button>{!readOnly && conflicts.isPending && <p role="status">Loading conflicting assignments…</p>}{!readOnly && conflicts.isError && <p role="alert">Could not load conflicting assignments. <Button variant="outline" onClick={() => void conflicts.refetch()}>Try again</Button></p>}{conflicts.hasNextPage && <Button variant="outline" disabled={conflicts.isFetchingNextPage} onClick={() => void conflicts.fetchNextPage()}>Load more assignments</Button>}</div>}
        {all.length === 0 && !(view.show === "conflicts" && (conflicts.isPending || conflicts.isError)) ? <p className="py-6 text-center text-sm text-muted-foreground">{view.show === "conflicts" ? "No conflicting assignments in the loaded review list." : readOnly ? "No bank transactions have been recorded." : "No transactions yet. Apply a statement or add one below."}</p> : <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Bank activity summary">
            <Tile label="Money in" value={usd(summary.inCents)} active={view.flow === "in"} onClick={() => setView({ flow: view.flow === "in" ? "all" : "in" })} />
            <Tile label="Money out" value={usd(summary.outCents)} active={view.flow === "out"} onClick={() => setView({ flow: view.flow === "out" ? "all" : "out" })} />
            <Tile label="No category yet" value={String(summary.needCategory)} active={view.show === "uncategorized"} onClick={() => setView({ show: view.show === "uncategorized" ? "all" : "uncategorized" })} />
            <Tile label="Not assigned" value={String(summary.needVendor)} active={view.show === "unassigned"} onClick={() => setView({ show: view.show === "unassigned" ? "all" : "unassigned" })} />
          </div>

          <div className="flex flex-wrap gap-2"><Button variant={view.show === "conflicts" ? "default" : "outline"} onClick={() => setView({ show: view.show === "conflicts" ? "all" : "conflicts" })}>Review assignments</Button></div>
          {view.show === "conflicts" && <p className="rounded-md border bg-muted/30 p-3 text-sm">Older lines with several assignments appear here for individual review. Open a line to choose one. Nothing is changed automatically; counted investor wires stay protected.</p>}
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-56 flex-1 basis-full lg:basis-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input aria-label="Search bank activity" className="pl-9" placeholder="Search vendor, description, investor or amount" value={queryText}
                onChange={(e) => { setQueryText(e.target.value); setView({ query: e.target.value }); }} />
            </div>
            <Select value={view.flow} onValueChange={(v) => setView({ flow: v as BankActivityView["flow"] })}>
              <SelectTrigger className="w-full sm:w-36" aria-label="Money in or out"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">In and out</SelectItem><SelectItem value="in">Money in</SelectItem><SelectItem value="out">Money out</SelectItem></SelectContent>
            </Select>
            <Select value={view.show} onValueChange={(v) => setView({ show: v as BankActivityShow })}>
              <SelectTrigger className="w-full sm:w-56" aria-label="Show"><SelectValue /></SelectTrigger>
              <SelectContent>{SHOWS.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={view.category} onValueChange={(v) => setView({ category: v })}>
              <SelectTrigger className="w-full sm:w-52" aria-label="Filter by category"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Every category</SelectItem>{usedCategories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground" aria-live="polite">{rows.length === all.length ? `${all.length} line${all.length === 1 ? "" : "s"}` : `${rows.length} of ${all.length} lines`}</p>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 md:hidden">
                <Label htmlFor={`bank-sort-${fundId}`} className="text-sm">Sort</Label>
                <Select value={`${view.sort}:${view.direction}`} onValueChange={(v) => { const [sort, direction] = v.split(":"); setView({ sort: sort as BankActivitySort, direction: direction as "asc" | "desc" }); }}>
                  <SelectTrigger id={`bank-sort-${fundId}`} className="h-8 w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>{([["posted_on:desc", "Newest first"], ["posted_on:asc", "Oldest first"], ["amount:desc", "Largest amount"], ["amount:asc", "Smallest amount"], ["description:asc", "Description A to Z"], ["assignment:asc", "Related name A to Z"], ["category:asc", "Category A to Z"], ["investor:asc", "Investor A to Z"], ["asset:asc", "Asset A to Z"]] as const).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {filtered && <Button size="sm" variant="ghost" onClick={() => { setQueryText(""); setView({ query: "", show: "all", flow: "all", category: "all" }); }}>Clear filters</Button>}
            </div>
          </div>

          {!readOnly && pickedIds.length > 0 && (
            <div role="region" aria-label="Selected lines" className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
              <p className="px-1 text-sm font-medium">{pickedIds.length} selected</p><p className="text-xs text-muted-foreground">Vendor changes will leave {bulkVendorExcluded} investor or asset lines unchanged.</p>
              <div className="w-52"><SearchableSelect aria-label="Category for selected lines" placeholder="Set category" searchPlaceholder="Search categories…" options={categoryChoices("out").map((c) => ({ value: c.value, label: c.label, detail: c.group }))} value="" disabled={bulkCategory.isPending} onValueChange={(v) => bulkCategory.mutate({ ids: pickedIds.slice(0, 100), category: v })} /></div>
              <div className="w-52"><VendorPicker value={null} vendors={vendors} disabled={vm.isPending} placeholder="Set vendor" label="Vendor for selected lines" onChange={(v) => { if (v) vm.mutate({ ids: pickedIds.slice(0, 100), vendor: v }); }} /></div>
              <Button size="sm" variant="outline" onClick={() => setBulkReview(pickedIds.slice(0, 20))}>Review matching suggestions</Button>
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear selection</Button>
              {pickedIds.length > 100 && <p className="text-xs text-muted-foreground">Saves the first 100 at a time.</p>}
            </div>
          )}

          {rows.length === 0 ? <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">Nothing matches. Try clearing the filters.</p> : <>
            <div className="hidden overflow-x-auto rounded-md border md:block">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-muted/40 text-left"><tr>
                  {!readOnly && <th className="w-9 px-3 py-2"><Checkbox aria-label="Select all lines shown" checked={allVisiblePicked} onCheckedChange={(on) => setPicked(on ? new Set(visible.map((t) => t.id)) : new Set())} /></th>}
                  <SortHeader label="Date" field="posted_on" view={view} onSort={sortBy} />
                  <SortHeader label="Description" field="description" view={view} onSort={sortBy} />
                  <SortHeader label="Amount" field="amount" view={view} onSort={sortBy} className="text-right" />
                  <SortHeader label="Related to" field="assignment" view={view} onSort={sortBy} />
                  <SortHeader label="Category" field="category" view={view} onSort={sortBy} />

                </tr></thead>
                <tbody>
                  {visible.map((t) => (
                    <tr key={t.id} className={cn("border-t align-top hover:bg-muted/30", picked.has(t.id) && "bg-muted/40")}>
                      {!readOnly && <td className="px-3 py-3"><Checkbox aria-label={`Select ${rowDescription(t) || "line"}`} checked={picked.has(t.id)} onCheckedChange={(on) => toggle(t.id, on === true)} /></td>}
                      <td className="px-3 py-3 whitespace-nowrap">{fmtDate(t.posted_on)}</td>
                      <td className="max-w-56 px-3 py-2">
                        <button type="button" className="block w-full rounded-sm py-1 text-left hover:underline focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring" onClick={() => { setReviewSuggestions(false); setOpenId(t.id); }}>
                          <span className="block break-words font-medium">{rowDescription(t) || "No description"}</span>
                          {attribution(t) && <span className="block text-xs text-muted-foreground">{attribution(t)}</span>}
                          <span className="text-xs text-primary">{readOnly ? "View details" : "Details and suggestions"}</span><span className="sr-only">Open details</span>
                        </button>
                      </td>
                      <td className="px-3 py-3 text-right">{amount(t)}</td>
                      <td className="w-64 px-2 py-2">{related(t)}{view.show === "conflicts" && <p className="mt-1 break-words text-xs text-muted-foreground">Recorded: {recordedChoices(t)}</p>}{wireStatus(t)}</td>
                      <td className="w-48 px-1 py-2">{readOnly ? <span className="px-2">{plain(t.books?.category ?? null, "No category")}</span> : <>{editors.category(t, CELL)}{hints.category(t)}</>}</td>

                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-2 md:hidden">
              {visible.map((t) => {
                const investor = rowInvestorId(t);
                const needs = readOnly ? [] : rowNeeds(t);
                return <li key={t.id}>
                  <button type="button" className="w-full rounded-md border p-3 text-left focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring" onClick={() => { setReviewSuggestions(false); setOpenId(t.id); }}>
                    <span className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                      <span className="min-w-0"><span className="block break-words font-medium">{relatedName(t)}</span><span className="block text-xs text-muted-foreground">{fmtDate(t.posted_on)}{` · ${rowDescription(t)}`}</span></span>
                      {amount(t)}
                    </span>
                    <span className="mt-2 flex flex-wrap gap-1">
                      {t.books?.category && <Badge variant="secondary">{t.books.category}</Badge>}
                      {attribution(t) && <Badge variant="outline">{attribution(t)}</Badge>}
                      <Badge variant="outline">{relatedName(t)}</Badge>
                      {needs.map((n) => <Badge key={n} variant="outline" className="border-warning text-warning">Needs {n.toLowerCase()}</Badge>)}
                    </span>
                  </button>
                  {wireStatus(t)}
                </li>;
              })}
            </ul>
            {rows.length > shown && <div className="text-center"><Button variant="outline" size="sm" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</Button></div>}
          </>}
        </>}
      </CardContent>

      <Sheet open={Boolean(open)} onOpenChange={(next) => { if (!next) { if (openId === focusId) onFocusDone?.(); setOpenId(null); } }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {open && <>
            <SheetHeader>
              <SheetDescription className="flex items-center gap-1">{open.direction === "out" ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownLeft className="size-4" aria-hidden />}{open.direction === "out" ? "Money out" : "Money in"} · {fmtDate(open.posted_on)}</SheetDescription>
              <SheetTitle className="text-3xl">{amount(open)}</SheetTitle>
            </SheetHeader>
            <div className="mt-4 space-y-5">
              <div className="rounded-md bg-muted/40 p-3 text-sm"><p className="text-xs text-muted-foreground">From the bank</p><p className="break-words font-medium">{rowDescription(open) || "No description"}</p>{open.name && open.description && open.description !== open.name && <p className="mt-1 break-words text-xs text-muted-foreground">{open.description}</p>}{String(open.description ?? "").startsWith("From statement ") && <p className="mt-1 text-xs text-muted-foreground">{readOnly ? "Statement review shows this same record." : "Changes here show in Statement review too."}</p>}</div>
              {!readOnly && <div className="space-y-3"><Button variant="outline" size="sm" onClick={() => setReviewSuggestions(!reviewSuggestions)}>{reviewSuggestions ? "Hide suggestions" : "Review matching suggestions"}</Button>{bankAssignmentCount(bankAssignmentFromTag(open.tag)) === 1 && completionSource !== open.id && <Button variant="outline" size="sm" onClick={() => setCompletionSource(open.id)}>Find unfinished matching lines</Button>}{reviewSuggestions && <BankActivitySuggestions key={open.id} fundId={fundId} ids={[open.id]} investors={investors} staff={staff} />}</div>}
              <Field label="Related to" help="Choose one related name. Management fees also offer this fund's managers. Changes replace the previous assignment.">{view.show === "conflicts" && <p className="mb-2 break-words text-xs">Recorded: {recordedChoices(open)}</p>}{related(open)}</Field>
              {!readOnly && completionSource && <BankCompletionMatches key={completionSource} fundId={fundId} sourceId={completionSource} investors={investors} canCount={canCount} onClose={() => setCompletionSource(null)} />}
              <Field label="Category" help={readOnly ? undefined : "How this line shows in the books."}>{readOnly ? plain(open.books?.category ?? null, "No category") : <>{editors.category(open)}{hints.category(open)}</>}</Field>
              <InBooksLink fundId={fundId} category={open.books?.category} description={rowDescription(open)} />
              <div className="flex items-center justify-between gap-2 border-t pt-4">
                <Button variant="outline" size="sm" disabled={openIndex <= 0} onClick={() => setOpenId(rows[openIndex - 1]?.id ?? null)}><ChevronLeft className="mr-1 size-4" aria-hidden />Previous</Button>
                <p className="text-xs text-muted-foreground">{openIndex >= 0 ? `${openIndex + 1} of ${rows.length}` : "Not in this view"}</p>
                <Button variant="outline" size="sm" disabled={openIndex < 0 || openIndex >= rows.length - 1} onClick={() => setOpenId(rows[openIndex + 1]?.id ?? null)}>Next<ChevronRight className="ml-1 size-4" aria-hidden /></Button>
              </div>
            </div>
          </>}
        </SheetContent>
      </Sheet>
      <Dialog open={Boolean(bulkReview)} onOpenChange={(next) => { if (!next) setBulkReview(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Review selected bank lines</DialogTitle><DialogDescription>Select the suggestions you want on the lines you picked, then apply them together. Each line keeps one Related to choice.</DialogDescription></DialogHeader>{bulkReview && <BankActivitySuggestions fundId={fundId} ids={bulkReview} investors={investors} staff={staff} bulk onDone={() => setBulkReview(null)} />}</DialogContent>
      </Dialog>
    </Card>
  );
}

function Tile({ label, value, active, onClick }: { label: string; value: string; active: boolean; onClick: () => void }) {
  return <button type="button" aria-pressed={active} onClick={onClick} className={cn("rounded-md border bg-background p-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring", active && "border-primary bg-muted/40")}>
    <span className="block text-xs text-muted-foreground">{label}</span><span className="mt-1 block text-lg font-semibold tabular-nums">{value}</span>
  </button>;
}

function Field({ label, help, children }: { label: string; help?: string | undefined; children: React.ReactNode }) {
  return <div className="space-y-1 text-sm"><p className="font-medium">{label}</p><div>{children}</div>{help && <p className="text-xs text-muted-foreground">{help}</p>}</div>;
}

function SortHeader({ label, field, view, onSort, className = "" }: { label: string; field: BankActivitySort; view: BankActivityView; onSort: (field: BankActivitySort) => void; className?: string }) {
  const active = view.sort === field;
  return <th aria-sort={active ? (view.direction === "asc" ? "ascending" : "descending") : "none"} className={`px-3 py-2 whitespace-nowrap ${className}`}>
    <button type="button" aria-label={`Sort by ${label}`} onClick={() => onSort(field)} className="inline-flex items-center gap-1 rounded-sm font-medium focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-ring">
      {label}{active ? view.direction === "asc" ? <ArrowUp className="size-3.5" aria-hidden /> : <ArrowDown className="size-3.5" aria-hidden /> : <ArrowUpDown className="size-3.5 text-muted-foreground" aria-hidden />}
    </button>
  </th>;
}

/** Pick a vendor this fund already uses, or type a new name to add it. */
function VendorPicker({ value, vendors, onChange, disabled, className, placeholder = "Add vendor", label = "Vendor" }: {
  value: string | null; vendors: string[]; onChange: (vendor: string | null) => void; disabled?: boolean; className?: string | undefined; placeholder?: string; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const choices = vendorChoices(value ? [...vendors, value] : vendors, search);
  const choose = (vendor: string | null) => { onChange(vendor); setOpen(false); setSearch(""); };
  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); setSearch(""); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-label={label} aria-expanded={open} disabled={disabled} className={cn("h-9 w-full min-w-0 justify-between font-normal", !value && "text-muted-foreground", className)}>
          <span className="min-w-0 truncate">{value ?? placeholder}</span><ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[calc(100vw-2rem)] p-0">
        <Command>
          <CommandInput aria-label={`Search ${label} or type a new name`} placeholder="Search or type a new vendor…" value={search} onValueChange={setSearch} maxLength={120} />
          <CommandList>
            <CommandEmpty>Type a name to add a vendor.</CommandEmpty>
            {choices.create && <CommandGroup heading="New vendor"><CommandItem value={`__new ${choices.create}`} keywords={[choices.create]} onSelect={() => choose(choices.create)}><Plus className="size-4 shrink-0" aria-hidden /><span className="min-w-0 break-words">Add “{choices.create}”</span></CommandItem></CommandGroup>}
            {choices.vendors.length > 0 && <CommandGroup heading="Vendors on this fund">
              {choices.vendors.map((vendor) => <CommandItem key={vendor} value={vendor} onSelect={() => choose(vendor)}><Check className={cn("size-4 shrink-0", vendor === value ? "opacity-100" : "opacity-0")} aria-hidden /><span className="min-w-0 break-words">{vendor}</span></CommandItem>)}
            </CommandGroup>}
            {VENDOR_SUGGESTION_GROUPS.map((group) => {
              const suggestions = choices.suggestions.filter((vendor) => vendor.group === group);
              return suggestions.length > 0 && <CommandGroup key={group} heading={`Suggested: ${group}`}>
                {suggestions.map((vendor) => <CommandItem key={vendor.name} value={vendor.name} onSelect={() => choose(vendor.name)}><Check className={cn("size-4 shrink-0", vendor.name === value ? "opacity-100" : "opacity-0")} aria-hidden /><span className="min-w-0 break-words">{vendor.name}</span></CommandItem>)}
              </CommandGroup>;
            })}
            {value && <CommandGroup><CommandItem value="__remove vendor" keywords={["remove", "none"]} onSelect={() => choose(null)}><X className="size-4 shrink-0" aria-hidden />Remove vendor</CommandItem></CommandGroup>}
          </CommandList>
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">Suggestions are shared starting points. Your custom vendor list stays with this fund.</p>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
