import { createElectionState, type ElectionFacts } from "@/lib/distribution-election-preview";

/** Entirely invented. Real fund identities and records are never loaded into this preview. */
export function createQaElection() {
  const base: ElectionFacts = {
    fundId: "fictional-fund", investmentId: "john-investment", ownerId: "john-login", informationConfirmed: false,
    allocationVersion: "fictional-approved-allocation-v1", allocationApproved: true, allocatedCents: 125_000,
    dates: ["2026-12-29", "2027-01-05", "2027-02-02"], datesApproved: true,
    destinations: [
      { id: "fictional-alpha", label: "Fictional Alpha SPV", approved: true, investorAccepted: true },
      { id: "fictional-fund", label: "Fictional existing 1836 fund", approved: true, investorAccepted: true },
    ],
    signedDocuments: true, identity: true, entityCheck: true, compliance: true, taxReviewed: true,
    bankApproved: true, bankVerified: true, coolingOffComplete: true, boundBankVersion: "bank-v1", currentBankVersion: "bank-v1",
    withholdingReviewed: true, fundingException: false, alreadyPaid: false,
  };
  return {
    state: createElectionState(),
    facts: [base, { ...base, investmentId: "robin-investment", ownerId: "robin-login", informationConfirmed: true, fundingException: true, taxReviewed: false }],
  };
}