import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const fund = z.object({ wixFundId: z.string().min(1).max(100), offeringId: z.string().uuid() });
export const previewWixInvestorImport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(fund)
  .handler(async ({ context, data }) => (await import("@/lib/wix-investor-import.server")).previewInvestorImport(context.userId, data));
export const importWixInvestor = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(fund.extend({ wixId: z.string().min(1).max(100) }))
  .handler(async ({ context, data }) => (await import("@/lib/wix-investor-import.server")).importInvestor(context.userId, data));
export const readWixSignedDate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(fund.extend({ wixId: z.string().min(1).max(100) }))
  .handler(async ({ context, data }) => (await import("@/lib/wix-investor-import.server")).previewSignedDate(context.userId, data));
