import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InvestingPartyCard } from "@/components/investing-party-card";
import { typeReviewListFn } from "@/lib/investing-party.functions";

/** Investors in this fund whose type a person should confirm, one at a time. Nothing is changed automatically. */
export function TypeReviewList({ fundId }: { fundId: string }) {
  const load = useServerFn(typeReviewListFn);
  const q = useQuery({ queryKey: ["type-review", fundId], queryFn: () => load({ data: { fundId } }), retry: false });
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  if (q.isLoading || q.isError || !q.data || !q.data.items.length) return null;
  const items = showAll ? q.data.items : q.data.items.slice(0, 8);
  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-lg">Investors whose type needs confirming ({q.data.items.length})</CardTitle>
        <p className="text-sm text-muted-foreground">These were recorded without a clear type, or have a question still open. Confirm each one yourself. Nothing here is changed automatically, and signed papers stay as they are.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="divide-y rounded-md border">{items.map((i) => (
          <li key={i.onboardingId} className="space-y-3 p-3">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-base font-medium break-words">{i.name}</p>
                <ul className="space-y-1 text-sm text-muted-foreground">{i.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                <Badge variant="outline">Looks like: {i.suggestedLabel.toLowerCase()}</Badge>
              </div>
              {i.own ? <span className="text-sm text-muted-foreground">Your own investment</span> : <Button size="sm" variant={openId === i.onboardingId ? "ghost" : "default"} onClick={() => setOpenId(openId === i.onboardingId ? null : i.onboardingId)}>{openId === i.onboardingId ? "Close" : "Review"}</Button>}
            </div>
            {openId === i.onboardingId ? <InvestingPartyCard onboardingId={i.onboardingId} /> : null}
          </li>))}</ul>
        {q.data.items.length > 8 ? <Button variant="link" className="h-auto p-0" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${q.data.items.length}`}</Button> : null}
      </CardContent>
    </Card>
  );
}
