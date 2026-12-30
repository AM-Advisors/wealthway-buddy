import { QA_FUND_ID, QA_FUND_NAME } from "./fictional-data";

export const QA_CAPITAL_ACTIVITY_FNS = ["capitalCallBoardFn", "capitalCallDetailForStaffFn", "fundDistributionsFn", "distributionSheetFn", "distributionBankFileFn", "managerDistributionBoardFn", "distributionsWorkspaceFn", "managerApproveDistributionFn", "sendDistributionManagerReviewFn", "saveDistributionSaleDetailsFn", "setDistributionPayoutTimingFn", "setInvestorPayoutDateFn", "enterInvestorAmountFn", "requestPaymentInstructionFn", "decideLineWithholdingFn", "reviewDistributionWithholdingFn", "finalApproveDistributionFn", "distributionExecutionCheckFn", "executeDistributionPaymentFn", "distributionAuditTrailFn", "payoutDetailsStatusFn", "confirmPayoutDetailsFn", "payoutInstructionDocumentUrlFn", "setPayoutGroupFn", "bankInstructionsViewFn"] as const;
const call = { id: "qa-capital-call", title: "Fictional follow-on capital call", status: "requested", callNumber: 1, version: 1, investors: 1, calledCents: 1000000, receivedCents: 0, feeCents: 0, dueDate: "2026-12-31", noticeDate: "2026-12-24", canApprove: true, purpose: "Fictional follow-on investment" };
const batch = { id: "qa-distribution", title: "Fictional return of capital", status: "completed", kind: "cash", declaredCents: 500000, cashCents: 500000, harmoniousFeeCents: 0, feeCents: 0, preparedAt: "2026-12-24", payoutTiming: "as_received", payoutDates: [], payoutTimingNote: null, paymentDate: null, actualSentDates: [], investorsChooseDate: false, shareCount: null, saleShareCount: null, salePricePerShare: null };

/** A fictional draft the fund manager can fill in: sale details, one investor's amount and bank details. In memory only. */
const draft: Record<string, any> = { ...batch, id: "qa-distribution-draft", title: "Fictional draft distribution", status: "manager_approval", declaredCents: 300000, cashCents: 300000, managerApproved: false, finalApproved: false, feeApproved: false, custodianCostCents: 0, feePaidOn: null, feeNote: null, saleCompany: null, saleShareClass: null, saleDate: null, saleBuyer: null, saleProceedsCents: null, openingBalanceCents: null, bankBalanceCents: null, bankBalanceOn: null, payoutTiming: "set_dates", payoutDates: ["2026-12-30", "2027-01-15"], investorsChooseDate: true };
const row = (lineId: string, investor: string, cents: number) => ({
  lineId, investor, onboardingId: `qa-ob-${lineId}`, ownershipPct: Math.round((cents / 300000) * 10000) / 100, cashCents: cents, shares: null, shareValueCents: null,
  withholdingCents: 0, netCents: cents, paidInCents: cents * 10, priorDistributionsCents: 0, destination: null as string | null, destinationVerified: false, shareDestination: null,
  paymentState: "pending", shareTransfer: null, actualSentDates: [] as string[], payoutDateChoice: null as string | null, payoutGroup: null as string | null, bankDetailsInReview: false,
  enteredAmount: null as null | { originalCents: number; byRole: string; reason: string | null },
});
const draftRows = [row("qa-line-1", "Jordan Example", 200000), row("qa-line-2", "Example Family Trust", 100000)];
/** Fictional progress of the draft through reviews, bank-detail confirmation and payment recording. In memory only. */
const work = {
  withholding: new Map<string, "review_required" | "reviewer_set">(draftRows.map((r) => [r.lineId, "review_required"])),
  withholdingReviewed: false, finalApproved: false,
  bank: new Map<string, { masked: string; bankName: string; status: "pending_verification" | "approved"; enteredBy: string; documentName: string | null }>(),
  paid: new Set<string>(),
  events: [] as { id: string; event: string; actor_role: string; reason: string | null; created_at: string }[],
};
const log = (event: string, role: string, reason: string | null = null) => { work.events.push({ id: `qa-event-${work.events.length + 1}`, event, actor_role: role === "staff" ? "harmonious" : "manager", reason, created_at: new Date().toISOString() }); };
const lineOf = (lineId: unknown) => { const r = draftRows.find((x) => x.lineId === lineId); if (!r) throw new Error("That distribution line was not found."); return r; };
const notInvestor = (role: string) => { if (role === "investor") throw new Error("Forbidden: you do not have authority over this fund's distributions."); };
const masked = (b: { masked: string; bankName: string; status: string; documentName: string | null } | undefined, want: string) => b && b.status === want ? { id: "qa-instruction", version: 1, method: "wire", label: null, beneficiaryName: "Fictional holder", bankName: b.bankName, country: "US", currency: "USD", maskedAccount: b.masked, maskedRouting: null, status: b.status, verificationStatus: b.status === "approved" ? "verified" : "unverified", effectiveDate: null, coolingOffUntil: null, hasDocument: Boolean(b.documentName), documentName: b.documentName, documentUploadedAt: b.documentName ? new Date().toISOString() : null } : null;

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
      work.bank.set(r.lineId, { masked: `••••${String(data?.destination?.accountNumber ?? "").slice(-4)}`, bankName: String(data?.destination?.bankName ?? "Fictional Bank"), status: "pending_verification", enteredBy: role, documentName: data?.instructionDocument?.fileName ? String(data.instructionDocument.fileName) : null });
      log("payment_instruction_requested", role);
      return { instruction: { maskedAccount: `••••${String(data?.destination?.accountNumber ?? "").slice(-4)}` }, changeId: "qa-change", highRisk: false, changedFields: [], enteredForInvestor: true };
    }
    case "distributionSheetFn":
      if (data?.batchId === draft["id"]) return { batch: { ...draft, payoutDates: [...draft["payoutDates"]] }, rows: draftRows.map((r) => ({ ...r })), deductions: [], fundName: QA_FUND_NAME, carry: null, approvals: [], canSetTiming: role !== "investor", canApproveFee: role === "staff", canEnterDetails: role !== "investor" && !work.finalApproved, canRunDistribution: role !== "investor", offeringId: QA_FUND_ID, isStaff: role === "staff" };
      if (data?.batchId !== batch.id) throw new Error("Only the fictional distribution is available.");
      return { batch: { ...batch }, rows: [], deductions: [], fundName: QA_FUND_NAME, carry: 0, approvals: [], canSetTiming: false };
    case "distributionBankFileFn": {
      notInvestor(role);
      if (data?.batchId !== draft["id"] || !work.finalApproved) throw new Error("The fictional bank file is available after final approval.");
      const bankRows = [
        ["Beneficiary", "Bank", "Account", "Amount"],
        ["Jordan Example", "Fictional Bank", "0000", "2000.00"],
        ["Example Family Trust", "Fictional Bank", "0000", "1000.00"],
      ];
      return { filename: "fictional-distribution-bank-file.csv", count: draftRows.length, skipped: 0, bankRows, csv: bankRows.map((r) => r.join(",")).join("\n") };
    }
    case "setDistributionPayoutTimingFn": {
      notInvestor(role);
      if (data?.batchId !== draft["id"]) throw new Error("Only the fictional draft can be changed.");
      draft["payoutTiming"] = data?.timing ?? "set_dates";
      draft["payoutDates"] = Array.isArray(data?.dates) ? [...data.dates].sort() : [];
      draft["payoutTimingNote"] = data?.note ?? null;
      if (data?.investorsChoose != null) draft["investorsChooseDate"] = Boolean(data.investorsChoose);
      log("distribution_payout_timing_changed", role);
      return { ok: true, unchanged: false };
    }
    case "setInvestorPayoutDateFn": {
      notInvestor(role);
      const r = lineOf(data?.lineId);
      r.payoutDateChoice = data?.date ?? null;
      log("distribution_payout_date_chosen", role);
      return { ok: true, unchanged: false };
    }
    case "setPayoutGroupFn": {
      notInvestor(role);
      const ids: unknown[] = Array.isArray(data?.lineIds) ? data.lineIds : [];
      for (const id of ids) {
        const r = lineOf(id) as any;
        r.payoutGroup = data?.action === "now" ? "now" : null;
        r.payoutDateChoice = data?.action === "date" ? (data?.date ?? null) : null;
      }
      if (data?.action === "date" && data?.date && draft["payoutTiming"] === "set_dates" && !draft["payoutDates"].includes(data.date)) draft["payoutDates"] = [...draft["payoutDates"], data.date].sort();
      log("distribution_payout_group_set", role);
      return { ok: true, changed: ids.length, alreadyPaid: 0, addedDate: false };
    }
    case "bankInstructionsViewFn": {
      notInvestor(role);
      const r = data?.lineId ? (lineOf(data.lineId) as any) : null;
      const saved = r ? work.bank.get(r.lineId) : null;
      if (data?.reveal) log("payment_instruction_viewed", role);
      const entry = saved ? [{
        id: "qa-instruction", version: 1, method: "wire", status: "pending_verification", statusLabel: "Waiting to be confirmed",
        beneficiaryName: r.investor, bankName: saved.bankName, country: "US", currency: "USD",
        maskedAccount: saved.masked, maskedRouting: "••••0000", accountNumber: data?.reveal ? "000000000000" : null, routingNumber: data?.reveal ? "000000000" : null,
        swift: null, custodianAccount: null, otherMethods: [], attachedToFund: true, createdAt: "2027-01-02T15:00:00Z",
        enteredByName: "Fictional Manager", enteredByEmail: null, enteredAs: "Fund manager", confirmedAt: null, waitingUntil: null,
        hasDocument: false, documentName: null, documentUploadedAt: null,
      }] : [];
      return { current: entry, earlier: [], revealed: Boolean(data?.reveal) && entry.length > 0, onboardingId: r?.onboardingId ?? null, investorName: r?.investor ?? null };
    }
    case "managerApproveDistributionFn": {
      notInvestor(role);
      if (data?.batchId !== draft["id"]) throw new Error("Only the fictional draft can be approved.");
      draft["managerApproved"] = true;
      log("distribution_manager_approved", role);
      return { ok: true, informationNeeded: 0, informationRequested: 0 };
    }
    case "managerDistributionBoardFn": return {
      funds: [{ id: QA_FUND_ID, name: "Fictional Fund", distributionCount: 1, currentBatchId: draft["id"] }],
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
    case "distributionsWorkspaceFn":
      notInvestor(role);
      return {
        batches: [{ id: draft["id"], title: draft["title"], status: work.finalApproved ? "approved" : "harmonious_review", distributionType: "return_of_capital", declaredAmountCents: 300000, totalGrossCents: 300000, totalWithholdingCents: draftRows.reduce((t, r) => t + r.withholdingCents, 0), totalNetCents: draftRows.reduce((t, r) => t + r.netCents, 0), recipientCount: 2, balances: true, managerApproved: Boolean(draft["managerApproved"]), finalApproved: work.finalApproved, withholdingReviewed: work.withholdingReviewed }],
        lines: draftRows.map((r) => {
          const b = work.bank.get(r.lineId);
          const paid = work.paid.has(r.lineId);
          const stage = paid ? "bank_transfer_recorded" : work.finalApproved ? "approved_for_payment" : "awaiting_approval";
          return {
            id: r.lineId, batchId: draft["id"], batchNumber: 1, offeringId: QA_FUND_ID, displayName: r.investor, grossCents: r.cashCents, withholdingCents: r.withholdingCents, netCents: r.netCents,
            withholdingStatus: work.withholding.get(r.lineId) ?? "", withholdingSuggestedCents: 0,
            destinationEnding: b?.masked ?? null, destinationStatus: b?.status ?? null, coolingOffActive: false, identityVerified: true, hasInvestorAccount: false,
            approvalState: work.finalApproved ? "approved" : "draft", paymentState: paid ? "submitted" : "pending", reconciliationState: "none", accountingState: "none",
            paymentId: paid ? `qa-payment-${r.lineId}` : null, bucket: "in_progress", stage, stageLabel: paid ? "Payment recorded" : work.finalApproved ? "Approved for payment" : "Waiting for approval",
            matchOutcome: null, reconciliationPrepared: false, reconciliationApproved: false, reversalRequested: false,
          };
        }),
        viewerRole: role === "staff" ? "harmonious" : "manager",
        exceptions: [], bankTransactions: [], funds: [],
      };
    case "decideLineWithholdingFn": {
      notInvestor(role);
      const r = lineOf(data?.lineId);
      if (work.finalApproved) throw new Error("Withholding on an approved distribution is frozen.");
      if (String(data?.reason ?? "").trim().length < 10) throw new Error("Give a reason of at least 10 characters for this withholding decision.");
      r.withholdingCents = Number(data?.amountCents ?? 0); r.netCents = r.cashCents - r.withholdingCents;
      work.withholding.set(r.lineId, "reviewer_set"); work.withholdingReviewed = false;
      log("distribution_withholding_decided", role, String(data.reason).trim());
      return { ok: true, netCents: r.netCents };
    }
    case "reviewDistributionWithholdingFn": {
      notInvestor(role);
      const pending = [...work.withholding.values()].filter((v) => v === "review_required").length;
      if (pending) throw new Error(`Withholding review required for ${pending} investor line(s): record a reviewer decision first.`);
      work.withholdingReviewed = true; log("distribution_withholding_reviewed", role);
      return { ok: true };
    }
    case "payoutDetailsStatusFn": {
      notInvestor(role);
      const r = draftRows.find((x) => x.onboardingId === data?.onboardingId);
      if (!r) throw new Error("That investor record was not found.");
      const b = work.bank.get(r.lineId);
      return { pending: masked(b, "pending_verification"), approved: masked(b, "approved"), canConfirm: b?.status === "pending_verification", enteredByYou: b?.enteredBy === role, ownInvestment: false };
    }
    case "payoutInstructionDocumentUrlFn": {
      return { url: "data:text/plain,Fictional%20bank%20wire%20instructions", fileName: "fictional-wire-instructions.pdf" };
    }
    case "confirmPayoutDetailsFn": {
      notInvestor(role);
      const r = draftRows.find((x) => x.onboardingId === data?.onboardingId);
      const b = r ? work.bank.get(r.lineId) : undefined;
      if (!r || !b || b.status !== "pending_verification") throw new Error("There are no bank details waiting to be confirmed for this investor.");
      if (!data?.method) throw new Error("Choose how you checked these bank details.");
      if (String(data?.note ?? "").trim().length < 8) throw new Error("Add a short note on what you checked (at least 8 characters).");
      b.status = "approved"; r.destination = b.masked; r.destinationVerified = true; r.bankDetailsInReview = false;
      log("payment_instruction_approved", role, String(data.note).trim());
      return { ok: true, selfApproved: b.enteredBy === role, linesUpdated: 1, waitingUntil: null };
    }
    case "finalApproveDistributionFn": {
      notInvestor(role);
      const blockers: string[] = [];
      if (!work.withholdingReviewed) blockers.push("Withholding has not been reviewed.");
      if (draftRows.some((r) => work.bank.get(r.lineId)?.status !== "approved")) blockers.push("Every investor needs confirmed bank details first.");
      if (blockers.length) throw new Error(blockers.join(" "));
      work.finalApproved = true; log("distribution_final_approved", role);
      return { status: "approved" };
    }
    case "distributionExecutionCheckFn": {
      notInvestor(role);
      const r = lineOf(data?.lineId);
      const blockers: string[] = [];
      if (!work.finalApproved) blockers.push("The distribution has not reached final approval.");
      if (work.bank.get(r.lineId)?.status !== "approved") blockers.push("The payment destination has not been verified.");
      return { blockers, destination: masked(work.bank.get(r.lineId), "approved"), netCents: r.netCents };
    }
    case "executeDistributionPaymentFn": {
      notInvestor(role);
      const r = lineOf(data?.lineId);
      if (!work.finalApproved) throw new Error("The distribution has not reached final approval.");
      if (work.paid.has(r.lineId)) throw new Error("This distribution already has a live payment; it cannot be sent twice.");
      if (String(data?.externalReference ?? "").trim().length < 3) throw new Error("Enter the bank's reference for the transfer you initiated outside Harmonious.");
      work.paid.add(r.lineId); r.paymentState = "submitted"; log("distribution_external_transfer_recorded", role);
      return { paymentId: `qa-payment-${r.lineId}`, attempt: 1, amountCents: r.netCents };
    }
    case "distributionAuditTrailFn":
      notInvestor(role);
      return { batch: { id: draft["id"] }, lines: [], payments: [], providerEvents: [], exceptions: [], notices: [], events: work.events.map((e) => ({ ...e })) };
    case "sendDistributionManagerReviewFn":
      if (data?.batchId !== draft["id"] || role !== "staff") throw new Error("Only the fictional staff review is available.");
      return { notification: { recipients: 2, eligible: 2, failed: 0, suppressed: 0, skipped: 0 } };
    default: throw new Error("This action is not modeled. No real action was taken.");
  }
}
