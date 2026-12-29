import { QA_FUND_ID, QA_FUND_NAME } from "./fictional-data";

export const QA_CAPITAL_ACTIVITY_FNS = ["capitalCallBoardFn", "capitalCallDetailForStaffFn", "fundDistributionsFn", "distributionSheetFn", "managerDistributionBoardFn", "distributionsWorkspaceFn", "sendDistributionManagerReviewFn", "saveDistributionSaleDetailsFn", "enterInvestorAmountFn", "requestPaymentInstructionFn"] as const;
const call = { id: "qa-capital-call", title: "Fictional follow-on capital call", status: "requested", callNumber: 1, version: 1, investors: 1, calledCents: 1000000, receivedCents: 0, feeCents: 0, dueDate: "2026-12-31", noticeDate: "2026-12-24", canApprove: true, purpose: "Fictional follow-on investment" };
const batch = { id: "qa-distribution", title: "Fictional return of capital", status: "completed", kind: "cash", declaredCents: 500000, cashCents: 500000, harmoniousFeeCents: 0, feeCents: 0, preparedAt: "2026-12-24", payoutTiming: "as_received", payoutDates: [], payoutTimingNote: null, paymentDate: null, actualSentDates: [], investorsChooseDate: false, shareCount: null, saleShareCount: null, salePricePerShare: null };

/** A fictional draft the fund manager can fill in: sale details, one investor's amount and bank details. In memory only. */
const draft: Record<string, any> = { ...batch, id: "qa-distribution-draft", title: "Fictional draft distribution", status: "proposed", declaredCents: 300000, cashCents: 300000, managerApproved: false, finalApproved: false, feeApproved: false, custodianCostCents: 0, feePaidOn: null, feeNote: null, saleCompany: null, saleShareClass: null, saleDate: null, saleBuyer: null, saleProceedsCents: null, openingBalanceCents: null, bankBalanceCents: null, bankBalanceOn: null, payoutTiming: null };
const row = (lineId: string, investor: string, cents: number) => ({
  lineId, investor, onboardingId: `qa-ob-${lineId}`, ownershipPct: Math.round((cents / 300000) * 10000) / 100, cashCents: cents, shares: null, shareValueCents: null,
  withholdingCents: 0, netCents: cents, paidInCents: cents * 10, priorDistributionsCents: 0, destination: null as string | null, destinationVerified: false, shareDestination: null,
  paymentState: "pending", shareTransfer: null, actualSentDates: [] as string[], payoutDateChoice: null, bankDetailsInReview: false,
  enteredAmount: null as null | { originalCents: number; byRole: string; reason: string | null },
});
const draftRows = [row("qa-line-1", "Jordan Example", 200000), row("qa-line-2", "Example Family Trust", 100000)];

/** Fictional examples. Only the modeled draft entries change, in memory; everything else stays blocked. */
export function handleQaCapitalActivity(fn: string, data: any, role: string): unknown {
  if (["capitalCallBoardFn", "fundDistributionsFn"].includes(fn) && data?.offeringId !== QA_FUND_ID) throw new Error("Only the fictional fund is available.");
  switch (fn) {
    case "capitalCallBoardFn": return [{ ...call }];
    case "capitalCallDetailForStaffFn":
      if (data?.callId !== call.id) throw new Error("Only the fictional call is available.");
      return { ...call, fundName: QA_FUND_NAME, totals: {}, lines: [] };
    case "fundDistributionsFn": return { batches: [{ ...batch }, { ...draft }], isStaff: role === "staff", lastTiming: null };
    case "saveDistributionSaleDetailsFn":
      if (data?.batchId !== draft["id"]) throw new Error("Only the fictional draft can be changed.");
      if (role === "investor") throw new Error("Only Harmonious staff and this fund's managers can change the sale details.");
      Object.assign(draft, { saleShareCount: data.shares ?? null, salePricePerShare: data.pricePerShare ?? null, saleProceedsCents: data.proceedsCents ?? null, saleCompany: data.company ?? null, saleShareClass: data.shareClass ?? null, saleDate: data.saleDate ?? null, saleBuyer: data.buyer ?? null });
      return { ok: true, derived: null };
    case "enterInvestorAmountFn": {
      const r = draftRows.find((x) => x.lineId === data?.lineId);
      if (!r) throw new Error("That distribution line was not found.");
      if (role === "investor") throw new Error("Only Harmonious or this fund's manager can change an investor's amount.");
      if (String(data?.reason ?? "").trim().length < 8) throw new Error("Enter the reason for this amount (at least 8 characters).");
      r.enteredAmount = { originalCents: r.enteredAmount?.originalCents ?? r.cashCents, byRole: role === "staff" ? "harmonious" : "manager", reason: String(data.reason).trim() };
      r.cashCents = Number(data.newGrossCents); r.netCents = r.cashCents;
      const balances = draftRows.reduce((t, x) => t + x.cashCents, 0) === draft["cashCents"];
      return { ok: true, balances, problems: balances ? [] : ["The investor amounts do not add up to the cash to distribute."] };
    }
    case "requestPaymentInstructionFn": {
      const r = draftRows.find((x) => x.onboardingId === data?.onboardingId);
      if (!r || data?.offeringId !== QA_FUND_ID) throw new Error("Only the fictional investors are available.");
      if (role === "investor") throw new Error("Only Harmonious or this fund's manager can enter details for this investor.");
      r.bankDetailsInReview = true;
      return { instruction: { maskedAccount: `••••${String(data?.destination?.accountNumber ?? "").slice(-4)}` }, changeId: "qa-change", highRisk: false, changedFields: [], enteredForInvestor: true };
    }
    case "distributionSheetFn":
      if (data?.batchId === draft["id"]) return { batch: { ...draft }, rows: draftRows.map((r) => ({ ...r })), deductions: [], fundName: QA_FUND_NAME, carry: null, approvals: [], canSetTiming: false, canApproveFee: role === "staff", canEnterDetails: role !== "investor", offeringId: QA_FUND_ID, isStaff: role === "staff" };
      if (data?.batchId !== batch.id) throw new Error("Only the fictional distribution is available.");
      return { batch: { ...batch }, rows: [], deductions: [], fundName: QA_FUND_NAME, carry: 0, approvals: [], canSetTiming: false };
    case "managerDistributionBoardFn": return {
      batches: [{
        id: draft["id"], offeringId: QA_FUND_ID, title: draft["title"], status: draft["status"], distributionType: "return_of_capital",
        recipientCount: draftRows.length, totalGrossCents: draft["cashCents"], totalWithholdingCents: 0, totalNetCents: draft["cashCents"],
        managerApproved: draft["managerApproved"], finalApproved: draft["finalApproved"],
      }],
      lines: draftRows.map((r) => ({
        id: r.lineId, batchId: draft["id"], displayName: r.investor, grossCents: r.cashCents,
        withholdingCents: r.withholdingCents, netCents: r.netCents, paymentState: r.paymentState,
      })),
    };
    case "distributionsWorkspaceFn": return {
      batches: [{ id: draft["id"], title: draft["title"], status: "harmonious_review", distributionType: "return_of_capital", declaredAmountCents: 300000, totalGrossCents: 300000, totalWithholdingCents: 0, totalNetCents: 300000, recipientCount: 2, balances: true, managerApproved: false, finalApproved: false, withholdingReviewed: false }],
      lines: [], exceptions: [], bankTransactions: [], funds: [],
    };
    case "sendDistributionManagerReviewFn":
      if (data?.batchId !== draft["id"] || role !== "staff") throw new Error("Only the fictional staff review is available.");
      return { notification: { recipients: 2, eligible: 2, failed: 0, suppressed: 0, skipped: 0 } };
    default: throw new Error("This action is not modeled. No real action was taken.");
  }
}
