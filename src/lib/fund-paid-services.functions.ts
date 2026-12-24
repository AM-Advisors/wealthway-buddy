import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const fund = z.object({ fundId: z.string().uuid() });
const area = z.enum(["taxes", "financial_statements"]);

/** Whether Taxes and Financial statements are open for this fund. Anyone who can read the fund's books may ask. */
export const fundServiceAccessFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.parse)
  .handler(async ({ data, context }) => {
    const { assertFundBankingRead } = await import("@/lib/fund-team-read.server");
    const { fundAccessDb } = await import("@/lib/fund-access.server");
    await assertFundBankingRead(await fundAccessDb(), context.userId, data.fundId);
    return (await import("@/lib/fund-paid-services.server")).fundServiceAccessView(context.userId, data.fundId);
  });

export const setFundServiceAccessFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.extend({ area, open: z.boolean(), reason: z.string().trim().min(5).max(500) }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/fund-paid-services.server")).setFundServiceAccess(context.userId, data));
