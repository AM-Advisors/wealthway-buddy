/**
 * Information requests that go out with an approved distribution. Asking only: these
 * never verify, approve or pay. Investors read their own list without the money-path
 * identity requirement, because the identity check can be one of the missing items.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const batchInput = z.object({ batchId: z.string().uuid() });
const lineInput = z.object({ lineId: z.string().uuid() });

export const distributionInfoStatusFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(batchInput.parse)
  .handler(async ({ data, context }) => {
    const { distributionInfoStatus } = await import("@/lib/distributions.server");
    return distributionInfoStatus(context.userId, data.batchId);
  });

export const resendDistributionInfoRequestFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(lineInput.parse)
  .handler(async ({ data, context }) => {
    const { resendDistributionInfoRequest } = await import("@/lib/distributions.server");
    return resendDistributionInfoRequest(context.userId, data.lineId);
  });

export const myDistributionInfoRequestsFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { myDistributionInfoRequests } = await import("@/lib/distributions.server");
    return myDistributionInfoRequests(context.userId);
  });
