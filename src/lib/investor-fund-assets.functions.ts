import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";
import { fundSharingInput } from "@/lib/investor-fund-assets";
export const investorFundAssetsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(z.object({ onboardingId: z.string().uuid(), q: z.string().max(100).optional(), sort: z.enum(["name", "type", "date"]).optional(), page: z.number().int().min(1).max(10000).optional() }).parse).handler(async ({ data, context }) => {
  const { onboardingId, ...options } = data;
  return (await import("@/lib/investor-fund-assets.server")).investorFundAssets(context.userId, onboardingId, { q: options.q ?? "", sort: options.sort ?? "name", page: options.page ?? 1 });
});
export const fundSharingSettingsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(z.object({ fundId: z.string().uuid() }).parse).handler(async ({ data, context }) => (await import("@/lib/investor-fund-assets.server")).fundSharingSettings(context.userId, data.fundId));
export const saveFundSharingFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).validator(fundSharingInput.parse).handler(async ({ data, context }) => (await import("@/lib/investor-fund-assets.server")).saveFundSharing(context.userId, data));
