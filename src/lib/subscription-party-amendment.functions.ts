import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./require-auth";
import { partyAmendmentInput } from "./subscription-party-amendment";
import { transferFileSchema } from "./transfer-paperwork";
const srv = () => import("./subscription-party-amendment.server");
const id = z.string().uuid();
export const partyAmendmentsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ onboardingId: id }).parse).handler(async ({ data, context }) => (await srv()).listPartyAmendments(context.userId, data.onboardingId));
export const partyAmendmentDetailFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ id }).parse).handler(async ({ data, context }) => (await srv()).partyAmendmentDetail(context.userId, data.id));
export const addAmendmentPartyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ onboardingId: id, firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80), email: z.string().email().max(200), role: z.enum(["member", "joint_owner"]) }).parse).handler(async ({ data, context }) => (await srv()).addAmendmentParty(context.userId, data));
export const requestPartyAmendmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(partyAmendmentInput.parse).handler(async ({ data, context }) => {
  const saved = await (await srv()).requestPartyAmendment(context.userId, data);
  // The saved amendment survives an email failure; the team can resend from the amendment.
  const emails = await (await import("./amendment-email.server")).sendAmendmentEmails(context.userId, { kind: "party", id: saved.id, resend: false }).catch(() => null);
  return { ...saved, emails };
});
export const signPartyAmendmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ id, signerKey: z.string().min(1).max(100), name: z.string().trim().min(2).max(120), agreed: z.boolean(), text: z.string().min(1).max(200000) }).parse).handler(async ({ data, context }) => (await srv()).signPartyAmendment(context.userId, data));
export const excuseAmendmentSignerFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ id, signerKey: z.string().min(1).max(100), reason: z.string().trim().min(3).max(1000), file: transferFileSchema, reviewed: z.boolean() }).parse).handler(async ({ data, context }) => (await srv()).excuseAmendmentSigner(context.userId, data));
export const finishPartyAmendmentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ id, cancel: z.boolean(), reason: z.string().trim().max(1000) }).parse).handler(async ({ data, context }) => (await srv()).finishPartyAmendment(context.userId, data));
export const partyAmendmentCopyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ id }).parse).handler(async ({ data, context }) => (await srv()).partyAmendmentCopy(context.userId, data.id));