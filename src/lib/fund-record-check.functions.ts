import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const srv = () => import("@/lib/fund-record-check.server");
const fund = z.object({ fundId: z.string().uuid() });

export const fundRecordCheckFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.parse)
  .handler(async ({ data, context }) => (await srv()).fundRecordCheckView(context.userId, data.fundId));

export const refreshFundTodoListsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(fund.parse)
  .handler(async ({ data, context }) => (await srv()).refreshFundTodoLists(context.userId, data.fundId));
