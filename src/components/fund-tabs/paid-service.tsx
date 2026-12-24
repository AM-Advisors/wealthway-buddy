import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { fundServiceAccessFn, setFundServiceAccessFn } from "@/lib/fund-paid-services.functions";
import { PAID_AREAS, PAID_AREA_LABEL, PAID_SOURCE_LABEL, lockedMessage, overrideReasonProblem, type PaidArea } from "@/lib/fund-paid-services";
import { RequestHarmoniousButton } from "./request-harmonious";
import { fmtDate } from "./shared";

/** Whether Taxes and Financial statements are open for this fund. The server decides; this only shows it. */
export function usePaidAccess(fundId: string) {
  const load = useServerFn(fundServiceAccessFn);
  return useQuery({ queryKey: ["fund-service-access", fundId], queryFn: () => load({ data: { fundId } }) });
}

const REQUEST_KEYS: Record<PaidArea, string[]> = { taxes: ["tax_1065", "tax_k1", "tax_state"], financial_statements: ["financial_statements"] };

/** Shown to a fund without the service: no documents, counts or figures, and one clear next step. */
export function LockedService({ fundId, fundName, area }: { fundId: string; fundName: string; area: PaidArea }) {
  return (
    <Card data-testid={`locked-${area}`}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><Lock className="h-5 w-5 shrink-0" aria-hidden="true" />{PAID_AREA_LABEL[area]} is not included yet</CardTitle>
        <CardDescription className="text-base">{lockedMessage(area)} Your bank activity, statements, accounts and general ledger stay open.</CardDescription>
      </CardHeader>
      <CardContent>
        <RequestHarmoniousButton fundId={fundId} fundName={fundName} item={PAID_AREA_LABEL[area]} serviceKeys={REQUEST_KEYS[area]} size="default" variant="default" label="Request this service" />
      </CardContent>
    </Card>
  );
}

/** Harmonious only: how the area is open for this fund, so staff can keep preparing work on a locked fund. */
export function PaidStatusNote({ fundId, area }: { fundId: string; area: PaidArea }) {
  const q = usePaidAccess(fundId);
  const a = q.data?.areas[area];
  if (!q.data?.staff || !a) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" data-staff-only>
      <Badge variant={a.open ? "secondary" : "outline"}>{a.open ? (a.source ? PAID_SOURCE_LABEL[a.source] : "Open") : "Locked for the fund's managers"}</Badge>
      {a.open ? `The fund's managers can see ${PAID_AREA_LABEL[area]}.` : `Managers see a locked message until the service is recorded or you open it under Harmonious fees.`}
    </p>
  );
}

/** Harmonious only: open or close Taxes and Financial statements for a fund, with a reason. History is kept. */
export function FundServiceAccessCard({ fundId }: { fundId: string }) {
  const qc = useQueryClient();
  const q = usePaidAccess(fundId);
  const save = useServerFn(setFundServiceAccessFn);
  const [editing, setEditing] = useState<PaidArea | null>(null);
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: (v: { area: PaidArea; open: boolean }) => save({ data: { fundId, area: v.area, open: v.open, reason } }),
    onSuccess: (_r, v) => { toast.success(`${PAID_AREA_LABEL[v.area]} ${v.open ? "opened" : "closed"} for this fund.`); setEditing(null); setReason(""); void qc.invalidateQueries({ queryKey: ["fund-service-access", fundId] }); void qc.invalidateQueries({ queryKey: ["fund-account", fundId] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading service access…</p>;
  if (q.error || !q.data) return <p className="text-sm text-destructive">{(q.error as Error)?.message ?? "Couldn't load service access."}</p>;
  if (!q.data.staff) return null;
  const problem = overrideReasonProblem(reason);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Taxes and Financial statements access</CardTitle>
        <CardDescription>These open for the fund's managers when the service is on the fund's agreement or its invoice is paid. You can also open one for this fund with a reason. Every change is kept.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {PAID_AREAS.map((area) => {
          const a = q.data.areas[area];
          const byHarmonious = a.source === "harmonious";
          const next = !a.open;
          return (
            <div key={area} className="space-y-3 rounded-md border p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{PAID_AREA_LABEL[area]}</p>
                  <p className="text-sm text-muted-foreground">{a.open ? (a.source ? PAID_SOURCE_LABEL[a.source] : "Open") : "Locked for the fund's managers"}</p>
                </div>
                {(!a.open || byHarmonious) && editing !== area && <Button size="sm" variant="outline" onClick={() => { setEditing(area); setReason(""); }}>{next ? "Open for this fund" : "Close again"}</Button>}
              </div>
              {editing === area && (
                <div className="space-y-2">
                  <Label htmlFor={`reason-${area}`}>Reason</Label>
                  <Textarea id={`reason-${area}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Why this is being changed" />
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={m.isPending || !!problem} onClick={() => m.mutate({ area, open: next })}>{next ? `Open ${PAID_AREA_LABEL[area]}` : `Close ${PAID_AREA_LABEL[area]}`}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {q.data.history.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm font-medium">History</p>
            <ul className="divide-y rounded-md border text-sm">
              {q.data.history.map((h, i) => <li key={`${h.at}-${i}`} className="p-2"><span className="font-medium">{PAID_AREA_LABEL[h.area]} {h.open ? "opened" : "closed"}</span> · {fmtDate(h.at)} · {h.by}<span className="block text-muted-foreground">{h.reason}</span></li>)}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
