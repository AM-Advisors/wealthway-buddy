import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";

const s = () => import("@/lib/entity-application.server");
const opt = (n: number) => z.string().trim().max(n).optional();
const id = z.object({ profileId: z.string().uuid() });

async function reconciled<T>(profileId: string, trigger: string, run: Promise<T>): Promise<T> {
  const out = await run;
  const { reconcileReadinessForSubjects } = await import("@/lib/investor-onboarding.server");
  await reconcileReadinessForSubjects({ investmentProfileId: profileId }, trigger).catch((e) => console.error("[readiness] entity application reconcile failed", trigger, e));
  return out;
}

export const getEntityApplicationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => id.parse(d))
  .handler(async ({ data, context }) => (await s()).getApplication(context.userId, data.profileId));

export const saveEntityApplicationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => id.extend({
    legal_name: opt(160), entity_type: opt(80), formation_jurisdiction: opt(80), formation_date: opt(20), trust_type: opt(80), trust_date: opt(20),
    address_line1: opt(160), address_line2: opt(160), city: opt(80), region: opt(80), postal_code: opt(20), country: opt(60), phone: opt(40), ein: opt(20),
  }).parse(d))
  .handler(async ({ data, context }) => reconciled(data.profileId, "entityApplicationSave", (await s()).saveDraft(context.userId, data)));

export const uploadEntityDocumentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => id.extend({ fileName: z.string().min(1).max(200), contentType: z.string().max(120), base64: z.string().max(21_000_000) }).parse(d))
  .handler(async ({ data, context }) => reconciled(data.profileId, "entityApplicationUpload", (await s()).uploadDocument(context.userId, data)));

export const removeEntityDocumentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => id.extend({ path: z.string().max(400) }).parse(d))
  .handler(async ({ data, context }) => reconciled(data.profileId, "entityApplicationRemove", (await s()).removeDocument(context.userId, data)));

export const submitEntityApplicationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => id.parse(d))
  .handler(async ({ data, context }) => reconciled(data.profileId, "entityApplicationSubmit", (await s()).submitApplication(context.userId, data.profileId)));
