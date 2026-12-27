import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const scope = z.object({ fundId: z.string().uuid(), onboardingId: z.string().uuid() });
const checkScope = scope.extend({ checkId: z.string().uuid() });
const srv = () => import("@/lib/account-kyc.server");
const access = () => import("@/lib/manager-verification-access.server");

export const managerAccountChecksFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => scope.parse(d))
  .handler(async ({ data, context }) => (await access()).managerInvestorChecks(context.userId, data));

export const managerDecideAccountCheckFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => checkScope.extend({
    action: z.enum(["approve", "decline", "send_back"]),
    note: z.string().trim().min(5).max(2000),
  }).parse(d))
  .handler(async ({ data, context }) => (await srv()).decideAccountCheck(
    context.userId, data.checkId, data.action, data.note,
    { fundId: data.fundId, onboardingId: data.onboardingId },
  ));

export const managerVerificationImagesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => checkScope.parse(d))
  .handler(async ({ data, context }) => (await srv()).verificationImages(context.userId, data.checkId, { fundId: data.fundId, onboardingId: data.onboardingId }));

export const managerRefreshAccountCheckDetailsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => checkScope.parse(d))
  .handler(async ({ data, context }) => (await srv()).refreshAccountCheckDetails(context.userId, data.checkId, { fundId: data.fundId, onboardingId: data.onboardingId }));

export const managerAmlMatchReviewFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => checkScope.parse(d))
  .handler(async ({ data, context }) => (await srv()).amlMatchReview(context.userId, data.checkId, { fundId: data.fundId, onboardingId: data.onboardingId }) as Promise<any>);

export const managerClearAmlMatchesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => checkScope.extend({ keys: z.array(z.string().max(500)).max(50), reason: z.string().trim().min(5).max(2000) }).parse(d))
  .handler(async ({ data, context }) => (await srv()).clearAmlMatches(context.userId, data.checkId, data.keys, data.reason, { fundId: data.fundId, onboardingId: data.onboardingId }));

export const managerOutsideReportLinkFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => checkScope.parse(d))
  .handler(async ({ data, context }) => (await srv()).outsideReportLink(context.userId, data.checkId, { fundId: data.fundId, onboardingId: data.onboardingId }));
