import { invalidateFund } from "@/lib/fund-query-keys";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fundRegulatoryFn } from "@/lib/fund-regulatory.functions";
import { usd, fmtDate } from "./shared";
import { AnnualFeesCard } from "./annual-fees-card";
import { FundFilingStatusCard } from "@/components/fund-filing-status";
import { StateFilingsCard } from "./state-filings-card";
import { BlueSkyFilingsCard } from "./blue-sky-filings-card";
import { SecComplianceCards } from "./sec-compliance-cards";
import officialFormD from "@/assets/official-form-d.pdf.asset.json";
import { Download } from "lucide-react";

const statusLabel = (s: string) => ({ prepared: "Prepared", filed: "Filed", not_required: "Not required", recorded: "Recorded" } as Record<string, string>)[s] ?? s;

export function RegulatoryTab({ fundId }: { fundId: string }) {
  const qc = useQueryClient();
  const load = useServerFn(fundRegulatoryFn);
  const q = useQuery({ queryKey: ["fund-regulatory", fundId], queryFn: () => load({ data: { fundId } }) });
  const today = new Date().toISOString().slice(0, 10);
  const refresh = () => { void invalidateFund(qc, fundId); };

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading...</p>;
  if (q.error) return <p className="text-sm text-destructive">{(q.error as Error).message}</p>;
  if (!q.data) return null;
  const { filings, fees, calendar, filingStatus, staff } = q.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="font-medium">Official Form D paperwork</p><p className="text-sm text-muted-foreground">Blank SEC form, instructions and continuation pages. Electronic submission remains separate.</p></div>
        <Button variant="outline" asChild><a href={officialFormD.url} target="_blank" rel="noreferrer"><Download className="mr-2 h-4 w-4" />Official Form D PDF</a></Button>
      </div>
      <SecComplianceCards fundId={fundId} />
      {filingStatus && (
        <Card>
          <CardHeader><CardTitle>Form D and Blue Sky status</CardTitle><CardDescription>Where this fund's filings stand. Harmonious files by hand on EDGAR and the state system; nothing is submitted or paid automatically.</CardDescription></CardHeader>
          <CardContent><FundFilingStatusCard fundId={fundId} overview={filingStatus} staff={staff} onChanged={() => { refresh(); void qc.invalidateQueries({ queryKey: ["ops-regulatory-tracker"] }); }} /></CardContent>
        </Card>
      )}
      <BlueSkyFilingsCard fundId={fundId} />
      <StateFilingsCard fundId={fundId} />
      <Card>
        <CardHeader><CardTitle>Regulatory calendar</CardTitle><CardDescription>Upcoming and past deadlines for this fund. Dates are estimates; Harmonious confirms each one.</CardDescription></CardHeader>
        <CardContent>
          {calendar.length === 0 ? <p className="text-sm text-muted-foreground">No deadlines yet. They appear after a close or when an annual fee is added.</p> : (
            <ul className="divide-y">
              {calendar.map((c, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <div><p className="font-medium">{c.title}</p><p className="text-xs text-muted-foreground">{c.detail}</p></div>
                  <div className="flex items-center gap-2">
                    <span>{fmtDate(c.date)}</span>
                    {c.done ? <Badge variant="secondary">Done</Badge> : c.date < today ? <Badge variant="destructive">Past due</Badge> : <Badge variant="outline">Upcoming</Badge>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Filing history</CardTitle><CardDescription>Every Form D and Blue Sky record for this fund. The $160 Form D fee is the Electronic Form D Filing fee.</CardDescription></CardHeader>
        <CardContent className="overflow-x-auto">
          {filings.length === 0 ? <p className="text-sm text-muted-foreground">No filings yet.</p> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">Filing</th><th>Where</th><th>Status</th><th>Investors</th><th>Amount sold</th><th>Fee</th><th>Filed on</th><th>Confirmation</th></tr></thead>
              <tbody className="divide-y">
                {filings.map((f: any) => (
                  <tr key={f.id}>
                    <td className="py-2 font-medium">{f.type}</td><td>{f.jurisdiction}</td>
                    <td><Badge variant={f.status === "filed" ? "secondary" : "outline"}>{statusLabel(f.status)}</Badge></td>
                    <td>{f.investors ?? "-"}</td><td>{f.amountCents != null ? usd(f.amountCents) : "-"}</td>
                    <td>{f.feeNeedsReview ? "Needs review" : f.feeCents != null ? usd(f.feeCents) : "-"}</td>
                    <td>{f.filedOn ? fmtDate(f.filedOn) : "-"}</td><td>{f.confirmation || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <AnnualFeesCard fundId={fundId} fees={fees} onChanged={refresh} />
    </div>
  );
}
