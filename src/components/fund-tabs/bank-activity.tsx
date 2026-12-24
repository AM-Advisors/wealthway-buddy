import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowDownLeft, ArrowUp, ArrowUpDown, ArrowUpRight, Check, ChevronLeft, ChevronRight, ChevronsUpDown, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";

import { BankActivitySuggestions } from "@/components/bank-activity-suggestions";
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
import { ruleCategory } from "@/lib/fund-books-model";
import { invalidateFund } from "@/lib/fund-query-keys";
import { categorizeTransactionFn, categorizeTransactionsFn, setTransactionVendorFn, tagTransactionFn } from "@/lib/fund-tabs.functions";
import { cn } from "@/lib/utils";
import { fmtDate, usd } from "./shared";

const NONE = "__none";
const PAGE = 50;
const DEFAULT_VIEW = normalizeBankActivityView({});
const CELL = "h-8 border-transparent bg-transparent px-2 shadow-none hover:border-input hover:bg-background";
const SHOWS: [BankActivityShow, string][] = [["all", "All lines"], ["uncategorized", "No category yet"], ["no_vendor", "Payments with no vendor"], ["unmatched", "Nothing set yet"], ["investor", "Matched to an investor"], ["asset", "Matched to an asset"]];

type Props = {
  fundId: string; d: any; readOnly?: boolean; staff?: boolean;
  /** Harmonious or a manager listed on this fund: picking an investor counts the wire toward funding. */
  canCount?: boolean;
  /** Sorting and filters kept in the page address when the page provides them; otherwise kept on this screen only. */
  view?: BankActivityView; onViewChange?: (view: BankActivityView) => void;
};

/** Bank activity: every bank line with its vendor, category, investor and asset. Saving uses the existing category and match rules. */
export function Transactions({ fundId, d, readOnly = false, staff = false, canCount = staff, view: givenView, onViewChange }: Props) {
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

  const all = d.transactions as any[];
  const investors = d.investors as { id: string; name: string }[];
  const vendors = (d.vendors ?? []) as string[];
  const investorName = (id: string) => investors.find((i) => i.id === id)?.name ?? null;
  const nameOf = (id: string) => investorName(id) ?? "this investor";
  const rows = useMemo(() => sortBankActivity(filterBankActivity(all, view, investorName), view.sort, view.direction, investorName), [all, view, investors]); // eslint-disable-line react-hooks/exhaustive-deps
  const summary = useMemo(() => bankActivitySummary(all), [all]);
  const visible = rows.slice(0, shown);
  const open = openId ? all.find((t) => t.id === openId) ?? null : null;
  const openIndex = open ? rows.findIndex((t) => t.id === open.id) : -1;
  const filtered = view.query !== "" || view.show !== "all" || view.flow !== "all" || view.category !== "all";
  const usedCategories = [...new Set(all.map((t) => t.books?.category).filter(Boolean))].sort() as string[];

  const refreshBooks = () => { void invalidateFund(qc, fundId); void qc.invalidateQueries({ queryKey: ["fund-books", fundId] }); };
  const categorize = useServerFn(categorizeTransactionFn);
  const cm = useMutation({
    mutationFn: (v: { id: string; category: string | null }) => categorize({ data: { fundId, bankTransactionId: v.id, category: v.category } }),
    onSuccess: refreshBooks, onError: (e: Error) => toast.error(e.message),
  });
  const categorizeMany = useServerFn(categorizeTransactionsFn);
  const bulkCategory = useMutation({
    mutationFn: (v: { ids: string[]; category: string | null }) => categorizeMany({ data: { fundId, bankTransactionIds: v.ids, category: v.category } }),
    onSuccess: (_r, v) => { toast.success(`Category saved on ${v.ids.length} line${v.ids.length === 1 ? "" : "s"}.`); setPicked(new Set()); refreshBooks(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const saveVendor = useServerFn(setTransactionVendorFn);
  const vm = useMutation({
    mutationFn: (v: { ids: string[]; vendor: string | null; from?: any }) => saveVendor({ data: { fundId, bankTransactionIds: v.ids, vendor: v.vendor } }),
    onSuccess: (r: any, v) => {
      void qc.invalidateQueries({ queryKey: ["fund-books", fundId] });
      // Statement review shows the same record, so it reloads too.
      void qc.invalidateQueries({ queryKey: ["bank-statement-detail", fundId] });
      if (v.ids.length > 1) { toast.success(`Vendor saved on ${v.ids.length} lines.`); setPicked(new Set()); return; }
      const similar = v.from && r?.vendor ? similarWithoutVendor(v.from, all) : [];
      if (similar.length) toast.success(`Vendor saved as ${r.vendor}.`, { duration: 10000, action: { label: `Also name ${similar.length} similar line${similar.length === 1 ? "" : "s"}`, onClick: () => vm.mutate({ ids: similar.slice(0, 100), vendor: r.vendor }) } });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const tag = useServerFn(tagTransactionFn);
  const m = useMutation({
    mutationFn: (v: { id: string; onboardingId: string | null; assetLabel: string | null }) => tag({ data: { fundId, bankTransactionId: v.id, onboardingId: v.onboardingId, assetLabel: v.assetLabel } }),
    onSuccess: (r: any) => {
      if (r?.funding === "funded") toast.success("Wire counted. This investor is now funded.");
      else if (r?.funding === "counted") toast.success("Wire counted toward this investor. The amount doesn't equal their commitment yet.");
      else if (r?.funding === "not_counted") toast.error(`Investor saved on this line, but the wire was not counted toward funding. ${r.note ?? ""}`.trim());
      void qc.invalidateQueries({ queryKey: ["fund-books", fundId] });
      // Statement review shows the same record, so it reloads too.
      void qc.invalidateQueries({ queryKey: ["bank-statement-detail", fundId] });
      if (r?.funding === "funded" || r?.funding === "counted") {
        void invalidateFund(qc, fundId);
        void qc.invalidateQueries({ predicate: (x) => ["onboarding-review", "onboarding-queue", "fund-investor", "fund-investor-records", "investor-record", "investment-readiness", "onboarding"].includes(String(x.queryKey[0])) });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const pickInvestor = (t: any, v: string) => {
    const onboardingId = v === NONE ? null : v;
    // Harmonious or the fund's manager picking the investor on an incoming wire counts it toward their funding, so ask first.
    if (canCount && onboardingId && t.direction !== "out" && Number(t.amount_cents) > 0 && !t.countedOnboardingId
      && !window.confirm(`Count this ${usd(Math.abs(Number(t.amount_cents)))} wire toward ${nameOf(onboardingId)}'s funding? This can't be undone here.`)) return;
    m.mutate({ id: t.id, onboardingId, assetLabel: t.tag?.asset_label ?? null });
  };
  const pickAsset = (t: any, v: string) => m.mutate({ id: t.id, onboardingId: t.tag?.onboarding_id ?? null, assetLabel: v === NONE ? null : v });
  const pickVendor = (t: any, vendor: string | null) => vm.mutate({ ids: [t.id], vendor, from: t });

  const investorOptions: SearchableOption[] = [{ value: NONE, label: "No investor" }, ...investors.map((i) => ({ value: i.id, label: i.name }))];
  const assetOptions: SearchableOption[] = [{ value: NONE, label: "No asset" }, ...(d.assets as string[]).map((a) => ({ value: a, label: a }))];
  const categoryOptions = (t: any): SearchableOption[] => [{ value: NONE, label: "No category" }, ...categoryChoices(t.direction === "out" ? "out" : "in").map((c) => ({ value: c.value, label: c.label, detail: c.group }))];
  const suggestedCategory = (t: any) => t.books ? null : ruleCategory(rowDescription(t), t.direction === "out" ? "out" : "in");

  const sortBy = (field: BankActivitySort) => setView({ sort: field, direction: view.sort === field ? (view.direction === "asc" ? "desc" : "asc") : field === "posted_on" || field === "amount" ? "desc" : "asc" });
  const toggle = (id: string, on: boolean) => setPicked((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next; });
  const pickedIds = [...picked].filter((id) => rows.some((t) => t.id === id));
  const allVisiblePicked = visible.length > 0 && visible.every((t) => picked.has(t.id));
  const attribution = (t: any) => managementFeeRecipient(t.books?.category, d.managerName);
  const amount = (t: any) => <span className={cn("whitespace-nowrap font-medium tabular-nums", t.direction !== "out" && "text-success")}>{t.direction === "out" ? "-" : "+"}{usd(Math.abs(Number(t.amount_cents)))}</span>;

  const editors = {
    vendor: (t: any, className?: string) => <VendorPicker value={rowVendor(t)} vendors={vendors} disabled={vm.isPending} className={className} onChange={(v) => pickVendor(t, v)} />,
    category: (t: any, className?: string) => <SearchableSelect aria-label="Category" placeholder="Add category" searchPlaceholder="Search categories…" className={className ?? ""} options={categoryOptions(t)} value={t.books?.category ?? ""} disabled={cm.isPending} onValueChange={(v) => cm.mutate({ id: t.id, category: v === NONE ? null : v })} />,
    investor: (t: any, className?: string) => t.countedOnboardingId
      ? <span className="block px-2 font-medium">{nameOf(t.countedOnboardingId)}</span>
      : <SearchableSelect aria-label="Investor" placeholder="Add investor" searchPlaceholder="Search investors…" className={className ?? ""} options={investorOptions} value={t.tag?.onboarding_id ?? ""} disabled={m.isPending} onValueChange={(v) => pickInvestor(t, v)} />,
    asset: (t: any, className?: string) => <SearchableSelect aria-label="Asset" placeholder="Add asset" searchPlaceholder="Search assets…" className={className ?? ""} options={assetOptions} value={rowAsset(t) ?? ""} disabled={m.isPending} onValueChange={(v) => pickAsset(t, v)} />,
  };
  const hints = {
    vendor: (t: any) => { const sug = suggestedVendor(t, all); return sug ? <button type="button" className="ml-2 mt-0.5 text-left text-xs text-primary underline" disabled={vm.isPending} onClick={() => pickVendor(t, sug)}>Use {sug}</button> : null; },
    category: (t: any) => { const sug = suggestedCategory(t); return sug ? <button type="button" className="ml-2 mt-0.5 text-left text-xs text-primary underline" disabled={cm.isPending} onClick={() => cm.mutate({ id: t.id, category: sug })}>Use suggested: {sug}</button> : null; },
    investor: (t: any) => t.countedOnboardingId ? <Badge className="ml-2 mt-1">Counted toward funding</Badge> : canCount && t.tag?.onboarding_id && t.direction !== "out" ? <button type="button" className="ml-2 mt-0.5 text-left text-xs text-primary underline" disabled={m.isPending} onClick={() => pickInvestor(t, t.tag.onboarding_id)}>Not counted yet. Count toward funding</button> : null,
  };
  const plain = (value: string | null, empty: string) => value ?? <span className="text-muted-foreground">{empty}</span>;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Bank activity</CardTitle>
        <CardDescription>{readOnly ? "Recorded bank activity with its vendors, categories and investor or asset matches. These records cannot be changed here." : `Name the vendor and pick a category on each line so it shows in the books. Match incoming wires to the investor they came from and payments to the asset they were for. ${staff ? "Picking the investor on an incoming wire counts it toward their funding right away." : "Harmonious confirms each investor wire before it counts toward funding."}`}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {all.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">{readOnly ? "No bank transactions have been recorded." : "No transactions yet. Apply a statement or add one below."}</p> : <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Bank activity summary">
            <Tile label="Money in" value={usd(summary.inCents)} active={view.flow === "in"} onClick={() => setView({ flow: view.flow === "in" ? "all" : "in" })} />
            <Tile label="Money out" value={usd(summary.outCents)} active={view.flow === "out"} onClick={() => setView({ flow: view.flow === "out" ? "all" : "out" })} />
            <Tile label="No category yet" value={String(summary.needCategory)} active={view.show === "uncategorized"} onClick={() => setView({ show: view.show === "uncategorized" ? "all" : "uncategorized" })} />
            <Tile label="Payments with no vendor" value={String(summary.needVendor)} active={view.show === "no_vendor"} onClick={() => setView({ show: view.show === "no_vendor" ? "all" : "no_vendor" })} />
          </div>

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
                  <SelectContent>{([["posted_on:desc", "Newest first"], ["posted_on:asc", "Oldest first"], ["amount:desc", "Largest amount"], ["amount:asc", "Smallest amount"], ["description:asc", "Description A to Z"], ["vendor:asc", "Vendor A to Z"], ["category:asc", "Category A to Z"], ["investor:asc", "Investor A to Z"], ["asset:asc", "Asset A to Z"]] as const).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {filtered && <Button size="sm" variant="ghost" onClick={() => { setQueryText(""); setView({ query: "", show: "all", flow: "all", category: "all" }); }}>Clear filters</Button>}
            </div>
          </div>

          {!readOnly && pickedIds.length > 0 && (
            <div role="region" aria-label="Selected lines" className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
              <p className="px-1 text-sm font-medium">{pickedIds.length} selected</p>
              <div className="w-52"><SearchableSelect aria-label="Category for selected lines" placeholder="Set category" searchPlaceholder="Search categories…" options={categoryChoices("out").map((c) => ({ value: c.value, label: c.label, detail: c.group }))} value="" disabled={bulkCategory.isPending} onValueChange={(v) => bulkCategory.mutate({ ids: pickedIds.slice(0, 100), category: v })} /></div>
              <div className="w-52"><VendorPicker value={null} vendors={vendors} disabled={vm.isPending} placeholder="Set vendor" label="Vendor for selected lines" onChange={(v) => { if (v) vm.mutate({ ids: pickedIds.slice(0, 100), vendor: v }); }} /></div>
              <Button size="sm" variant="outline" onClick={() => setBulkReview(pickedIds.slice(0, 20))}>Review matching suggestions</Button>
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear selection</Button>
              {pickedIds.length > 100 && <p className="text-xs text-muted-foreground">Saves the first 100 at a time.</p>}
            </div>
          )}

          {rows.length === 0 ? <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">Nothing matches. Try clearing the filters.</p> : <>
            <div className="hidden overflow-x-auto rounded-md border md:block">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="bg-muted/40 text-left"><tr>
                  {!readOnly && <th className="w-9 px-3 py-2"><Checkbox aria-label="Select all lines shown" checked={allVisiblePicked} onCheckedChange={(on) => setPicked(on ? new Set(visible.map((t) => t.id)) : new Set())} /></th>}
                  <SortHeader label="Date" field="posted_on" view={view} onSort={sortBy} />
                  <SortHeader label="Description" field="description" view={view} onSort={sortBy} />
                  <SortHeader label="Amount" field="amount" view={view} onSort={sortBy} className="text-right" />
                  <SortHeader label="Vendor" field="vendor" view={view} onSort={sortBy} />
                  <SortHeader label="Category" field="category" view={view} onSort={sortBy} />
                  <SortHeader label="Investor" field="investor" view={view} onSort={sortBy} />
                  <SortHeader label="Asset" field="asset" view={view} onSort={sortBy} />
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
                      <td className="w-40 px-1 py-2">{readOnly ? <span className="px-2">{plain(rowVendor(t), "No vendor")}</span> : <>{editors.vendor(t, CELL)}{hints.vendor(t)}</>}</td>
                      <td className="w-48 px-1 py-2">{readOnly ? <span className="px-2">{plain(t.books?.category ?? null, "No category")}</span> : <>{editors.category(t, CELL)}{hints.category(t)}</>}</td>
                      <td className="w-40 px-1 py-2">{readOnly ? <span className="px-2">{plain(rowInvestorId(t) ? nameOf(rowInvestorId(t)!) : null, "Not matched")}</span> : <>{editors.investor(t, CELL)}{hints.investor(t)}</>}</td>
                      <td className="w-40 px-1 py-2">{readOnly ? <span className="px-2">{plain(rowAsset(t), "Not matched")}</span> : editors.asset(t, CELL)}</td>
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
                      <span className="min-w-0"><span className="block break-words font-medium">{rowVendor(t) ?? (rowDescription(t) || "No description")}</span><span className="block text-xs text-muted-foreground">{fmtDate(t.posted_on)}{rowVendor(t) ? ` · ${rowDescription(t)}` : ""}</span></span>
                      {amount(t)}
                    </span>
                    <span className="mt-2 flex flex-wrap gap-1">
                      {t.books?.category && <Badge variant="secondary">{t.books.category}</Badge>}
                      {attribution(t) && <Badge variant="outline">{attribution(t)}</Badge>}
                      {investor && <Badge variant="outline">{nameOf(investor)}</Badge>}
                      {rowAsset(t) && <Badge variant="outline">{rowAsset(t)}</Badge>}
                      {needs.map((n) => <Badge key={n} variant="outline" className="border-warning text-warning">Needs {n.toLowerCase()}</Badge>)}
                    </span>
                  </button>
                </li>;
              })}
            </ul>
            {rows.length > shown && <div className="text-center"><Button variant="outline" size="sm" onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</Button></div>}
          </>}
        </>}
      </CardContent>

      <Sheet open={Boolean(open)} onOpenChange={(next) => { if (!next) setOpenId(null); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {open && <>
            <SheetHeader>
              <SheetDescription className="flex items-center gap-1">{open.direction === "out" ? <ArrowUpRight className="size-4" aria-hidden /> : <ArrowDownLeft className="size-4" aria-hidden />}{open.direction === "out" ? "Money out" : "Money in"} · {fmtDate(open.posted_on)}</SheetDescription>
              <SheetTitle className="text-3xl">{amount(open)}</SheetTitle>
            </SheetHeader>
            <div className="mt-4 space-y-5">
              <div className="rounded-md bg-muted/40 p-3 text-sm"><p className="text-xs text-muted-foreground">From the bank</p><p className="break-words font-medium">{rowDescription(open) || "No description"}</p>{open.name && open.description && open.description !== open.name && <p className="mt-1 break-words text-xs text-muted-foreground">{open.description}</p>}{String(open.description ?? "").startsWith("From statement ") && <p className="mt-1 text-xs text-muted-foreground">{readOnly ? "Statement review shows this same record." : "Changes here show in Statement review too."}</p>}</div>
              {!readOnly && <div className="space-y-3"><Button variant="outline" size="sm" onClick={() => setReviewSuggestions(!reviewSuggestions)}>{reviewSuggestions ? "Hide suggestions" : "Review matching suggestions"}</Button>{reviewSuggestions && <BankActivitySuggestions key={open.id} fundId={fundId} ids={[open.id]} investors={investors} staff={staff} />}</div>}
              <Field label="Vendor" help={readOnly ? undefined : "Who was paid or who paid. Pick one or type a new name."}>{readOnly ? plain(rowVendor(open), "No vendor") : <>{editors.vendor(open)}{hints.vendor(open)}</>}</Field>
              <Field label="Category" help={readOnly ? undefined : "How this line shows in the books."}>{readOnly ? plain(open.books?.category ?? null, "No category") : <>{editors.category(open)}{hints.category(open)}</>}</Field>
              <Field label="Investor" help={readOnly ? undefined : open.direction === "out" ? "For money paid to an investor, such as a distribution." : canCount ? "The investor this wire came from. Picking one counts it toward their funding." : "The investor this wire came from. Harmonious or the fund's manager confirms it before it counts toward funding."}>{readOnly ? plain(rowInvestorId(open) ? nameOf(rowInvestorId(open)!) : null, "Not matched") : <>{editors.investor(open)}{hints.investor(open)}</>}</Field>
              <Field label="Asset" help={readOnly ? undefined : "The investment this money was for or came from."}>{readOnly ? plain(rowAsset(open), "Not matched") : editors.asset(open)}</Field>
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
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Review selected bank lines</DialogTitle><DialogDescription>Approve category and vendor suggestions for the lines you selected. Investor and asset matches require individual review.</DialogDescription></DialogHeader>{bulkReview && <BankActivitySuggestions fundId={fundId} ids={bulkReview} investors={investors} staff={staff} bulk onDone={() => setBulkReview(null)} />}</DialogContent>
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
