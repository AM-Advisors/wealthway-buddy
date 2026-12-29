import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const srv = () => import("@/lib/investing-party.server");
const onboarding = z.object({ onboardingId: z.string().uuid() });
const TYPES = ["individual", "joint", "trust", "ira", "llc", "corporation", "partnership", "family_office", "foundation"] as const;

export const investingPartyCardFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.parse)
  .handler(async ({ data, context }) => (await srv()).investingPartyCard(context.userId, data.onboardingId));

export const saveCoupleChoiceFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({ choice: z.enum(["both", "one_acts", "individual"]) }).parse)
  .handler(async ({ data, context }) => (await srv()).saveCoupleChoice(context.userId, data));

export const addJointOwnerFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({ firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80), email: z.string().trim().email().max(255) }).parse)
  .handler(async ({ data, context }) => (await srv()).addJointOwner(context.userId, data));

export const saveTrustAnswersFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({
    taxIdType: z.enum(["ssn", "ein"]).nullish(), registered: z.boolean().nullish(), state: z.string().trim().max(40).nullish(),
    registrationNumber: z.string().trim().max(60).nullish(), reason: z.string().trim().max(500).nullish(),
  }).parse)
  .handler(async ({ data, context }) => (await srv()).saveTrustAnswers(context.userId, {
    onboardingId: data.onboardingId, taxIdType: data.taxIdType ?? null, registered: data.registered ?? null, state: data.state ?? null,
    registrationNumber: data.registrationNumber ?? null, reason: data.reason ?? null,
  }));

export const confirmInvestingTypeFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({ type: z.enum(TYPES), coupleMode: z.enum(["both", "one_acts"]).nullish(), reason: z.string().trim().max(500).nullish() }).parse)
  .handler(async ({ data, context }) => (await srv()).confirmInvestingType(context.userId, { onboardingId: data.onboardingId, type: data.type, coupleMode: data.coupleMode ?? null, reason: data.reason ?? null }));

export const typeReviewListFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ fundId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await srv()).typeReviewList(context.userId, data.fundId));

export const requestCoupleConsentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.parse)
  .handler(async ({ data, context }) => (await srv()).requestCoupleConsent(context.userId, data));

export const withdrawCoupleConsentFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({ reason: z.string().trim().min(3).max(500) }).parse)
  .handler(async ({ data, context }) => (await srv()).withdrawCoupleConsent(context.userId, data));

// The consent page is opened from an emailed link with no account. The link is an unguessable token;
// the page shows only the consent wording and never amounts, contact details or other records.
const token = z.object({ token: z.string().max(80) });
export const coupleConsentViewFn = createServerFn({ method: "POST" })
  .validator(token.parse)
  .handler(async ({ data }) => (await srv()).coupleConsentView(data.token));

export const signCoupleConsentFn = createServerFn({ method: "POST" })
  .validator(token.extend({ typedName: z.string().trim().min(3).max(120), agreed: z.literal(true) }).parse)
  .handler(async ({ data }) => {
    const { getRequestIP } = await import("@tanstack/react-start/server");
    let ip: string | null = null;
    try { ip = getRequestIP({ xForwardedFor: true }) ?? null; } catch { ip = null; }
    return (await srv()).signCoupleConsent({ token: data.token, typedName: data.typedName, ip });
  });
