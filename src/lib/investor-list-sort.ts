export const INVESTOR_SORTS = [
  { value: "name", label: "Name", ascending: "A to Z", descending: "Z to A" },
  { value: "date", label: "Investment date", ascending: "Oldest first", descending: "Newest first" },
  { value: "amount", label: "Investment amount", ascending: "Lowest first", descending: "Highest first" },
  { value: "signed", label: "Signed for", ascending: "Lowest first", descending: "Highest first" },
  { value: "received", label: "Received", ascending: "Lowest first", descending: "Highest first" },
  { value: "remaining", label: "Still to receive", ascending: "Lowest first", descending: "Highest first" },
  { value: "progress", label: "Progress", ascending: "Least complete first", descending: "Most complete first" },
] as const;
export type InvestorSort = (typeof INVESTOR_SORTS)[number]["value"];
export type InvestorSortDirection = "asc" | "desc";
export type InvestorSortFacts = { id: string; name: string; date?: string | null; amount?: number | null; signed?: number | null; received?: number | null; remaining?: number | null; progress?: { done: number; total: number } | null };
export function investorSortValue(value: unknown): InvestorSort {
  return INVESTOR_SORTS.find((sort) => sort.value === value)?.value ?? "name";
}
export function investorSortDirection(value: unknown): InvestorSortDirection { return value === "desc" ? "desc" : "asc"; }
function numericValue(facts: InvestorSortFacts, sort: InvestorSort): number | null {
  if (sort === "date") { const value = facts.date ? Date.parse(facts.date) : NaN; return Number.isFinite(value) ? value : null; }
  if (sort === "amount") return facts.amount != null && Number.isFinite(facts.amount) ? facts.amount : null;
  if (sort === "signed" || sort === "received" || sort === "remaining") { const value = facts[sort]; return value != null && Number.isFinite(value) ? value : null; }
  if (sort === "progress") return facts.progress && facts.progress.total > 0 ? facts.progress.done / facts.progress.total : null;
  return null;
}
export function sortInvestorRows<T>(rows: readonly T[], sort: InvestorSort, direction: InvestorSortDirection, factsFor: (row: T) => InvestorSortFacts): T[] {
  return [...rows].sort((left, right) => {
    const a = factsFor(left), b = factsFor(right);
    const nameTie = a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }) || a.id.localeCompare(b.id);
    const av = sort === "name" ? a.name.trim() || null : numericValue(a, sort);
    const bv = sort === "name" ? b.name.trim() || null : numericValue(b, sort);
    if (av == null || bv == null) return av == null && bv == null ? nameTie : av == null ? 1 : -1;
    const compare = typeof av === "string" && typeof bv === "string" ? av.localeCompare(bv, "en", { sensitivity: "base", numeric: true }) : Number(av) - Number(bv);
    return compare ? compare * (direction === "desc" ? -1 : 1) : nameTie;
  });
}