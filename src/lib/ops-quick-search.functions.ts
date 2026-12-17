/**
 * Sidebar quick search: find funds and people by name from the "Find a screen" box.
 * Staff only, read-only; every fund/person screen still authorizes on open.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/lib/require-auth";

export const opsQuickSearchFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((x: unknown) => z.object({ q: z.string().trim().max(120) }).parse(x))
  .handler(async ({ data, context }) => {
    const { searchRecords } = await import("./ops-quick-search.server");
    return searchRecords(context.userId, data.q);
  });
