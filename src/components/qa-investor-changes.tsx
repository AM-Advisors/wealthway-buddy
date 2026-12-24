import { PartyAmendmentPanel } from "@/components/subscription-party-amendment";
import { useServerFn } from "@tanstack/react-start";
import { partyAmendmentsFn } from "@/lib/subscription-party-amendment.functions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { QaState } from "@/lib/qa-sandbox/mock-server";
import { createQaPartyState } from "@/lib/qa-sandbox/party-amendment-fixture";
import { createQaInvestorChanges } from "@/lib/qa-sandbox/investor-changes-fixture";
import { useState } from "react";
import { FundInvestorChanges, MembershipTransferDialog, SignatureUpdateDialog } from "@/components/investor-changes";
import { DateAmendmentPanel } from "./subscription-date-amendment";
import { AmountAmendmentPanel, InvestorAmountsCard } from "./subscription-amount-amendment";
import { UpdatedSignatureCard } from "@/components/updated-signature-card";
import { Button } from "@/components/ui/button";
import { QA_CHANGE_FUND_ID, QA_CHANGE_INVESTOR_ID } from "@/lib/qa-sandbox/investor-changes-fixture";

/** Fictional check: the real transfer and updated-signature screens, with every server call held inside the QA sandbox. */
export function QaInvestorChangesCheck({ state }: { state: QaState }) {
  const qc = useQueryClient();
  const loadParties = useServerFn(partyAmendmentsFn);
  useQuery({ queryKey: ["subscription-party-amendments", QA_CHANGE_INVESTOR_ID], queryFn: () => loadParties({ data: { onboardingId: QA_CHANGE_INVESTOR_ID } }), enabled: false });
  const changes = state.investorChanges ??= createQaInvestorChanges();
  const parties = changes.partyState ??= createQaPartyState();
  const pick = (signer: string) => { parties.signer = signer; void qc.invalidateQueries({ queryKey: ["subscription-party-amendments"] }); };

  const [open, setOpen] = useState<"transfer" | "signature" | null>(null);
  const [asInvestor, setAsInvestor] = useState(false);
  return (
    <section aria-label="Transfers and updated signatures check" className="space-y-4">
      <p className="text-sm text-muted-foreground">Fictional investor Jordan Example holds $250,000 with $100,000 received. Nothing is saved or emailed.</p>
      <div className="flex flex-wrap gap-2" aria-label="Fictional party amendment controls"><Button variant="outline" onClick={() => pick("")}>Fictional staff, cannot sign</Button><Button variant="outline" onClick={() => pick("main")}>Fictional signer Jordan</Button><Button variant="outline" onClick={() => pick("fund")}>Fictional fund signer</Button>{parties.parties.filter(p => p.status === "pending_amendment").map(p => <Button variant="outline" key={p.id} onClick={() => pick(p.id)}>Fictional signer {p.name}</Button>)}<Button variant="outline" onClick={() => { parties.verified = !parties.verified; void qc.invalidateQueries({ queryKey: ["subscription-party-amendments"] }); }}>{parties.verified ? "Reset fictional added-party checks" : "Approve fictional added-party checks"}</Button></div>
      <Button variant="secondary" aria-pressed={asInvestor} onClick={() => setAsInvestor((v) => !v)}>{asInvestor ? "Back to the fund view" : "View Jordan's investment page"}</Button>
      {asInvestor ? <><UpdatedSignatureCard onboardingId={QA_CHANGE_INVESTOR_ID} /><p className="text-sm text-muted-foreground">Jordan sees a card here only while a request is waiting.</p></> : (<>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setOpen("transfer")}>Transfer membership</Button>
          <Button variant="outline" onClick={() => setOpen("signature")}>Request updated signature</Button>
        </div>
        <InvestorAmountsCard onboardingId={QA_CHANGE_INVESTOR_ID} /><AmountAmendmentPanel onboardingId={QA_CHANGE_INVESTOR_ID} audience="team" />
        <DateAmendmentPanel onboardingId={QA_CHANGE_INVESTOR_ID} audience="team" /><PartyAmendmentPanel onboardingId={QA_CHANGE_INVESTOR_ID} audience="team" /><FundInvestorChanges fundId={QA_CHANGE_FUND_ID} />
        {open === "transfer" && <MembershipTransferDialog fundId={QA_CHANGE_FUND_ID} onboardingId={QA_CHANGE_INVESTOR_ID} investorName="Jordan Example" open onOpenChange={(o) => { if (!o) setOpen(null); }} />}
        {open === "signature" && <SignatureUpdateDialog fundId={QA_CHANGE_FUND_ID} onboardingId={QA_CHANGE_INVESTOR_ID} investorName="Jordan Example" open onOpenChange={(o) => { if (!o) setOpen(null); }} />}
      </>)}
    </section>
  );
}
