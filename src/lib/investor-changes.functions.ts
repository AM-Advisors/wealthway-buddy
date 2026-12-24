import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";
import { DETAIL_MODES } from "@/lib/investor-changes-model";

import { transferTemplateSchema } from "./transfer-template";
import { paperworkSchema, transferFileSchema } from "@/lib/transfer-paperwork";

const srv = () => import("@/lib/investor-changes.server");
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const cents = z.number().int().min(0).max(100_000_000_000_00);
const mode = z.enum(DETAIL_MODES);
const details = z.record(z.string(), z.string().max(300)).optional();

export const fundInvestorChangesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).fundInvestorChanges(context.userId, data.offeringId));

export const investorSavedDetailsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).investorSavedDetails(context.userId, data.onboardingId));

export const requestTransferFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({
    fromOnboardingId: uuid, kind: z.enum(["full", "partial"]), commitmentCents: cents.nullable().optional(), fundedCents: cents.nullable().optional(), effectiveDate: date,
    paperwork: paperworkSchema.optional(), holderOnboardingId: uuid.optional(), paperworkSource: z.enum(["upload", "template"]).optional(), template: transferTemplateSchema.optional(), templateEvidence: z.string().trim().max(1000).optional(),
    reason: z.string().trim().min(3).max(1000), toOnboardingId: uuid.nullable().optional(), detailsMode: mode.nullable().optional(), details, confirmedNew: z.boolean().optional(),
  }).parse)
  .handler(async ({ data, context }) => (await srv()).requestTransfer(context.userId, data));

export const decideTransferFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ id: uuid, decision: z.enum(["approve", "cancel"]), note: z.string().trim().max(1000).nullable().optional() }).parse)
  .handler(async ({ data, context }) => (await srv()).decideTransfer(context.userId, data));

export const requestSignatureUpdateFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, documentId: uuid, reason: z.string().trim().min(3).max(1000), detailsMode: mode, details }).parse)
  .handler(async ({ data, context }) => (await srv()).requestSignatureUpdate(context.userId, data));

export const cancelSignatureUpdateFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ id: uuid, reason: z.string().trim().max(500).nullable().optional() }).parse)
  .handler(async ({ data, context }) => (await srv()).cancelSignatureUpdate(context.userId, data));

export const investmentSignatureUpdatesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }) => (await srv()).investmentSignatureUpdates(context.userId, data.onboardingId));

export const signSignatureUpdateFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ id: uuid, signerName: z.string().trim().min(2).max(120), agreed: z.boolean(), disclosureVersion: z.number().int(), details }).parse)
  .handler(async ({ data, context }) => (await srv()).signSignatureUpdate(context.userId, data));

export const readTransferPaperworkFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ onboardingId: uuid, file: transferFileSchema }).parse)
  .handler(async ({ data, context }) => (await srv()).readMembershipPaperwork(context.userId, data));

export const transferHolderChoicesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ offeringId: uuid, search: z.string().trim().max(120) }).parse)
  .handler(async ({ data, context }) => (await srv()).transferHolderChoices(context.userId, data.offeringId, data.search));
