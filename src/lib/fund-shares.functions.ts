import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";
import { MAX_OUTSIDE_EMAILS } from "@/lib/fund-statements-model";

const srv = () => import("@/lib/fund-shares.server");
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const prepareFinancialShareFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      fundId: uuid,
      start: date,
      end: date,
      includeStatements: z.boolean(),
      includeLedger: z.boolean(),
      audiences: z.array(z.enum(["manager", "auditor", "investor"])).max(3),
      outsideEmails: z.array(z.string().trim().max(254)).max(MAX_OUTSIDE_EMAILS),
      note: z.string().max(1000).nullish(),
      approveNow: z.boolean().optional(),
    }).parse,
  )
  .handler(async ({ data, context }) => (await srv()).prepareFinancialShare(context.userId, data));

export const approveFinancialShareFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ shareId: uuid }).parse)
  .handler(async ({ data, context }) =>
    (await srv()).approveFinancialShare(context.userId, data.shareId),
  );

export const stopFinancialShareFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ shareId: uuid }).parse)
  .handler(async ({ data, context }) =>
    (await srv()).stopFinancialShare(context.userId, data.shareId),
  );

export const listFinancialSharesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ fundId: uuid }).parse)
  .handler(async ({ data, context }) =>
    (await srv()).listFinancialShares(context.userId, data.fundId),
  );

export const openFinancialShareFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ shareId: uuid }).parse)
  .handler(async ({ data, context }) =>
    (await srv()).openFinancialShare(context.userId, data.shareId),
  );

export const myFinancialSharesFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => (await srv()).myFinancialShares(context.userId));

// Public: the caller is checked by the private link itself, then by the emailed code. Returns only the investor-safe copy.
const token = z.string().regex(/^[A-Za-z0-9_-]{40,60}$/);
export const requestOutsideCodeFn = createServerFn({ method: "POST" })
  .validator(z.object({ token }).parse)
  .handler(async ({ data }) => (await srv()).requestOutsideCode(data.token));

export const openOutsideShareFn = createServerFn({ method: "POST" })
  .validator(z.object({ token, code: z.string().regex(/^\d{6}$/) }).parse)
  .handler(async ({ data }) => (await srv()).openOutsideShare(data.token, data.code));
