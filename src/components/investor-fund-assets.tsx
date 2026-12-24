import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { LoadError } from "@/components/load-error";
import { investorFundAssetsFn } from "@/lib/investor-fund-assets.functions";
import type { InvestorFundView, SharedMark } from "@/lib/investor-fund-assets";
export type AssetSearch = { q: string; sort: "name" | "type" | "date"; page: number };
const nice = (v: string) => v.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const date = (v: string | null | undefined) => v ? new Date(`${v.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "Not available";
function Value({ value }: { value: SharedMark | null | undefined }) {
  if (!value) return <p className="text-base text-muted-foreground">Not available</p>;
  const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: value.currency }).format(value.valueCents / 100);
  return <div><p className="text-xl font-semibold tabular-nums">{amount} <span className="text-xs font-normal text-muted-foreground">{value.currency}</span></p><p className="mt-1 text-sm text-muted-foreground">As of {date(value.date)}</p>{value.stale ? <Badge variant="outline" className="mt-2">Older than 120 days</Badge> : null}</div>;
}
export function InvestorFundAssets({ onboardingId, section, search, onSearch }: { onboardingId: string; section: "assets" | "fundDetails"; search: AssetSearch; onSearch: (next: AssetSearch) => void }) {
  const load = useServerFn(investorFundAssetsFn);
  const query = useQuery({ queryKey: ["investor-fund-assets", onboardingId, search], queryFn: () => load({ data: { onboardingId, ...search } }), staleTime: 0, retry: false });
  if (query.isPending) return <p role="status">Loading fund information…</p>;
  if (query.error) return <LoadError audience="account" what="Fund information" error={query.error} onRetry={() => void query.refetch()} />;
  return <InvestorFundAssetsView view={query.data} section={section} search={search} onSearch={onSearch} />;
}
export function InvestorFundAssetsView({ view, section = "assets", search = { q: "", sort: "name", page: 1 }, onSearch }: { view: InvestorFundView; section?: "assets" | "fundDetails"; search?: AssetSearch; onSearch?: (next: AssetSearch) => void }) {
  if (section === "fundDetails") return <Card><CardHeader><CardTitle>Fund details</CardTitle></CardHeader><CardContent>{view.details === null ? <p className="text-base text-muted-foreground">The fund has not shared its details here yet.</p> : !Object.keys(view.details).length ? <p>No fund details have been recorded for sharing yet.</p> : <dl className="divide-y">{Object.entries(view.details).map(([label, value]) => <div key={label} className="grid gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)]"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="whitespace-pre-wrap break-words text-base">{["Structure"].includes(label) ? nice(value) : label.includes("date") ? date(value) : value}</dd></div>)}</dl>}</CardContent></Card>;
  if (view.sharing.visibility === "none") return <Card><CardHeader><CardTitle>What the fund owns</CardTitle></CardHeader><CardContent><p className="text-base text-muted-foreground">The fund has not shared its assets here yet.</p></CardContent></Card>;
  return <section aria-label="Fund assets" className="space-y-4">
    <div><h2 className="text-xl font-semibold">What the fund owns</h2><p className="mt-2 text-base text-muted-foreground">These are investments owned by the fund. Your interest is in the fund, not necessarily direct ownership of each asset.</p><p className="mt-2 text-sm text-muted-foreground">Fund asset marks are not the fund’s total NAV or your capital-account balance. Only released values are shown; different dates are kept separate.</p></div>
    {onSearch ? <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem]"><div><Label htmlFor="investor-asset-search">Search assets</Label><Input id="investor-asset-search" value={search.q} onChange={(e) => onSearch({ ...search, q: e.target.value, page: 1 })} placeholder="Asset name" /></div><div><Label htmlFor="investor-asset-sort">Sort assets</Label><Select value={search.sort} onValueChange={(sort) => onSearch({ ...search, sort: sort as AssetSearch["sort"], page: 1 })}><SelectTrigger id="investor-asset-sort"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="name">Asset name</SelectItem>{view.sharing.columns.includes("type") ? <SelectItem value="type">Asset type</SelectItem> : null}{view.sharing.columns.includes("investment_date") ? <SelectItem value="date">Investment date, newest first</SelectItem> : null}</SelectContent></Select></div></div> : null}
    {!view.assets.length ? <Card><CardContent className="p-6 text-base text-muted-foreground">{search.q ? "No assets match your search." : "No assets have been recorded for this fund yet."}</CardContent></Card> : view.assets.map((asset) => <Card key={asset.key}><CardHeader className="pb-3"><CardTitle className="break-words text-lg"><h3>{asset.name}</h3></CardTitle>{"type" in asset ? <p className="text-sm text-muted-foreground">{asset.type ? nice(asset.type) : "Type not available"}</p> : null}{"investmentDate" in asset ? <p className="text-sm text-muted-foreground">Fund investment date: {date(asset.investmentDate)}</p> : null}</CardHeader><CardContent>
      <div className="grid gap-4 sm:grid-cols-2">{"fundValue" in asset ? <div className="rounded-lg bg-muted/50 p-4"><h3 className="mb-2 text-sm font-medium">Fund asset value</h3><Value value={asset.fundValue} /></div> : null}{"allocatedValue" in asset ? <div className="rounded-lg border p-4"><h3 className="mb-2 text-sm font-medium">Your allocated value</h3><Value value={asset.allocatedValue} />{!asset.allocatedValue ? <p className="mt-2 text-sm text-muted-foreground">No released asset-specific allocation is on file. We do not estimate this from your fund ownership percentage.</p> : null}</div> : null}</div>
      {asset.history?.length ? <details className="mt-4"><summary className="cursor-pointer text-sm font-medium text-primary">Approved mark history</summary><ul className="mt-3 space-y-3">{asset.history.map((mark) => <li key={`${mark.date}:${mark.currency}`} className="rounded-lg border p-3"><Value value={mark} /></li>)}</ul><p className="mt-2 text-xs text-muted-foreground">Recent released marks. Original evidence stays with the fund team.</p></details> : "fundValue" in asset ? <p className="mt-3 text-sm text-muted-foreground">No released asset mark is on file yet.</p> : null}
    </CardContent></Card>)}
    {onSearch ? <div className="flex items-center justify-between gap-2"><Button variant="outline" disabled={search.page <= 1} onClick={() => onSearch({ ...search, page: search.page - 1 })}>Previous assets</Button><p className="text-sm text-muted-foreground">Page {search.page}</p><Button variant="outline" disabled={!view.hasMore} onClick={() => onSearch({ ...search, page: search.page + 1 })}>Next assets</Button></div> : null}
  </section>;
}
