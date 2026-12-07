import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const fund = z.object({ wixFundId: z.string().min(1).max(100), offeringId: z.string().uuid() });
export const previewWixInvestorImport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(fund)
  .handler(async ({ context, data }) => (await import("@/lib/wix-investor-import.server")).previewInvestorImport(context.userId, data));
export const importWixInvestor = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(fund.extend({ wixId: z.string().min(1).max(100), mode: z.enum(["import", "copies", "receipts"]).optional(),
  contactName: z.object({ first: z.string().trim().min(1).max(80), last: z.string().trim().min(1).max(80) }).optional() }))
  .handler(async ({ context, data }) => (await import("@/lib/wix-investor-import.server")).importInvestor(context.userId, { wixFundId: data.wixFundId, offeringId: data.offeringId, wixId: data.wixId, ...(data.mode ? { mode: data.mode } : {}), ...(data.contactName ? { contactName: data.contactName } : {}) }));
export const readWixSignedDate = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(fund.extend({ wixId: z.string().min(1).max(100) }))
  .handler(async ({ context, data }) => (await import("@/lib/wix-investor-import.server")).previewSignedDate(context.userId, data));

export const copyWixTaxDocuments = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(fund.extend({ wixId: z.string().min(1).max(100) }))
  .handler(async ({ context, data }) => (await import("@/lib/wix-investor-import.server")).syncTaxDocuments(context.userId, data));
