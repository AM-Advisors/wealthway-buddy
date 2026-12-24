import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./require-auth";
import { AMENDMENT_KINDS } from "./amendment-email";
const srv = () => import("./amendment-email.server");
export const sendAmendmentEmailsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ kind: z.enum(AMENDMENT_KINDS), id: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await srv()).sendAmendmentEmails(context.userId, { ...data, resend: true }));
export const amendmentEmailLogFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await srv()).amendmentEmailLog(context.userId, data.onboardingId));
