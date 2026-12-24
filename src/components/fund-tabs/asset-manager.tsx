import { invalidateFund } from "@/lib/fund-query-keys";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { decideAssetMarkFn, recordAssetMarkFn } from "@/lib/fund-books.functions";
import { assetConnectionsFn } from "@/lib/asset-intake.functions";
import { AssetIntake, type IntakePrefill } from "@/components/asset-intake";
import { ASSET_CLASS_LABELS, PORTFOLIO_ASSET_CLASSES, type PortfolioAssetClass } from "@/lib/valuation-model";
import { fundK1ReportsFn } from "@/lib/fund-k1-report.functions";
import type { ReactNode } from "react";
import { fmtDate, toCents, usd } from "./shared";

const METHODS = ["recent_financing", "transaction_price", "secondary_transaction", "market_comparable", "public_market", "cost", "appraisal", "manager_mark", "third_party", "other"] as const;
const nice = (s: string) => s.replace(/_/g, " ");
const today = () => new Date().toISOString().slice(0, 10);

/** One list of the fund's assets with their documents, bank lines and values, plus adding an asset from its agreement. Manager values wait for Harmonious approval; staff values apply at once. */
export function AssetManager({ fundId, assets, loading, headerAction }: { fundId: string; assets: any[]; loading?: boolean; headerAction?: ReactNode }) {
  const qc = useQueryClient();
  const who = useServerFn(fundK1ReportsFn);
  const sq = useQuery({ queryKey: ["fund-k1-reports", fundId], queryFn: () => who({ data: { fundId } }) });
  const staff = !!sq.data?.staff;
  const mark = useServerFn(recordAssetMarkFn);
  const decide = useServerFn(decideAssetMarkFn);
  const refresh = () => { void invalidateFund(qc, fundId); };
  const loadLinks = useServerFn(assetConnectionsFn);
  const links = useQuery({ queryKey: ["asset-connections", fundId], queryFn: () => loadLinks({ data: { fundId } }), retry: false });
  const [adding, setAdding] = useState(false);
  const [prefill, setPrefill] = useState<IntakePrefill | null>(null);
  const classGuess = (type: string): string => { const key = type.toLowerCase().replace(/[^a-z]+/g, "_"); return (PORTFOLIO_ASSET_CLASSES as readonly string[]).includes(key) ? key : ""; };
  const [mk, setMk] = useState<{ assetId: string; value: string; date: string; method: (typeof METHODS)[number]; note: string } | null>(null);
  const markM = useMutation({
    mutationFn: () => mark({ data: { fundId, assetId: mk!.assetId, valueCents: toCents(mk!.value) ?? 0, date: mk!.date, method: mk!.method, note: mk!.note || null } }),
    onSuccess: (r) => { toast.success(r.status === "effective" ? "Value recorded." : "Value sent to Harmonious for approval."); setMk(null); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const decM = useMutation({
    mutationFn: (a: { valuationId: string; approve: boolean }) => decide({ data: { fundId, valuationId: a.valuationId, approve: a.approve, note: a.approve ? null : "Returned for changes" } }),
    onSuccess: () => { toast.success("Saved"); refresh(); }, onError: (e: Error) => toast.error(e.message),
  });

  const waiting = links.data?.waiting ?? [];
  const showForm = adding || prefill != null;
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Assets</CardTitle>
            <CardDescription>Each investment with its agreement, bank lines and latest approved value. Values you enter show as "Manager mark" until Harmonious approves them.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">{headerAction}{!showForm && <Button onClick={() => setAdding(true)}>Add an asset</Button>}</div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {showForm && (
          <div className="rounded-md border bg-muted/30 p-4">
            <h3 className="mb-3 text-sm font-medium">Add an asset</h3>
            <AssetIntake key={prefill?.id ?? "new"} fundId={fundId} prefill={prefill} onDone={() => { setAdding(false); setPrefill(null); refresh(); }} />
          </div>
        )}

        {waiting.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Entered elsewhere, not yet in fund assets</h3>
            <div className="divide-y rounded-md border">
              {waiting.map((w) => (
                <div key={`${w.source}-${w.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <div className="min-w-0"><p className="font-medium">{w.assetName}</p><p className="text-xs text-muted-foreground">{w.source === "proposed" ? "From a Close Request" : "From fund Details"}{w.costCents != null ? ` · ${usd(w.costCents)}` : ""}{w.agreementName ? " · Purchase agreement attached" : ""}</p></div>
                  <Button size="sm" variant="outline" onClick={() => { setAdding(false); setPrefill({ source: w.source, id: w.id, agreementName: w.agreementName, values: { assetName: w.assetName, issuerName: w.issuerName, assetClass: classGuess(w.type), instrument: classGuess(w.type) ? "" : w.type, cost: w.costCents == null ? "" : String(w.costCents / 100), quantity: w.quantity == null ? "" : String(w.quantity), acquisitionDate: w.date ?? "" } }); }}>Add to fund assets</Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : assets.length === 0 ? (!showForm && <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No assets recorded yet. Choose Add an asset and drop in the agreement.</p>) : (
          <div className="divide-y rounded-md border">
            {assets.map((a) => { const link = links.data?.byAsset[a.id]; return (
              <div key={a.id} className="space-y-2 p-3 text-sm">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div className="min-w-0">
                    <p className="font-medium"><Link to="/manager/fund/$fundId/assets/$assetId" params={{ fundId, assetId: a.id }} className="underline-offset-4 hover:underline">{a.asset_name}</Link></p>
                    <p className="text-xs text-muted-foreground">{[a.issuer_name && a.issuer_name !== a.asset_name ? a.issuer_name : null, ASSET_CLASS_LABELS[a.asset_class as PortfolioAssetClass] ?? nice(String(a.asset_class ?? "")), a.instrument, a.acquisition_date ? `Purchased ${fmtDate(a.acquisition_date)}` : null, a.ownership_pct != null ? `${Number(a.ownership_pct)}% owned` : null].filter(Boolean).join(" · ")}</p>
                    <p className="mt-1">Cost {usd(Number(a.cost_basis_cents ?? 0))} · Latest value {a.latestValueCents == null ? "not set" : `${usd(Number(a.latestValueCents))} (${fmtDate(a.latestValueDate)})`}{a.status && a.status !== "active" ? ` · ${nice(String(a.status))}` : ""}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {link ? <Badge variant={link.hasAgreement ? "secondary" : "outline"}>{link.hasAgreement ? "Agreement on file" : "No agreement yet"}</Badge> : null}
                      {link && link.documents > 0 ? <Badge variant="outline">{link.documents} document{link.documents === 1 ? "" : "s"}</Badge> : null}
                      {link?.bank ? <Badge variant="outline">{link.bank.count ? `${usd(link.bank.paidCents)} paid from the bank · ${link.bank.count} line${link.bank.count === 1 ? "" : "s"}` : "No bank lines matched"}</Badge> : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => setMk({ assetId: a.id, value: "", date: today(), method: staff ? "third_party" : "manager_mark", note: "" })}>Record value</Button><Button size="sm" asChild><Link to="/manager/fund/$fundId/assets/$assetId" params={{ fundId, assetId: a.id }}>Open</Link></Button></div>
                </div>
                {a.pendingMark && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">Manager mark {usd(a.pendingMark.valueCents)} · {fmtDate(a.pendingMark.date)} · waiting for Harmonious</Badge>
                    {staff && <><Button size="sm" onClick={() => decM.mutate({ valuationId: a.pendingMark.id, approve: true })}>Approve</Button><Button size="sm" variant="outline" onClick={() => decM.mutate({ valuationId: a.pendingMark.id, approve: false })}>Return</Button></>}
                  </div>
                )}
                {mk?.assetId === a.id && (
                  <div className="grid gap-2 rounded-md bg-muted/40 p-3 sm:grid-cols-4">
                    <Input inputMode="decimal" placeholder="Value ($)" value={mk!.value} onChange={(e) => setMk({ ...mk!, value: e.target.value })} />
                    <Input type="date" value={mk!.date} onChange={(e) => setMk({ ...mk!, date: e.target.value })} />
                    <Select value={mk!.method} onValueChange={(v) => setMk({ ...mk!, method: v as any })}><SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m} className="capitalize">{nice(m)}</SelectItem>)}</SelectContent></Select>
                    <Input placeholder="Source / note" value={mk!.note} onChange={(e) => setMk({ ...mk!, note: e.target.value })} />
                    <div className="flex gap-2 sm:col-span-4"><Button size="sm" disabled={!mk!.value || markM.isPending} onClick={() => markM.mutate()}>Save value</Button><Button size="sm" variant="ghost" onClick={() => setMk(null)}>Cancel</Button></div>
                  </div>
                )}
              </div>
            ); })}
          </div>
        )}
        {!!links.data?.unconnectedBankLabels.length && (
          <p className="text-xs text-muted-foreground">Bank lines name {links.data.unconnectedBankLabels.length === 1 ? "an asset" : "assets"} not in this list: {links.data.unconnectedBankLabels.slice(0, 6).join(", ")}{links.data.unconnectedBankLabels.length > 6 ? " and more" : ""}. Add the asset here with the same name, or choose a listed asset on those lines in Bank activity.</p>
        )}
      </CardContent>
    </Card>
  );
}
