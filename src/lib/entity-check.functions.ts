import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const srv = () => import("@/lib/entity-check.server");
const onboarding = z.object({ onboardingId: z.string().uuid() });

export const companyCheckCardFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({ includeUnattached: z.boolean().default(false) }).parse)
  .handler(async ({ data, context }) => (await srv()).companyCheckCard(context.userId, data.onboardingId, data.includeUnattached));

export const runCompanyLookupFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({ resultId: z.string().uuid().optional(), candidateId: z.string().trim().min(1).max(600).optional() }).refine((x) => !!x.resultId === !!x.candidateId, "Choose a company from the list.").parse)
  .handler(async ({ data, context }) => (await srv()).runCompanyLookup(context.userId, { onboardingId: data.onboardingId, resultId: data.resultId ?? null, candidateId: data.candidateId ?? null }));

export const sendFullCompanyCheckFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({ email: z.string().trim().email().max(320) }).parse)
  .handler(async ({ data, context }) => (await srv()).sendFullCompanyCheck(context.userId, data));

export const syncCompanyCheckFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({ resultId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await srv()).syncCompanyCheck(context.userId, data));

export const attachCompanyCheckFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.extend({ sessionId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => (await srv()).attachCompanyCheck(context.userId, data));

export const runCompanyCheckFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(onboarding.parse)
  .handler(async ({ data, context }) => (await srv()).runCompanyCheck(context.userId, data.onboardingId));
