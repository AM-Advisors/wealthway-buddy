import { QA_FUND_ID, QA_FUND_NAME } from "./fictional-data";

export const QA_CAPITAL_ACTIVITY_FNS = ["capitalCallBoardFn", "capitalCallDetailForStaffFn", "fundDistributionsFn", "distributionSheetFn", "managerDistributionBoardFn", "distributionsWorkspaceFn"] as const;
const call = { id: "qa-capital-call", title: "Fictional follow-on capital call", status: "requested", callNumber: 1, version: 1, investors: 1, calledCents: 1000000, receivedCents: 0, feeCents: 0, dueDate: "2026-12-31", noticeDate: "2026-12-24", canApprove: true, purpose: "Fictional follow-on investment" };
const batch = { id: "qa-distribution", title: "Fictional return of capital", status: "completed", kind: "cash", declaredCents: 500000, cashCents: 500000, harmoniousFeeCents: 0, feeCents: 0, preparedAt: "2026-12-24", payoutTiming: "as_received", payoutDates: [], payoutTimingNote: null, paymentDate: null, actualSentDates: [], investorsChooseDate: false, shareCount: null, saleShareCount: null, salePricePerShare: null };

/** Read-only fictional examples. All mutations remain blocked by the sandbox. */
export function handleQaCapitalActivity(fn: string, data: any, role: string): unknown {
  if (["capitalCallBoardFn", "fundDistributionsFn"].includes(fn) && data?.offeringId !== QA_FUND_ID) throw new Error("Only the fictional fund is available.");
  switch (fn) {
    case "capitalCallBoardFn": return [{ ...call }];
    case "capitalCallDetailForStaffFn":
      if (data?.callId !== call.id) throw new Error("Only the fictional call is available.");
      return { ...call, fundName: QA_FUND_NAME, totals: {}, lines: [] };
    case "fundDistributionsFn": return { batches: [{ ...batch }], isStaff: role === "staff", lastTiming: null };
    case "distributionSheetFn":
      if (data?.batchId !== batch.id) throw new Error("Only the fictional distribution is available.");
      return { batch: { ...batch }, rows: [], deductions: [], fundName: QA_FUND_NAME, carry: 0, approvals: [], canSetTiming: false };
    case "managerDistributionBoardFn": return { batches: [], lines: [] };
    case "distributionsWorkspaceFn": return { batches: [], lines: [], exceptions: [], bankTransactions: [], funds: [] };
    default: throw new Error("This action is not modeled. No real action was taken.");
  }
}
