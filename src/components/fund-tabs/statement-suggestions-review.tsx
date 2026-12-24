import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { updateStatementLinesFn } from "@/lib/fund-books.functions";
import { invalidateFundMoney } from "@/lib/fund-query-keys";
import { statementNameSuggestions, type StatementNameSuggestion } from "@/lib/statement-name-suggestions";
import { STATEMENT_BATCH_LIMIT, statementSuggestionSave, suggestionKey, unambiguousStatementPick, type StatementPick } from "@/lib/statement-suggestion-batch";
import { fmtDate, usd } from "./shared";

const KIND = { category: "What it is", vendor: "Vendor", manager: "Fund manager", investor: "Investor", asset: "Asset" } as const;

/** Several statement lines reviewed together. Saves associations only; Apply statement stays the separate step that posts lines and runs funding checks. */
export function StatementSuggestionsReview({ fundId, statement, investors }: { fundId: string; statement: any; investors: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const save = useServerFn(updateStatementLinesFn);
  const [openReview, setOpenReview] = useState(false);
  const [picks, setPicks] = useState<Record<string, StatementPick>>({});
  const [outcomes, setOutcomes] = useState<{ lineId: string; saved: boolean; note: string | null; description: string }[] | null>(null);
  const all = useMemo(() => {
    const names = { bankName: statement.bank_name, vendors: statement.vendors ?? [], managers: statement.managers ?? [], investors, assets: statement.investments ?? [] };
    return ((statement.lines ?? []) as any[])
      .filter((line) => !line.applied_tx_id && !line.skip && line.activity?.state !== "recorded")
      .map((line) => ({ line, suggestions: statementNameSuggestions(line, names, statement.lines ?? []) }))
      .filter((item) => item.suggestions.length > 0);
  }, [statement, investors]);
  const shown = all.slice(0, STATEMENT_BATCH_LIMIT);
  // Only choices still offered count. A suggestion that disappeared after a refresh is never sent.
  const current = (lineId: string, suggestions: StatementNameSuggestion[]): StatementPick => {
    const pick = picks[lineId] ?? {};
    const still = (item: StatementNameSuggestion | undefined) => item && suggestions.some((other) => suggestionKey(other) === suggestionKey(item)) ? item : undefined;
    return { category: still(pick.category), related: still(pick.related) };
  };
  const saves = shown.flatMap((item) => { const next = statementSuggestionSave(item.line, current(item.line.id, item.suggestions)); return next ? [next] : []; });
  const mutation = useMutation({
    mutationFn: () => save({ data: { fundId, lines: saves } }),
    onSuccess: (result) => {
      const describe = (id: string) => String(shown.find((item) => item.line.id === id)?.line.description ?? "Statement line");
      setOutcomes(result.outcomes.map((item) => ({ ...item, description: describe(item.lineId) })));
      const unsaved = new Set(result.outcomes.filter((item) => !item.saved).map((item) => item.lineId));
      setPicks((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => unsaved.has(id))));
      const saved = result.outcomes.length - unsaved.size;
      if (saved) toast.success(`Suggestions saved on ${saved} line${saved === 1 ? "" : "s"}. Apply the statement after reviewing all lines.`);
      if (unsaved.size) toast.warning(`${unsaved.size} line${unsaved.size === 1 ? " was" : "s were"} not saved. Check the results below.`);
      void invalidateFundMoney(qc, fundId);
    },
    onError: (error: Error) => toast.error(error.message),
  });
  if (!all.length && !outcomes) return null;
  const toggle = (lineId: string, item: StatementNameSuggestion, checked: boolean) => setPicks((previous) => {
    const group = item.kind === "category" ? "category" : "related";
    const next: StatementPick = { ...previous[lineId] };
    if (checked) next[group] = item; else delete next[group];
    return { ...previous, [lineId]: next };
  });
  const selectAll = () => setPicks(Object.fromEntries(shown.flatMap((item) => { const pick = unambiguousStatementPick(item.suggestions); return pick.category || pick.related ? [[item.line.id, pick]] : []; })));
  const needChoice = shown.filter((item) => item.suggestions.filter((s) => s.kind !== "category").length > 1).length;
  return <section aria-label="Matching suggestions for this statement" className="min-w-0 space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-4">
    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0"><h4 className="font-semibold text-primary">Matching suggestions</h4><p className="mt-1 text-sm text-muted-foreground">{all.length ? `${all.length} line${all.length === 1 ? " has" : "s have"} suggested matches from this fund’s saved names.` : "No more suggested matches on this statement."} Select the ones you want and apply them together.</p></div>
      {all.length > 0 && <Button size="sm" variant="outline" aria-expanded={openReview} onClick={() => setOpenReview(!openReview)}>{openReview ? "Hide suggestions" : "Review all suggestions"}</Button>}
    </div>
    {openReview && all.length > 0 && <>
      <p className="text-sm text-muted-foreground">This saves the matches you reviewed on each line. Apply statement is still the separate step that posts the lines and runs the funding checks.</p>
      {all.length > shown.length && <p className="text-sm">Showing the first {shown.length} lines. More appear as these are saved.</p>}
      <div className="grid gap-2 rounded-md border bg-background p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <p role="status" className="text-sm"><span className="font-medium">{saves.length} of {shown.length} line{shown.length === 1 ? "" : "s"} selected.</span>{needChoice > 0 ? ` ${needChoice} ${needChoice === 1 ? "line has" : "lines have"} more than one possible match and ${needChoice === 1 ? "needs" : "need"} your choice.` : ""}</p>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={mutation.isPending} onClick={selectAll}>Select all eligible matches</Button><Button size="sm" variant="ghost" disabled={mutation.isPending || !saves.length} onClick={() => setPicks({})}>Clear selection</Button></div>
      </div>
      {shown.map(({ line, suggestions }) => {
        const pick = current(line.id, suggestions);
        const related = suggestions.filter((item) => item.kind !== "category");
        return <article key={line.id} className="min-w-0 space-y-2 rounded-md border bg-background p-3 text-sm">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><p className="break-words font-medium">{line.description}</p><p className="whitespace-nowrap tabular-nums">{line.direction === "in" ? "+" : "−"}{usd(Number(line.amount_cents))}</p></div>
          <p className="text-xs text-muted-foreground">{fmtDate(line.posted_on)}</p>
          {related.length > 1 && <p className="font-medium">More than one possible match. Choose one Related to.</p>}
          {suggestions.map((item) => {
            const group = item.kind === "category" ? pick.category : pick.related;
            return <label key={suggestionKey(item)} className="flex items-start gap-2 border-t pt-2">
              <Checkbox className="mt-0.5 shrink-0" aria-label={`${KIND[item.kind]} ${item.label} for ${line.description}`} checked={Boolean(group && suggestionKey(group) === suggestionKey(item))} disabled={mutation.isPending} onCheckedChange={(checked) => toggle(line.id, item, checked === true)} />
              <span className="min-w-0"><span className="break-words"><span className="font-medium">{item.kind === "category" ? "What it is" : `Related to (${KIND[item.kind].toLowerCase()})`}</span>: {item.label}</span><span className="block text-xs text-muted-foreground">{item.evidence}</span></span>
            </label>;
          })}
        </article>;
      })}
    </>}
    {outcomes && <div role="status" aria-label="Results for each line" className="space-y-1 rounded-md border bg-background p-3 text-sm">{outcomes.map((item) => <p key={item.lineId} className="break-words"><span className="font-medium">{item.description}</span>: {item.saved ? "Saved. Apply the statement to post it." : `Not saved. ${item.note ?? "Check this line."}`}</p>)}</div>}
    {openReview && all.length > 0 && <div className="flex flex-wrap justify-end gap-2"><Button size="sm" disabled={!saves.length || mutation.isPending} onClick={() => mutation.mutate()}>{mutation.isPending ? "Applying…" : `Apply selected${saves.length ? ` (${saves.length})` : ""}`}</Button></div>}
  </section>;
}
