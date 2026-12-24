import { useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { assetDocumentCountsFn } from "@/lib/asset-documents.functions";
import { getPortfolioAsOf, getPortfolioAssets } from "@/lib/valuation.functions";
import { ASSET_CLASS_LABELS, type PortfolioAssetClass } from "@/lib/valuation-model";
import { money, prettyStatus } from "@/lib/status";
import { AssetIntake } from "@/components/asset-intake";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const today = () => new Date().toISOString().slice(0, 10);

/** Fund-scoped asset register on the existing portfolio asset layer. Server scopes every read and write to this fund. */
export function FundAssets({ fundId }: { fundId: string }) {
  const list = useServerFn(getPortfolioAssets);
  const asOf = useServerFn(getPortfolioAsOf);
  const loadCounts = useServerFn(assetDocumentCountsFn);
  const qc = useQueryClient();
  const wantsAdd = useRouterState({ select: (s) => (s.location.search as any)?.add === "asset" });
  const [open, setOpen] = useState(wantsAdd);
  const assets = useQuery({ queryKey: ["fund-assets", fundId], queryFn: () => list({ data: { fundId } }) });
  const values = useQuery({ queryKey: ["fund-assets-asof", fundId], queryFn: () => asOf({ data: { fundId, date: today() } }) });
  const counts = useQuery({ queryKey: ["fund-asset-document-counts", fundId], queryFn: () => loadCounts({ data: { fundId } }), retry: false });
  const byId = new Map((values.data?.lines ?? []).map((l: any) => [l.assetId, l]));

  if (assets.isError) return <p className="text-sm text-muted-foreground">You don't have access to this fund's investments.</p>;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-xl">Investments</h2><p className="mt-1 text-sm text-muted-foreground">Assets this fund holds. Values show only approved, effective valuations.</p></div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setOpen(true)}>+ Add Asset</Button>
          <Button size="sm" variant="outline" asChild><Link to="/manager/valuations">Valuations</Link></Button>
        </div>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Asset register</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-y bg-muted/50 text-xs text-muted-foreground"><tr>{["Asset", "Issuer", "Type", "Instrument", "Acquired", "Quantity", "Ownership", "Cost Basis", "Latest Value", "Valuation Date", "Documents", "Status", ""].map((h) => <th key={h} className="px-2 py-2.5 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y">
              {(assets.data ?? []).map((a: any) => { const v: any = byId.get(a.id); return (
                <tr key={a.id}>
                  <td className="px-2 py-3 font-medium"><Link to="/manager/fund/$fundId/assets/$assetId" params={{ fundId, assetId: a.id }} className="text-primary underline-offset-4 hover:underline">{a.asset_name}</Link></td><td className="px-2 py-3">{a.issuer_name}</td>
                  <td className="px-2 py-3">{ASSET_CLASS_LABELS[a.asset_class as PortfolioAssetClass] ?? a.asset_class}</td>
                  <td className="px-2 py-3">{a.instrument ?? "-"}</td><td className="px-2 py-3">{a.acquisition_date ?? "-"}</td>
                  <td className="px-2 py-3">{a.quantity ?? "-"}</td><td className="px-2 py-3">{a.ownership_pct == null ? "-" : `${a.ownership_pct}%`}</td>
                  <td className="px-2 py-3">{a.cost_basis_cents == null ? "-" : money(a.cost_basis_cents)}</td>
                  <td className="px-2 py-3">{v?.valuationId ? money(v.valueCents) : "Not valued"}</td><td className="px-2 py-3">{v?.effectiveDate ?? "-"}</td>
                  <td className="px-2 py-3">{counts.data ? (counts.data[a.id] ?? 0) : "-"}</td>
                  <td className="px-2 py-3"><Badge variant="secondary">{prettyStatus(a.status)}</Badge></td>
                  <td className="px-2 py-3"><Button size="sm" variant="outline" asChild><Link to="/manager/fund/$fundId/assets/$assetId" params={{ fundId, assetId: a.id }}>Open</Link></Button></td>
                </tr>); })}
              {assets.data && assets.data.length === 0 ? <tr><td colSpan={13} className="px-3 py-10 text-center text-muted-foreground">No assets yet. Use + Add Asset.</td></tr> : null}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader><DialogTitle>Add asset to this fund</DialogTitle></DialogHeader>
          <AssetIntake fundId={fundId} onDone={() => { setOpen(false); qc.invalidateQueries({ queryKey: ["fund-assets", fundId] }); qc.invalidateQueries({ queryKey: ["fund-assets-asof", fundId] }); qc.invalidateQueries({ queryKey: ["fund-asset-document-counts", fundId] }); }} />
        </DialogContent>
      </Dialog>
    </section>
  );
}
