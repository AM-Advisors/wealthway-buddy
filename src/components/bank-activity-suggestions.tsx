import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { bankSuggestionsFn, approveBankSuggestionsFn, bankCompletionMatchesFn } from "@/lib/fund-tabs.functions";
import { rowDescription, type BankSuggestionReview, type SuggestionApproval, type SuggestionField } from "@/lib/bank-activity-model";
import { invalidateFund } from "@/lib/fund-query-keys";
import { fmtDate, usd } from "@/components/fund-tabs/shared";

const LABELS = { vendor: "Vendor", category: "Category", investor: "Investor", asset: "Asset" };

/** One deliberate approval, using source evidence rather than guessing from the visible page. */
export function BankActivitySuggestions({ fundId, ids, investors, staff, bulk = false, onDone }: { fundId: string; ids: string[]; investors: { id: string; name: string }[]; staff: boolean; bulk?: boolean; onDone?: () => void }) {
  const load = useServerFn(bankSuggestionsFn);
  const save = useServerFn(approveBankSuggestionsFn);
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["bank-suggestions", fundId, ids], queryFn: () => load({ data: { fundId, ids: ids.slice(0, 20) } }) });
  const [choices, setChoices] = useState<Record<string, Partial<Record<SuggestionField, string>>>>({});
  const [outcomes, setOutcomes] = useState<{ id: string; funding: string; note: string | null; saved: boolean }[] | null>(null);
  const mutation = useMutation({
    mutationFn: (approvals: SuggestionApproval[]) => save({ data: { fundId, approvals, bulk } }),
    onSuccess: (result) => {
      setOutcomes(result.outcomes); setChoices({});
      const saved = result.outcomes.filter((item) => item.saved).length;
      if (saved) toast.success(`Suggestions saved on ${saved} line${saved === 1 ? "" : "s"}.`);
      void invalidateFund(qc, fundId);
      void qc.invalidateQueries({ queryKey: ["fund-books", fundId] });
      void qc.invalidateQueries({ queryKey: ["bank-statement-detail", fundId] });
      void qc.invalidateQueries({ queryKey: ["bank-suggestions", fundId] });
      void qc.invalidateQueries({ queryKey: ["bank-completion-matches", fundId] });
      void qc.invalidateQueries({ predicate: (item) => ["investment-readiness", "onboarding-review", "onboarding-queue", "fund-investor", "fund-investor-records", "investor-record", "onboarding"].includes(String(item.queryKey[0])) });
    },
    onError: (error: Error) => { toast.error(error.message); void query.refetch(); setChoices({}); },
  });
  const reviews = (query.data ?? []) as BankSuggestionReview[];
  const selected = reviews.flatMap((review) => Object.keys(choices[review.row.id] ?? {}).length ? [{ id: review.row.id, fingerprint: review.fingerprint, values: choices[review.row.id]! }] : []);
  const choose = (id: string, field: SuggestionField, value: string | null) => setChoices((previous) => {
    const next = { ...previous[id] };
    if (value && field !== "category") { delete next.vendor; delete next.investor; delete next.asset; }
    if (value) next[field] = value; else delete next[field]; return { ...previous, [id]: next };
  });
  const label = (field: SuggestionField, value: string) => field === "investor" ? investors.find((item) => item.id === value)?.name ?? "Investor no longer in this list" : value;
  return <section aria-label="Matching suggestions" className="min-w-0 space-y-4 rounded-lg border border-primary/20 bg-primary/5 p-4">
    <div><h3 className="font-semibold text-primary">Review matching suggestions</h3><p className="mt-1 text-sm text-muted-foreground">Same description and money direction, from saved lines in this fund. Choose one related vendor, investor or asset, plus an optional category. Only unassigned lines receive assignment suggestions. Nothing changes until you approve.</p></div>
    {ids.length > 20 && <p className="text-sm">Reviewing the first 20 selected lines at a time.</p>}
    {query.isPending ? <p role="status">Looking for saved matches…</p> : query.isError ? <div><p role="alert">{query.error.message}</p><Button variant="outline" size="sm" onClick={() => void query.refetch()}>Try again</Button></div> : reviews.map((review) => {
      const suggestions = review.suggestions.filter((item) => !bulk || item.field === "vendor" || item.field === "category");
      return <article key={review.row.id} className="min-w-0 space-y-3 rounded-md border bg-background p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><p className="break-words text-sm font-medium">{rowDescription(review.row)}</p><p className="text-sm tabular-nums">{usd(Math.abs(Number(review.row.amount_cents)))}</p></div>
        <p className="text-xs text-muted-foreground">{fmtDate(review.row.posted_on)}</p>
        {!suggestions.length && <p className="text-sm text-muted-foreground">No eligible suggestions for blank fields.{bulk ? " Investor and asset matches are reviewed one line at a time." : ""}</p>}
        {suggestions.map((item) => {
          const selectedValue = choices[review.row.id]?.[item.field];
          const source = item.choices.find((choice) => choice.value === selectedValue) ?? (item.choices.length === 1 ? item.choices[0] : null);
          return <div key={item.field} className="space-y-2 border-t pt-3">
            {item.choices.length === 1 ? <label className="flex items-start gap-2 text-sm"><Checkbox aria-label={`Use suggested ${LABELS[item.field].toLowerCase()} for ${review.row.id}`} checked={Boolean(selectedValue)} disabled={mutation.isPending} onCheckedChange={(checked) => choose(review.row.id, item.field, checked === true ? item.choices[0]!.value : null)} /><span><span className="font-medium">{LABELS[item.field]}</span>: {label(item.field, item.choices[0]!.value)}</span></label> : <div className="space-y-1"><Label>{LABELS[item.field]}: conflicting saved matches</Label><SearchableSelect aria-label={`Suggested ${LABELS[item.field].toLowerCase()} for ${review.row.id}`} placeholder="Choose a match, or leave unchanged" options={[{ value: "__skip", label: "Leave unchanged" }, ...item.choices.map((choice) => ({ value: choice.value, label: label(item.field, choice.value), detail: `${choice.sources.length} saved source line${choice.sources.length === 1 ? "" : "s"}` }))]} value={selectedValue ?? ""} disabled={mutation.isPending} onValueChange={(value) => choose(review.row.id, item.field, value === "__skip" ? null : value)} /></div>}
            <div className="space-y-1 text-xs text-muted-foreground" aria-label={`${LABELS[item.field]} matching evidence`}>
              {(source ? [source] : item.choices).map((choice) => <p key={choice.value} className="break-words">{label(item.field, choice.value)}: {choice.sources.length} saved match{choice.sources.length === 1 ? "" : "es"}. {choice.sources.slice(0, 3).map((line) => `${fmtDate(line.date)} · ${usd(line.amountCents)} · ${line.description}`).join("; ")}</p>)}
            </div>
          </div>;
        })}
      </article>;
    })}
    {selected.some((item) => item.values.investor) && <p className="rounded-md border bg-background p-3 text-sm">{staff ? "Approving an investor match on an incoming wire counts it toward funding through the existing receipt checks. This cannot be undone here." : "Investor matches are labels only. Harmonious must confirm the deposit before it counts toward funding."}</p>}
    {outcomes && <div role="status" className="space-y-2 text-sm">{outcomes.map((item) => <p key={item.id}>{rowDescription(reviews.find((review) => review.row.id === item.id)?.row ?? { id: item.id, posted_on: "", amount_cents: 0, name: "Bank line" })}: {item.saved ? "Labels saved." : "Check this line."} {item.funding === "counted" || item.funding === "funded" ? "Wire counted toward funding." : item.funding === "already_counted" ? "Wire was already counted; no additional funding recorded." : "No new funding counted."} {item.note}</p>)}</div>}
    <div className="flex flex-wrap justify-end gap-2"><Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => { setChoices({}); setOutcomes(null); void query.refetch(); }}>Refresh suggestions</Button>{onDone && <Button size="sm" variant="outline" onClick={onDone}>Done</Button>}<Button size="sm" disabled={!selected.length || query.isFetching || mutation.isPending} onClick={() => mutation.mutate(selected)}>{mutation.isPending ? "Approving…" : bulk ? "Approve selected suggestions" : "Approve suggestions"}</Button></div>
  </section>;
}

/** Saved-line follow-up discovers beyond the visible page, but each match is approved separately. */
export function BankCompletionMatches({ fundId, sourceId, investors, canCount, onClose }: { fundId: string; sourceId: string; investors: { id: string; name: string }[]; canCount: boolean; onClose: () => void }) {
  const load = useServerFn(bankCompletionMatchesFn);
  const query = useQuery({ queryKey: ["bank-completion-matches", fundId, sourceId], queryFn: () => load({ data: { fundId, sourceId } }) });
  const [reviewing, setReviewing] = useState(false);
  const [index, setIndex] = useState(0);
  const ids = query.data?.ids ?? [];
  const target = ids[Math.min(index, Math.max(0, ids.length - 1))];
  return <section aria-label="Complete matching lines" className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-4">
    <h3 className="font-semibold">Complete matching lines</h3>
    <p className="text-sm text-muted-foreground">Your saved Related to choice can help complete other unassigned lines with the same description and money direction. Existing assignments stay unchanged. Review and approve each line.</p>
    {query.isPending ? <p role="status">Looking for unfinished matches…</p> : query.isError ? <><p role="alert">Could not load matching lines. Your saved assignment is unchanged.</p><Button variant="outline" onClick={() => void query.refetch()}>Try again</Button></> : <p role="status" className="text-sm">{query.data?.total ? `${query.data.total} unfinished matching line${query.data.total === 1 ? "" : "s"}.` : "No unfinished matching lines."}</p>}
    {(query.data?.total ?? 0) > 20 && <p className="text-xs text-muted-foreground">Reviewing the first 20 matches. More become available as these are completed.</p>}
    {target && !reviewing && <Button variant="outline" onClick={() => setReviewing(true)}>Review matching lines</Button>}
    {target && reviewing && <><BankActivitySuggestions key={target} fundId={fundId} ids={[target]} investors={investors} staff={canCount} /><div className="flex flex-wrap items-center gap-2"><Button variant="outline" disabled={index <= 0} onClick={() => setIndex(index - 1)}>Previous match</Button><p className="text-sm">{Math.min(index + 1, ids.length)} of {ids.length}</p><Button variant="outline" disabled={index >= ids.length - 1} onClick={() => setIndex(index + 1)}>Next match</Button></div></>}
    <Button variant="ghost" onClick={onClose}>Dismiss matching lines</Button>
  </section>;
}
