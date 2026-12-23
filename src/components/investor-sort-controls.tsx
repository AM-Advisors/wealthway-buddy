import { useRouter, useRouterState } from "@tanstack/react-router";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { INVESTOR_SORTS, investorSortDirection, investorSortValue } from "@/lib/investor-list-sort";

/** Shared list controls; changing order never changes the records or current filters. */
export function useInvestorSort() {
  const router = useRouter();
  const location = useRouterState({ select: (state) => state.location });
  const search = location.search as Record<string, unknown>;
  const sort = investorSortValue(search["investorSort"]);
  const direction = investorSortDirection(search["investorDirection"]);
  const change = (key: "investorSort" | "investorDirection", value: string) => {
    void router.navigate({ to: location.pathname as never, search: { ...search, [key]: value } as never });
  };
  return { sort, direction, change };
}
export function InvestorSortControls() {
  const { sort, direction, change } = useInvestorSort();
  const option = INVESTOR_SORTS.find((item) => item.value === sort)!;
  return <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
    <span className="text-sm text-muted-foreground">Sort by</span>
    <Select value={sort} onValueChange={(value) => change("investorSort", value)}>
      <SelectTrigger aria-label="Sort investors by" className="w-44"><SelectValue /></SelectTrigger>
      <SelectContent>{INVESTOR_SORTS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
    </Select>
    <Select value={direction} onValueChange={(value) => change("investorDirection", value)}>
      <SelectTrigger aria-label="Investor sort direction" className="w-48"><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="asc">{option.ascending}</SelectItem><SelectItem value="desc">{option.descending}</SelectItem></SelectContent>
    </Select>
  </div>;
}