import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AccountTab } from "@/components/fund-tabs/account-tab";
import { FundServiceAccessCard, LockedService, usePaidAccess } from "@/components/fund-tabs/paid-service";
import { PAID_AREAS, PAID_AREA_LABEL } from "@/lib/fund-paid-services";
import { QA_FUND_ID } from "@/lib/qa-sandbox/fictional-data";
import type { QaPaidServices } from "@/lib/qa-sandbox/paid-services-fixture";

/** Fictional check: a manager sees Taxes and Financial statements locked until Harmonious opens them with a reason. */
export function QaPaidServices({ state }: { state: QaPaidServices }) {
  const qc = useQueryClient();
  const [viewer, setViewer] = useState(state.viewer);
  const pick = (next: QaPaidServices["viewer"]) => { state.viewer = next; setViewer(next); void qc.invalidateQueries({ queryKey: ["fund-service-access", QA_FUND_ID] }); void qc.invalidateQueries({ queryKey: ["fund-account", QA_FUND_ID] }); };
  const access = usePaidAccess(QA_FUND_ID);
  return (
    <section aria-label="Fictional paid services" className="space-y-5">
      <p className="text-sm text-muted-foreground">Fictional fund only. No real fund, service or invoice is read or changed.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={viewer === "manager" ? "default" : "outline"} onClick={() => pick("manager")}>View as fund manager</Button>
        <Button size="sm" variant={viewer === "staff" ? "default" : "outline"} onClick={() => pick("staff")}>View as Harmonious</Button>
      </div>
      <ul className="text-sm" aria-label="Access status">
        {PAID_AREAS.map((a) => <li key={a} data-testid={`status-${a}`}>{PAID_AREA_LABEL[a]}: {access.data?.areas[a].open ? "Open" : "Locked"}</li>)}
      </ul>
      {viewer === "staff" && <FundServiceAccessCard fundId={QA_FUND_ID} />}
      <div aria-label="Summary figures"><AccountTab fundId={QA_FUND_ID} fundName="Fictional Fund" taxDocs={[]} view="summary" onOpenLedger={() => undefined} /></div>
      {viewer === "manager" && PAID_AREAS.filter((a) => access.data && !access.data.areas[a].open).map((a) => <LockedService key={a} fundId={QA_FUND_ID} fundName="Fictional Fund" area={a} />)}
    </section>
  );
}
