import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Public POST: an opaque reference authorizes recovery email only, never private reads or claims. */
export const recoverInvitationEmailFn = createServerFn({ method: "POST" })
  .inputValidator(z.object({ reference: z.string().max(128), fund: z.string().max(128).nullish() }).parse)
  .handler(async ({ data }) => (await import("@/lib/invitation-email-recovery.server")).recoverInvitationEmail(data.reference, data.fund ?? null));
