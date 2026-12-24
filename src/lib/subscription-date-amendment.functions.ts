import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./require-auth";
import { amendmentInput } from "./subscription-date-amendment";
const base = z.object({ onboardingId: z.string().uuid() });
const id = z.object({ id: z.string().uuid() });
const srv = () => import("./subscription-date-amendment.server");
export const dateAmendmentsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(base.parse)
 .handler(async ({ data,context }) => (await srv()).listDateAmendments(context.userId,data.onboardingId));
export const requestDateAmendmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(amendmentInput.parse)
 .handler(async ({ data,context }) => {
  const saved = await (await srv()).requestDateAmendment(context.userId,data);
  // The saved amendment survives an email failure; the team can resend from the amendment.
  const emails = await (await import("./amendment-email.server")).sendAmendmentEmails(context.userId,{ kind:"date", id:saved.id, resend:false }).catch(() => null);
  return { ...saved, emails };
 });
export const signDateAmendmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(id.extend({ signerName:z.string().trim().min(2).max(120), agreed:z.boolean(), text:z.string().min(1).max(200000) }).parse)
 .handler(async ({ data,context }) => (await srv()).signDateAmendment(context.userId,data));
export const cancelDateAmendmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(id.extend({ reason:z.string().trim().min(3).max(1000) }).parse)
 .handler(async ({ data,context }) => (await srv()).cancelDateAmendment(context.userId,data));
export const dateAmendmentCopyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(id.parse)
 .handler(async ({ data,context }) => (await srv()).dateAmendmentCopy(context.userId,data.id));
