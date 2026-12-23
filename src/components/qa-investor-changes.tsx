import { useState } from "react";
import { FundInvestorChanges, MembershipTransferDialog, SignatureUpdateDialog } from "@/components/investor-changes";
import { DateAmendmentPanel } from "./subscription-date-amendment";
import { UpdatedSignatureCard } from "@/components/updated-signature-card";
import { Button } from "@/components/ui/button";
import { QA_CHANGE_FUND_ID, QA_CHANGE_INVESTOR_ID } from "@/lib/qa-sandbox/investor-changes-fixture";

/** Fictional check: the real transfer and updated-signature screens, with every server call held inside the QA sandbox. */
export function QaInvestorChangesCheck() {
  const [open, setOpen] = useState<"transfer" | "signature" | null>(null);
  const [asInvestor, setAsInvestor] = useState(false);
  return (
    <section aria-label="Transfers and updated signatures check" className="space-y-4">
      <p className="text-sm text-muted-foreground">Fictional investor Jordan Example holds $250,000 with $100,000 received. Nothing is saved or emailed.</p>
      <Button variant="secondary" aria-pressed={asInvestor} onClick={() => setAsInvestor((v) => !v)}>{asInvestor ? "Back to the fund view" : "View Jordan's investment page"}</Button>
      {asInvestor ? <><UpdatedSignatureCard onboardingId={QA_CHANGE_INVESTOR_ID} /><p className="text-sm text-muted-foreground">Jordan sees a card here only while a request is waiting.</p></> : (<>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setOpen("transfer")}>Transfer membership</Button>
          <Button variant="outline" onClick={() => setOpen("signature")}>Request updated signature</Button>
        </div>
        <DateAmendmentPanel onboardingId={QA_CHANGE_INVESTOR_ID} audience="team" /><FundInvestorChanges fundId={QA_CHANGE_FUND_ID} />
        {open === "transfer" && <MembershipTransferDialog fundId={QA_CHANGE_FUND_ID} onboardingId={QA_CHANGE_INVESTOR_ID} investorName="Jordan Example" open onOpenChange={(o) => { if (!o) setOpen(null); }} />}
        {open === "signature" && <SignatureUpdateDialog fundId={QA_CHANGE_FUND_ID} onboardingId={QA_CHANGE_INVESTOR_ID} investorName="Jordan Example" open onOpenChange={(o) => { if (!o) setOpen(null); }} />}
      </>)}
    </section>
  );
}
