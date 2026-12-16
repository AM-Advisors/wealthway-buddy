import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CLASS_SIGNING_MODES, parseClassSigningMode } from "@/lib/class-agreements";
import { requireSupabaseAuth } from "@/lib/require-auth";

const uuid = z.string().uuid();
const admin = async () =>
  (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
const server = () => import("@/lib/class-agreements.server");
const signature = z.object({
  agreementId: uuid,
  signerName: z.string().trim().min(2).max(120),
  agreed: z.boolean(),
});
const reconcile = async (onboardingId: string | undefined, userId: string, trigger: string) => {
  if (!onboardingId) return;
  // The signature is already saved; a failed refresh of the steps never undoes it.
  await (
    await import("@/lib/investor-onboarding.server")
  )
    .reconcileAfter([onboardingId], { actorUserId: userId, trigger })
    .catch(() => null);
};

export const classAgreementsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }) =>
    (await server()).classAgreementsView(await admin(), context.userId, data.onboardingId),
  );

export const sendClassAgreementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, classKey: z.string().min(1).max(120) }).parse)
  .handler(async ({ data, context }) =>
    (await server()).sendClassAgreement(await admin(), context.userId, data),
  );

export const signClassAgreementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(signature.parse)
  .handler(async ({ data, context }) => {
    const out = await (await server()).signClassAgreement(await admin(), context.userId, data);
    await reconcile(out.onboardingId, context.userId, "classAgreementSigned");
    return { signed: true };
  });

export const fundSignClassAgreementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(signature.parse)
  .handler(async ({ data, context }) => {
    const out = await (await server()).fundSignClassAgreement(await admin(), context.userId, data);
    await reconcile(out.onboardingId, context.userId, "classAgreementFundSigned");
    return { signed: true, approved: out.approved };
  });

export const withdrawClassAgreementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ agreementId: uuid, reason: z.string().trim().min(3).max(500) }).parse)
  .handler(async ({ data, context }) =>
    (await server()).withdrawClassAgreement(await admin(), context.userId, data),
  );

export const classAgreementCopyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ agreementId: uuid }).parse)
  .handler(async ({ data, context }) =>
    (await server()).classAgreementCopy(await admin(), context.userId, data.agreementId),
  );

async function assertManagerOrStaff(userId: string, offeringId: string) {
  const actor = await (await import("@/lib/investor-onboarding.server")).onboardingActor(userId);
  if (!actor.isStaff && !actor.managedOfferingIds.includes(offeringId))
    throw new Error("Only this fund's managers or Harmonious can change this setting.");
}

export const getClassSigningFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: uuid }).parse)
  .handler(async ({ data, context }) => {
    await assertManagerOrStaff(context.userId, data.offeringId);
    const { data: o } = await (
      await admin()
    )
      .from("offerings")
      .select("class_signing_mode, has_multiple_classes")
      .eq("id", data.offeringId)
      .maybeSingle();
    return {
      mode: parseClassSigningMode(o?.class_signing_mode),
      saved: Boolean(o?.class_signing_mode),
      multipleClasses: Boolean(o?.has_multiple_classes),
    };
  });

export const setClassSigningFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: uuid, mode: z.enum(CLASS_SIGNING_MODES) }).parse)
  .handler(async ({ data, context }) => {
    await assertManagerOrStaff(context.userId, data.offeringId);
    const db = await admin();
    const { data: o } = await db
      .from("offerings")
      .select("class_signing_mode, has_multiple_classes")
      .eq("id", data.offeringId)
      .maybeSingle();
    if (!o) throw new Error("Fund not found.");
    if (!o.has_multiple_classes)
      throw new Error("This fund has one class, so there is nothing to choose.");
    if (o.class_signing_mode === data.mode) return { ok: true };
    const { error } = await db
      .from("offerings")
      .update({ class_signing_mode: data.mode, updated_at: new Date().toISOString() })
      .eq("id", data.offeringId);
    if (error) throw new Error("Couldn't save this setting.");
    await db.from("offering_class_signing_events").insert({
      offering_id: data.offeringId,
      previous_value: o.class_signing_mode ?? null,
      new_value: data.mode,
      changed_by: context.userId,
    });
    return { ok: true };
  });
