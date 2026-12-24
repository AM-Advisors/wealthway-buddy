import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/load-error";
import { InvestorFundAssetsView } from "@/components/investor-fund-assets";
import { fundSharingSettingsFn, saveFundSharingFn } from "@/lib/investor-fund-assets.functions";
import type { FundSharing, InvestorFundView } from "@/lib/investor-fund-assets";

const FIELDS = [{ key: "type", title: "Asset type" }, { key: "investment_date", title: "Fund investment date" }, { key: "value", title: "Fund asset value and mark history" }, { key: "allocated_value", title: "Investor’s recorded allocated value (Detail only)" }];
export function FundInvestorSharing({ fundId }: { fundId: string }) {
  const load = useServerFn(fundSharingSettingsFn);
  const q = useQuery({ queryKey: ["fund-investor-sharing", fundId], queryFn: () => load({ data: { fundId } }), retry: false });
  if (q.isPending) return <p role="status">Loading investor sharing…</p>;
  if (q.error) return <LoadError what="Investor sharing" error={q.error} onRetry={() => void q.refetch()} />;
  return <SharingEditor key={JSON.stringify(q.data.sharing)} fundId={fundId} view={q.data} canEdit={q.data.canEdit} />;
}
function SharingEditor({ fundId, view, canEdit }: { fundId: string; view: InvestorFundView; canEdit: boolean }) {
  const [sharing, setSharing] = useState<FundSharing>(view.sharing);
  const [preview, setPreview] = useState(false);
  const save = useServerFn(saveFundSharingFn);
  const qc = useQueryClient();
  const mutation = useMutation({ mutationFn: () => save({ data: { fundId, visibility: sharing.visibility, columns: sharing.columns, detailsVisible: sharing.detailsVisible } }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["fund-investor-sharing", fundId] }); await qc.invalidateQueries({ queryKey: ["investor-fund-assets"] }); toast.success("Investor sharing choices saved."); } });
  return <Card><CardHeader><CardTitle>Investor Assets and fund details</CardTitle><p className="text-sm text-muted-foreground">Choose what investors can see inside this fund. Private agreements, bank lines, evidence and other investors’ records are never included.</p></CardHeader><CardContent className="space-y-4">
    {!canEdit ? <p className="text-sm text-muted-foreground">View only. Authorized Harmonious staff can save sharing choices.</p> : null}
    <div><Label htmlFor="fund-asset-sharing">Asset sharing</Label><Select disabled={!canEdit || mutation.isPending} value={sharing.visibility} onValueChange={(visibility) => setSharing({ ...sharing, visibility: visibility as FundSharing["visibility"] })}><SelectTrigger id="fund-asset-sharing"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">None: keep holdings private</SelectItem><SelectItem value="summary">Summary: holdings and fund marks</SelectItem><SelectItem value="detail">Detail: also allow recorded investor allocations</SelectItem></SelectContent></Select></div>
    <p className="text-sm text-muted-foreground">Asset names are included when holdings are shared. Choose the additional fields:</p>
    <div className="space-y-3">{FIELDS.map((field) => <div key={field.key} className="flex items-start gap-3"><Checkbox id={`share-${field.key}`} checked={sharing.columns.includes(field.key)} disabled={!canEdit || mutation.isPending || sharing.visibility === "none" || (field.key === "allocated_value" && sharing.visibility !== "detail")} onCheckedChange={(checked) => setSharing({ ...sharing, columns: checked === true ? [...sharing.columns, field.key] : sharing.columns.filter((key) => key !== field.key) })} /><Label className="leading-5" htmlFor={`share-${field.key}`}>{field.title}</Label></div>)}</div>
    <div className="flex items-start gap-3 border-t pt-4"><Checkbox id="share-fund-details" checked={sharing.detailsVisible} disabled={!canEdit || mutation.isPending} onCheckedChange={(checked) => setSharing({ ...sharing, detailsVisible: checked === true })} /><Label className="leading-5" htmlFor="share-fund-details">Share investor-facing fund details</Label></div>
    <p className="text-sm text-muted-foreground">Only released marks are shown. An investor allocation stays unavailable unless an exact released asset allocation exists. Saving updates the live view, not earlier published reports.</p>
    {mutation.error ? <p role="alert" className="text-sm text-destructive">Sharing choices could not be saved. Please try again.</p> : null}
    <div className="flex flex-wrap gap-2">{canEdit ? <Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>{mutation.isPending ? "Saving…" : "Save sharing choices"}</Button> : null}<Button variant="outline" onClick={() => setPreview(!preview)}>{preview ? "Close investor preview" : "Preview saved investor view"}</Button>{canEdit ? <Button variant="ghost" onClick={() => setSharing(view.sharing)} disabled={mutation.isPending}>Discard unsaved choices</Button> : null}</div>
    {preview ? <section aria-label="Saved investor preview" className="space-y-4 rounded-lg border p-4"><h3 className="text-base font-semibold">Saved investor view</h3><p className="text-sm text-muted-foreground">First page of holdings under the saved sharing choices. No investor identity is selected, so individual allocations are unavailable in this preview.</p><InvestorFundAssetsView view={view} /><InvestorFundAssetsView view={view} section="fundDetails" /></section> : null}
  </CardContent></Card>;
}
