import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ManagerFundInvestors } from "@/components/manager-fund-investors";
import { investorAmounts } from "@/lib/investor-amounts";
import { QA_FUND_ID } from "@/lib/qa-sandbox/fictional-data";

/** The actual shared roster, seeded only with invented records; no real reader is called. */
export function QaInvestorSorting() {
  const qc = useQueryClient();
  useState(() => {
    const items = [
      { onboardingId: "qa-sort-bravo", name: "Bravo Example", amountCents: 20000000, investmentDate: "2026-02-01", done: 3, total: 4 },
      { onboardingId: "qa-sort-charlie", name: "Charlie Example", amountCents: null, investmentDate: null, done: null, total: null },
      { onboardingId: "qa-sort-alpha", name: "Alpha Example", amountCents: 5000000, investmentDate: "2026-01-01", done: 1, total: 4 },
      { onboardingId: "qa-sort-test", name: "Test Example", amountCents: 1000000, investmentDate: "2026-03-01", done: 2, total: 4 },
    ].map((r) => ({ ...r, amounts: r.amountCents == null ? investorAmounts({ signed: false, snapshotCents: null, amendedCents: null, committedCents: null, receivedCents: 0 }) : investorAmounts({ signed: true, snapshotCents: r.onboardingId === "qa-sort-bravo" ? 15000000 : null, agreementCents: r.onboardingId === "qa-sort-alpha" ? r.amountCents : null, entrySource: "harmonious", provenCents: r.onboardingId === "qa-sort-alpha" ? 5000000 : 1000000, amendedCents: null, committedCents: r.amountCents, receivedCents: r.onboardingId === "qa-sort-alpha" ? 5000000 : 2500000 }) })).map((r) => ({ ...r, offeringId: QA_FUND_ID, applicationId: null, entityName: null, profileLabel: "Individual", profileType: "Individual", contacts: [], email: null, hasAccount: false, isTestInvestor: r.onboardingId === "qa-sort-test", recordStatus: "complete", recordStatusLabel: "Complete", claimState: "prepared", claimStateLabel: "Prepared", stage: "started" }));
    const data: [string, unknown][] = [
      ["fund-investor-records", { isStaff: true, readOnly: true, canAddInvestors: false, canViewPerspective: false, items }],
      ["fund-readiness", { rows: items.filter((r) => r.done != null).map((r) => ({ onboardingId: r.onboardingId, closeReady: false, readiness: { completeCount: r.done, requiredCount: r.total, items: [], stages: [], closeReady: false, terminal: null, nextAction: null, closeBlockers: [] } })) }],
      ["fund-investor-progress", { items: [] }],
      ["fund-investor-actions", { rows: {}, pending: [] }],
      ["manager-fund-home", { applications: [{ applicationId: "qa-sort-legacy", name: "Earlier Example", commitmentCents: 2500000, stage: "started" }] }],
    ];
    for (const [key, value] of data) {
      qc.setQueryDefaults([key, QA_FUND_ID], { staleTime: Infinity, refetchOnMount: false });
      qc.setQueryData([key, QA_FUND_ID], value);
    }
    return true;
  });
  return <section aria-label="Fictional investor sorting"><p className="mb-3 text-sm text-muted-foreground">The shared investor list with invented records, dates and progress. No real records are read or changed.</p><ManagerFundInvestors fundId={QA_FUND_ID} /></section>;
}