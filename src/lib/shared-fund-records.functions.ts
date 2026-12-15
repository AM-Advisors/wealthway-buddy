import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const fund = z.object({ fundId: z.string().uuid() });
const srv = () => import("@/lib/shared-fund-records.server");
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;

export const sharedFundBankingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => fund.parse(data))
  .handler(async ({ data, context }) => (await srv()).sharedFundBanking(await admin(), context.supabase, context.userId, data.fundId));

export const listSharedFundDocumentsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => fund.parse(data))
  .handler(async ({ data, context }) => (await srv()).listSharedFundDocuments(await admin(), context.userId, data.fundId));

export const openSharedFundDocumentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => fund.extend({
    source: z.enum(["fund_file", "offering_version", "offering_document"]),
    id: z.string().uuid(),
  }).parse(data))
  .handler(async ({ data, context }) => (await srv()).openSharedFundDocument(await admin(), context.userId, data));

export const openSharedFundStatementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => fund.extend({ uploadId: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => (await srv()).openSharedFundStatement(await admin(), context.userId, data.fundId, data.uploadId));
