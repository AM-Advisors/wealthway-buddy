import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fundBlueSkySummaryFn } from "@/lib/fund-regulatory.functions";
import { usd, fmtDate } from "./shared";

const STATUS = { filed: "Filed", needed: "Still needed", not_needed: "Not needed" } as const;

export function BlueSkyFilingsCard({ fundId }: { fundId: string }) {
  const load = useServerFn(fundBlueSkySummaryFn);
  const q = useQuery({ queryKey: ["fund-regulatory", fundId, "blue-sky"], queryFn: () => load({ data: { fundId } }) });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const d = q.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Blue Sky Filings</CardTitle>
        <CardDescription>Investors by state, from their saved addresses. Only investors who have sent money or closed are counted. Nothing is filed or paid automatically.</CardDescription>
      </CardHeader>
      <CardContent>
        {q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : q.isError ? <p className="text-sm text-destructive">Couldn't load Blue Sky details. Refresh to try again.</p>
          : !d?.states.length ? <p className="text-sm text-muted-foreground">No investors have sent money or closed yet.</p>
          : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr><th className="py-2 pr-3">State</th><th className="pr-3">Investors</th><th className="pr-3">Amount sold</th><th className="pr-3">First investor in</th><th className="pr-3">Close date</th><th>Filing</th></tr>
              </thead>
              <tbody>
                {d.states.map((s) => (
                  <Fragment key={s.state}>
                    <tr className="border-t">
                      <td className="py-2 pr-3 font-medium">
                        <button type="button" className="inline-flex items-center gap-1" onClick={() => setOpen((o) => ({ ...o, [s.state]: !o[s.state] }))} aria-expanded={!!open[s.state]}>
                          {open[s.state] ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}{s.state}
                        </button>
                      </td>
                      <td className="pr-3">{s.investors}</td>
                      <td className="pr-3">{usd(s.amountCents)}</td>
                      <td className="pr-3">{fmtDate(s.firstJoinedOn)}</td>
                      <td className="pr-3">{s.closeDates.length ? s.closeDates.map((c) => fmtDate(c)).join(", ") : "Not closed yet"}</td>
                      <td>
                        <Badge variant={s.filing === "needed" ? "destructive" : "secondary"}>{STATUS[s.filing]}</Badge>
                        {s.filedOn && <span className="ml-2 text-xs text-muted-foreground">{fmtDate(s.filedOn)}</span>}
                        {s.rows.some((r) => r.joinedAfterFiling) && <Badge variant="outline" className="ml-2">Joined after filing</Badge>}
                      </td>
                    </tr>
                    {open[s.state] && s.rows.map((r) => (
                      <tr key={r.id} className="bg-muted/40 text-xs">
                        <td className="py-1.5 pl-6 pr-3">{r.name}</td><td />
                        <td className="pr-3">{usd(r.amountCents)}</td>
                        <td className="pr-3">{fmtDate(r.joinedOn)}</td>
                        <td className="pr-3">{r.closedOn ? fmtDate(r.closedOn) : "Not closed yet"}</td>
                        <td>{r.joinedAfterFiling ? "Joined after filing" : ""}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
                <tr className="border-t font-medium"><td className="py-2 pr-3">Total</td><td className="pr-3">{d.totalInvestors}</td><td className="pr-3">{usd(d.totalCents)}</td><td colSpan={3} /></tr>
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
