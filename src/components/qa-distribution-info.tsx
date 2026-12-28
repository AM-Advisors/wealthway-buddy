import { useState } from "react";
import { QaDistributionElection } from "@/components/qa-distribution-election";
import { useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { DistributionInfoRequests } from "@/components/distribution-info-requests";
import { InformationNeeded } from "@/components/investor-distributions";
import { InvestorInfoConfirmations } from "@/components/investor-info-confirmations";
import { MyInformationConfirmation } from "@/components/my-information-confirmation";
import { QA_DISTRIBUTION_BATCH, qaApproveDistribution, qaCompleteInvestor, type QaDistributionInfo } from "@/lib/qa-sandbox/distribution-info-fixture";

/** Fictional walkthrough: approve, see who was emailed and what was asked, then the investor's checklist. */
export function QaDistributionInfoCheck({ state }: { state: QaDistributionInfo }) {
  const queryClient = useQueryClient();
  const [, redraw] = useState(0);
  const refresh = () => { redraw((n) => n + 1); void queryClient.invalidateQueries(); };
  return (
    <section aria-label="Fictional distribution information requests" className="space-y-4">
      <QaDistributionElection />
      <p className="text-sm text-muted-foreground">
        An invented distribution to five invented investors. Approving sends fictional emails only; nothing leaves the sandbox and nothing is paid.
      </p>
      <InvestorInfoConfirmations fundId={QA_DISTRIBUTION_BATCH} onChanged={refresh} />
      {state.confirmationEmails.length ? (
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">Fictional confirmation emails sent</p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {state.confirmationEmails.map((e, i) => <li key={i}>{e.to}: preparing for an upcoming distribution, please confirm{e.items.length ? `, plus ${e.items.join("; ")}` : ""}</li>)}
          </ul>
          <p className="text-sm font-medium">What John Smith sees on his Payouts page</p>
          <MyInformationConfirmation />
        </div>
      ) : null}
      <Button disabled={state.managerApproved} onClick={() => { qaApproveDistribution(state); refresh(); }}>
        {state.managerApproved ? "Approved" : "Approve this distribution"}
      </Button>
      <DistributionInfoRequests batchId={QA_DISTRIBUTION_BATCH} />
      {state.emails.length ? (
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">Fictional emails sent</p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {state.emails.map((e, i) => <li key={i}>{e.to}: upcoming distribution, payment pending, plus {e.items.join("; ")}</li>)}
          </ul>
        </div>
      ) : null}
      {state.managerApproved ? (
        <div className="space-y-3">
          <p className="text-sm font-medium">What John Smith sees on his Payouts page</p>
          <InformationNeeded busy={false} onConfirm={() => undefined} />
          <Button variant="outline" onClick={() => { qaCompleteInvestor(state, state.rows[0]!.lineId); refresh(); }}>
            Fictional: John Smith completed everything
          </Button>
        </div>
      ) : null}
    </section>
  );
}
