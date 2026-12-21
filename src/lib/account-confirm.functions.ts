import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Public on purpose: the person cannot sign in yet. The handler checks email, password and a staff-issued code together. */
export const confirmAccountWithCode = createServerFn({ method: "POST" })
  .validator((d) => z.object({ email: z.string().trim().email().max(255), password: z.string().min(1).max(72), code: z.string().trim().min(1).max(20) }).parse(d))
  .handler(async ({ data }) => (await import("@/lib/account-phone-confirmation.server")).confirmWithPhoneCode(data));
