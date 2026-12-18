import { FundingMismatchList } from "@/components/funding-mismatch-report";
import { buildFundingMismatches } from "@/lib/funding-mismatch-model";

/** Fictional check: the real mismatch rules and list over invented records. No server calls. */
export function QaFundingMismatchCheck() {
  const rows = buildFundingMismatches({
    applications: [
      { id: "a1", offeringId: "f1", investorName: "Rowan Fablewood", status: "funded", fundingStatus: "settled", commitmentCents: 50_000_000 },
      { id: "a2", offeringId: "f1", investorName: "Mira Quillon", status: "funded", fundingStatus: "settled", commitmentCents: 10_000_000 },
      { id: "a3", offeringId: "f2", investorName: "Old Paper LLC", status: "funded", fundingStatus: "settled", commitmentCents: 5_000_000 },
      { id: "a4", offeringId: "f2", investorName: "Tessa Larkspur", status: "submitted", fundingStatus: "awaiting_wire", commitmentCents: 25_000_000 },
    ],
    investments: [
      { id: "o1", applicationId: "a1", fundingStatus: "funded", isTest: false },
      { id: "o2", applicationId: "a2", fundingStatus: "not_funded", isTest: false },
      { id: "o4", applicationId: "a4", fundingStatus: "not_funded", isTest: true },
    ],
    matchedBankLines: [
      { id: "t1", applicationId: "a1", amountCents: 50_000_000, postedOn: "2026-12-01", name: "WIRE ROWAN FABLEWOOD" },
      { id: "t4", applicationId: "a4", amountCents: 25_000_000, postedOn: "2026-12-03", name: "WIRE TESSA LARKSPUR" },
    ],
    postedReceipts: [],
    countedBankLineIds: ["t1"],
    approvedWireApplicationIds: [],
    closedApplicationIds: [],
    fundNames: { f1: "Fictional Harbor Fund", f2: "Fictional Meadow Fund" },
  });
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Fictional check: invented investors run through the real mismatch rules. Rowan's deposit is counted, so Rowan is not listed.</p>
      <FundingMismatchList rows={rows} linkFunds={false} />
    </div>
  );
}
