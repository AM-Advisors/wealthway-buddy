/**
 * Phase D server-function surface. Every handler re-resolves the signed-in
 * person's authority from authoritative records; nothing trusts the browser.
 */
import { createServerFn } from "@tanstack/react-start";
// Money, banking and account changes need a fully cleared identity check (not "limited" review access).
import { requireFullyVerifiedAuth as requireSupabaseAuth } from "@/lib/require-auth";

import { z } from "zod";
import type { DestinationFields, DistributionType } from "@/lib/distributions-model";


// --------------------------------------------------------- destinations

export const requestPaymentInstructionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(
    (input: {
      investorUserId?: string | null;
      investmentProfileId?: string | null;
      offeringId?: string | null;
      onboardingId?: string | null;
      destination: DestinationFields;
      label?: string | null;
      instructionDocument?: { fileName: string; contentType?: string | null; base64: string } | null;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { requestPaymentInstruction } = await import("@/lib/distributions.server");
    return requestPaymentInstruction(context.userId, data);
  });

export const recordInstructionStepUpFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { changeId: string; method: string }) => input)
  .handler(async ({ data, context }) => {
    const { recordInstructionStepUp } = await import("@/lib/distributions.server");
    return recordInstructionStepUp(context.userId, data.changeId, data.method);
  });

export const verifyPaymentInstructionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(
    (input: { changeId: string; method: string; independentNoticeChannel: string }) => input,
  )
  .handler(async ({ data, context }) => {
    const { verifyPaymentInstruction } = await import("@/lib/distributions.server");
    return verifyPaymentInstruction(context.userId, data);
  });

export const reviewPaymentInstructionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { changeId: string }) => input)
  .handler(async ({ data, context }) => {
    const { reviewPaymentInstruction } = await import("@/lib/distributions.server");
    return reviewPaymentInstruction(context.userId, data.changeId);
  });

export const approvePaymentInstructionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(
    (input: { changeId: string; waiveCoolingOff?: boolean; waiverReason?: string | null }) => input,
  )
  .handler(async ({ data, context }) => {
    const { approvePaymentInstruction } = await import("@/lib/distributions.server");
    return approvePaymentInstruction(context.userId, data);
  });

export const myPaymentInstructionsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { myPaymentInstructions } = await import("@/lib/distributions.server");
    return myPaymentInstructions(context.userId);
  });

/** Everything on file for one investor's payout bank details. Full numbers only on an explicit, logged request. */
export const bankInstructionsViewFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().uuid().nullish(), lineId: z.string().uuid().nullish(), reveal: z.boolean() }).parse)
  .handler(async ({ data, context }) => {
    const { bankInstructionsView } = await import("@/lib/bank-instructions-view.server");
    return bankInstructionsView(context.userId, data);
  });

export const payoutInstructionDocumentUrlFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ instructionId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    const { payoutInstructionDocumentUrl } = await import("@/lib/distributions.server");
    return payoutInstructionDocumentUrl(context.userId, data.instructionId);
  });

// ------------------------------------------------------------- batches

export const proposeDistributionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(
    (input: {
      offeringId: string;
      distributionType: DistributionType;
      declaredAmountCents: number;
      reserveCents?: number;
      title?: string | null;
      purpose?: string | null;
      sourceProceeds?: string | null;
      recordDate?: string | null;
      effectiveDate?: string | null;
      paymentDate?: string | null;
      allocationRunId?: string | null;
      useWaterfall?: boolean;
      investorConfirmationRequired?: boolean;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { proposeDistribution } = await import("@/lib/distributions.server");
    return proposeDistribution(context.userId, data);
  });

export const requestDistributionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { batchId: string }) => input)
  .handler(async ({ data, context }) => {
    const { requestDistribution } = await import("@/lib/distributions.server");
    return requestDistribution(context.userId, data.batchId);
  });

export const reviewDistributionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { batchId: string }) => input)
  .handler(async ({ data, context }) => {
    const { reviewDistribution } = await import("@/lib/distributions.server");
    return reviewDistribution(context.userId, data.batchId);
  });

export const sendDistributionManagerReviewFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ batchId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { sendDistributionManagerReview } = await import("@/lib/distributions.server");
    return sendDistributionManagerReview(context.userId, data.batchId);
  });

export const managerApproveDistributionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { batchId: string }) => input)
  .handler(async ({ data, context }) => {
    const { managerApproveDistribution } = await import("@/lib/distributions.server");
    return managerApproveDistribution(context.userId, data.batchId);
  });

export const investorConfirmDistributionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { lineId: string; shareDestination?: string | null }) => ({ lineId: String(input.lineId), shareDestination: input.shareDestination == null ? null : String(input.shareDestination).slice(0, 200) }))
  .handler(async ({ data, context }) => {
    const { investorConfirmDistribution } = await import("@/lib/distributions.server");
    return investorConfirmDistribution(context.userId, data.lineId, data.shareDestination);
  });

export const choosePayoutDateFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { lineId: string; date: string }) => {
    const date = String(input.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Pick one of the fund's payment dates.");
    return { lineId: String(input.lineId), date };
  })
  .handler(async ({ data, context }) => {
    const { choosePayoutDate } = await import("@/lib/distributions.server");
    return choosePayoutDate(context.userId, { lineId: data.lineId, date: data.date, byInvestor: true });
  });

export const enterInvestorAmountFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ lineId: z.string().uuid(), newGrossCents: z.number().int().min(0).max(1e13), reason: z.string().min(8).max(500) }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions.server")).enterInvestorAmount(context.userId, data));

export const adjustDistributionLineFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(
    (input: {
      lineId: string;
      newGrossCents: number;
      reason: string;
      evidencePath: string;
      requestedByUserId: string;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { adjustDistributionLine } = await import("@/lib/distributions.server");
    return adjustDistributionLine(context.userId, data);
  });

export const approveStaleBasisFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { batchId: string; reason: string }) => ({ batchId: String(input.batchId), reason: String(input.reason ?? "").slice(0, 1000) }))
  .handler(async ({ data, context }) => {
    const { approveStaleBasis } = await import("@/lib/distributions.server");
    return approveStaleBasis(context.userId, data.batchId, data.reason);
  });

export const finalApproveDistributionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { batchId: string }) => input)
  .handler(async ({ data, context }) => {
    const { finalApproveDistribution } = await import("@/lib/distributions.server");
    return finalApproveDistribution(context.userId, data.batchId);
  });

export const supersedeDistributionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { batchId: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const { supersedeDistribution } = await import("@/lib/distributions.server");
    return supersedeDistribution(context.userId, data.batchId, data.reason);
  });

export const cancelDistributionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { batchId: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const { cancelDistribution } = await import("@/lib/distributions.server");
    return cancelDistribution(context.userId, data.batchId, data.reason);
  });

// ----------------------------------------------------------- execution

export const distributionExecutionCheckFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { lineId: string }) => input)
  .handler(async ({ data, context }) => {
    const { distributionExecutionCheck } = await import("@/lib/distributions.server");
    return distributionExecutionCheck(context.userId, data.lineId);
  });

export const executeDistributionPaymentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(
    (input: { lineId: string; externalReference: string; providerPaymentId?: string | null; sentOn?: string | null }) => ({
      lineId: String(input.lineId),
      sentOn: input.sentOn && /^\d{4}-\d{2}-\d{2}$/.test(String(input.sentOn)) ? String(input.sentOn) : null,
      externalReference: String(input.externalReference ?? ""),
      providerPaymentId: input.providerPaymentId ?? null,
      // Recording only: the application never initiates a transfer.
      provider: "manual_bank",
    }),
  )
  .handler(async ({ data, context }) => {
    const { executeDistributionPayment } = await import("@/lib/distributions.server");
    return executeDistributionPayment(context.userId, data);
  });

export const reconcileDistributionPaymentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { paymentId: string; bankTransactionId: string }) => input)
  .handler(async ({ data, context }) => {
    const { reconcileDistributionPayment } = await import("@/lib/distributions.server");
    return reconcileDistributionPayment(context.userId, data);
  });

export const postDistributionPaymentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { paymentId: string }) => input)
  .handler(async ({ data, context }) => {
    const { postDistributionPayment } = await import("@/lib/distributions.server");
    return postDistributionPayment(context.userId, data.paymentId);
  });

export const reverseDistributionPaymentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { paymentId: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const { reverseDistributionPayment } = await import("@/lib/distributions.server");
    return reverseDistributionPayment(context.userId, data.paymentId, data.reason);
  });

export const approveDistributionReconciliationFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { paymentId: string }) => ({ paymentId: String(input.paymentId) }))
  .handler(async ({ data, context }) => {
    const { approveDistributionReconciliation } = await import("@/lib/distributions.server");
    return approveDistributionReconciliation(context.userId, data.paymentId);
  });

export const approveDistributionReversalFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { paymentId: string }) => ({ paymentId: String(input.paymentId) }))
  .handler(async ({ data, context }) => {
    const { approveDistributionReversal } = await import("@/lib/distributions.server");
    return approveDistributionReversal(context.userId, data.paymentId);
  });

export const reviewDistributionWithholdingFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { batchId: string }) => ({ batchId: String(input.batchId) }))
  .handler(async ({ data, context }) => {
    const { reviewDistributionWithholding } = await import("@/lib/distributions.server");
    return reviewDistributionWithholding(context.userId, data.batchId);
  });

export const decideLineWithholdingFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ lineId: z.string().uuid(), amountCents: z.number().int().min(0).max(100_000_000_000), reason: z.string().trim().min(1).max(1000) }).parse)
  .handler(async ({ data, context }) => {
    const { decideLineWithholding } = await import("@/lib/distributions.server");
    return decideLineWithholding(context.userId, data);
  });

export const payoutDetailsStatusFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/payout-details-confirm.server")).payoutDetailsStatus(context.userId, data.onboardingId));

export const confirmPayoutDetailsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().uuid(), method: z.string().max(40), note: z.string().trim().max(1000) }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/payout-details-confirm.server")).confirmPayoutDetails(context.userId, data));

export const reissueDistributionPaymentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { paymentId: string; reason: string }) => input)
  .handler(async ({ data, context }) => {
    const { reissueDistributionPayment } = await import("@/lib/distributions.server");
    return reissueDistributionPayment(context.userId, data.paymentId, data.reason);
  });

export const recordProviderEventFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(
    (input: {
      provider: string;
      providerEventId: string;
      providerPaymentId?: string | null;
      paymentId?: string | null;
      eventType: string;
      reportedAmountCents?: number | null;
      reportedCurrency?: string | null;
      reportedDestinationMasked?: string | null;
      reportedDirection?: string | null;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { recordProviderEvent } = await import("@/lib/distributions.server");
    const { assertStaffForProviderIntake } = await import("@/lib/distributions.server");
    await assertStaffForProviderIntake(context.userId);
    return recordProviderEvent({ ...data, actorUserId: context.userId });
  });

export const resolveDistributionExceptionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { exceptionId: string; resolution: string }) => input)
  .handler(async ({ data, context }) => {
    const { resolveDistributionException } = await import("@/lib/distributions.server");
    return resolveDistributionException(context.userId, data);
  });

export const publishDistributionNoticeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { lineId: string }) => input)
  .handler(async ({ data, context }) => {
    const { publishDistributionNotice } = await import("@/lib/distributions.server");
    return publishDistributionNotice(context.userId, data.lineId);
  });

// --------------------------------------------------------------- views

export const myDistributionsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { investmentProfileId?: string | null } | undefined) => input ?? {})
  .handler(async ({ data, context }) => {
    const { myDistributions } = await import("@/lib/distributions.server");
    return myDistributions(context.userId, data);
  });

export const distributionForInvestorFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { lineId: string }) => input)
  .handler(async ({ data, context }) => {
    const { distributionForInvestor } = await import("@/lib/distributions.server");
    return distributionForInvestor(context.userId, data.lineId);
  });

export const distributionsWorkspaceFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { offeringId?: string | null } | undefined) => input ?? {})
  .handler(async ({ data, context }) => {
    const { distributionsWorkspace } = await import("@/lib/distributions.server");
    return distributionsWorkspace(context.userId, data.offeringId ?? null);
  });

export const managerDistributionBoardFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { offeringId?: string | null } | undefined) => input ?? {})
  .handler(async ({ data, context }) => {
    const { managerDistributionBoard } = await import("@/lib/distributions.server");
    return managerDistributionBoard(context.userId, data.offeringId ?? null);
  });

export const distributionAuditTrailFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { batchId: string }) => input)
  .handler(async ({ data, context }) => {
    const { distributionAuditTrail } = await import("@/lib/distributions.server");
    return distributionAuditTrail(context.userId, data.batchId);
  });

export const setDistributionPaymentSentDateFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { paymentId: string; sentOn: string; reason: string }) => ({
    paymentId: String(input.paymentId),
    sentOn: String(input.sentOn),
    reason: String(input.reason ?? "").slice(0, 1000),
  }))
  .handler(async ({ data, context }) => {
    const { setDistributionPaymentSentDate } = await import("@/lib/distributions.server");
    return setDistributionPaymentSentDate(context.userId, data);
  });

export const requestDistributionBankDetailsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator((input: { lineId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(String(input?.lineId ?? ""))) throw new Error("Invalid payment.");
    return { lineId: String(input.lineId) };
  })
  .handler(async ({ data, context }) => {
    const { requestDistributionBankDetails } = await import("@/lib/distributions.server");
    return requestDistributionBankDetails(context.userId, data.lineId);
  });
