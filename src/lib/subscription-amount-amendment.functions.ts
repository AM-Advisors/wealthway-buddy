import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./require-auth";
import { amountAmendmentInput } from "./subscription-amount-amendment";
const base = z.object({ onboardingId: z.string().uuid() });
const id = z.object({ id: z.string().uuid() });
const srv = () => import("./subscription-amount-amendment.server");
export const amountAmendmentsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(base.parse)
  .handler(async ({ data, context }) => (await srv()).listAmountAmendments(context.userId, data.onboardingId));
export const requestAmountAmendmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(amountAmendmentInput.parse)
  .handler(async ({ data, context }) => {
    const saved = await (await srv()).requestAmountAmendment(context.userId, data);
    // The saved amendment survives an email failure; the team can resend from the amendment.
    const emails = await (await import("./amendment-email.server")).sendAmendmentEmails(context.userId, { kind: "amount", id: saved.id, resend: false }).catch(() => null);
    return { ...saved, emails };
  });
export const signAmountAmendmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(id.extend({ signerName: z.string().trim().min(2).max(120), agreed: z.boolean(), text: z.string().min(1).max(200000) }).parse)
  .handler(async ({ data, context }) => (await srv()).signAmountAmendment(context.userId, data));
export const cancelAmountAmendmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(id.extend({ reason: z.string().trim().min(3).max(1000) }).parse)
  .handler(async ({ data, context }) => (await srv()).cancelAmountAmendment(context.userId, data));
export const amountAmendmentCopyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(id.parse)
  .handler(async ({ data, context }) => (await srv()).amountAmendmentCopy(context.userId, data.id));
export const recordAgreementAmountFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(base.extend({ amountCents: z.number().int().positive().max(100_000_000_000_00), foundIn: z.string().trim().min(2).max(500), reason: z.string().trim().max(1000).optional() }).parse)
  .handler(async ({ data, context }) => (await srv()).recordAgreementAmount(context.userId, data));
