import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/lib/require-auth";

/** Harmonious only. Read-only comparison of funding records; changes nothing. */
export const fundingMismatchReportFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { fundingMismatchReport } = await import("@/lib/funding-mismatch.server");
    return fundingMismatchReport(context.userId);
  });
