/**
 * Asking investors to confirm their information before a distribution. Asking only:
 * these never verify, approve, hold or pay. Investors read and confirm only their own.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const fundInput = z.object({ offeringId: z.string().uuid() });
const askInput = z.object({ offeringId: z.string().uuid(), onboardingIds: z.array(z.string().uuid()).min(1).max(100).nullable(), copyTo: z.array(z.string().trim().email().max(254)).max(10).optional() });
const releaseInput = z.object({ offeringId: z.string().uuid(), onboardingId: z.string().uuid(), reason: z.string().trim().min(10).max(500) });
const confirmInput = z.object({ confirmationId: z.string().uuid() });

export const infoConfirmationStatusFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fundInput.parse)
  .handler(async ({ data, context }) => {
    const { infoConfirmationStatus } = await import("@/lib/investor-info-confirmation.server");
    return infoConfirmationStatus(context.userId, data.offeringId);
  });

export const requestInfoConfirmationsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(askInput.parse)
  .handler(async ({ data, context }) => {
    const { requestInfoConfirmations } = await import("@/lib/investor-info-confirmation.server");
    return requestInfoConfirmations(context.userId, data.offeringId, data.onboardingIds, data.copyTo ?? null);
  });

export const releaseConfirmationHoldFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(releaseInput.parse)
  .handler(async ({ data, context }) => {
    const { releaseConfirmationHold } = await import("@/lib/investor-info-confirmation.server");
    return releaseConfirmationHold(context.userId, data.offeringId, data.onboardingId, data.reason);
  });

export const myInfoConfirmationsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { myInfoConfirmations } = await import("@/lib/investor-info-confirmation.server");
    return myInfoConfirmations(context.userId);
  });

export const confirmMyInformationFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(confirmInput.parse)
  .handler(async ({ data, context }) => {
    const { confirmMyInformation } = await import("@/lib/investor-info-confirmation.server");
    return confirmMyInformation(context.userId, data.confirmationId);
  });
