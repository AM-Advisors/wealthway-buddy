import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
// Money, banking and account changes need a fully cleared identity check (not "limited" review access).
import { requireFullyVerifiedAuth as requireSupabaseAuth } from "@/lib/require-auth";
import { DISTRIBUTION_TYPES } from "@/lib/distributions-model";
import { MAX_PAYOUT_DATES, PAYOUT_TIMINGS } from "@/lib/distribution-payout-timing";

const cents = z.number().int().nonnegative().nullish();
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const setupDistributionFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({
    offeringId: z.string().uuid(),
    kind: z.enum(["cash", "cash_and_shares", "shares"]),
    distributionType: z.enum(DISTRIBUTION_TYPES),
    title: z.string().max(200).nullish(),
    paymentDate: z.string().nullish(),
    cashCents: cents,
    shareIssuer: z.string().max(200).nullish(),
    shareClass: z.string().max(100).nullish(),
    shareCount: z.number().int().positive().nullish(),
    sharePriceCents: cents,
    shareIsPublic: z.boolean().nullish(),
    shareCustodian: z.string().max(200).nullish(),
    harmoniousFeeCents: cents,
    custodianCostCents: cents,
    feeNote: z.string().max(1000).nullish(),
    feePaidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
    saleShareCount: z.number().int().positive().nullish(),
    salePricePerShare: z.number().positive().max(1e12).nullish(),
    payoutTiming: z.enum(PAYOUT_TIMINGS).nullish(),
    payoutDates: z.array(isoDay).max(MAX_PAYOUT_DATES).nullish(),
    payoutTimingNote: z.string().max(500).nullish(),
    investorsChooseDate: z.boolean().nullish(),
  }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).setupDistribution(context.userId, data));

export const setDistributionPayoutTimingFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ batchId: z.string().uuid(), timing: z.enum(PAYOUT_TIMINGS), dates: z.array(isoDay).max(MAX_PAYOUT_DATES).nullish(), note: z.string().max(500).nullish(), investorsChoose: z.boolean().nullish() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).setDistributionPayoutTiming(context.userId, data));

/** The fund team sets or clears one investor's date, for example after the investor replies by email. */
export const setInvestorPayoutDateFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ lineId: z.string().uuid(), date: isoDay.nullable() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions.server")).choosePayoutDate(context.userId, { lineId: data.lineId, date: data.date, byInvestor: false }));

export const fundDistributionsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).fundDistributions(context.userId, data.offeringId));

export const distributionSheetFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ batchId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).distributionSheet(context.userId, data.batchId));

export const approveDistributionFeeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ batchId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).approveDistributionFee(context.userId, data.batchId));

export const setShareDestinationFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ lineId: z.string().uuid(), destination: z.string().max(300) }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).setShareDestination(context.userId, data.lineId, data.destination));

export const distributionBankFileFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ batchId: z.string().uuid(), lineIds: z.array(z.string().uuid()).max(500).nullish(), paymentDate: isoDay.nullish() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).distributionBankFile(context.userId, data.batchId, data.lineIds ?? null, data.paymentDate ?? null));

/** The fund team groups ticked investors to be paid now, on a date, or back in the general list. A plan only. */
export const setPayoutGroupFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ lineIds: z.array(z.string().uuid()).min(1).max(500), action: z.enum(["now", "date", "clear"]), date: isoDay.nullish() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions.server")).setPayoutGroup(context.userId, data));

export const recordShareTransferFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ lineId: z.string().uuid(), event: z.enum(["instructed", "confirmed", "failed"]), confirmationRef: z.string().max(200).nullish(), note: z.string().max(1000).nullish() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).recordShareTransfer(context.userId, data));

export const updateDistributionFeeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ batchId: z.string().uuid(), feeCents: z.number().int().nonnegative(), paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), saleShareCount: z.number().int().positive().nullish(), salePricePerShare: z.number().positive().max(1e12).nullish() }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).updateDistributionFee(context.userId, data));

const deductionItem = z.object({
  kind: z.enum(["harmonious_fee", "k1_fee", "carry", "legal", "other"]),
  label: z.string().max(200), amountCents: z.number().int().nonnegative().max(1e13),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), note: z.string().max(1000).nullable(),
  payee: z.string().max(200).nullish(),
});
export const saveDistributionDeductionsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({
    batchId: z.string().uuid(), cashAvailableCents: z.number().int().positive().max(1e13), items: z.array(deductionItem).max(30),
    saleShareCount: z.number().int().positive().nullish(), salePricePerShare: z.number().positive().max(1e12).nullish(),
  }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distribution-deductions.server")).saveDeductions(context.userId, data));

export const saveDistributionSaleDetailsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({
    batchId: z.string().uuid(), shares: z.number().int().positive().nullable(), pricePerShare: z.number().positive().max(1e12).nullable(),
    proceedsCents: z.number().int().positive().nullable(), company: z.string().max(200).nullable(), shareClass: z.string().max(200).nullable(),
    saleDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), buyer: z.string().max(200).nullable(),
    openingBalanceCents: z.number().int().min(0).max(1e13).nullish(), bankBalanceCents: z.number().int().min(0).max(1e13).nullish(),
    bankBalanceOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/distributions-inkind.server")).saveSaleDetails(context.userId, data));
