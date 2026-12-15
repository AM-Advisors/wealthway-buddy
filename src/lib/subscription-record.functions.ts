import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/require-auth";
import { SUBSCRIPTION_SIGNING_METHODS, parseSubscriptionSigningMethod } from "@/lib/subscription-commitment";

const uuid = z.string().uuid();
const admin = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
const access = async (userId: string, onboardingId: string) => (await import("@/lib/investor-onboarding.server")).assertOnboardingAccess(userId, onboardingId);

export const subscriptionRecordFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }) => (await import("@/lib/questionnaire-signed-copy.server")).subscriptionRecord(await admin(), await access(context.userId, data.onboardingId)));

export const subscriptionSignedCopyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid }).parse)
  .handler(async ({ data, context }) => {
    const a = await access(context.userId, data.onboardingId);
    if (a.row.removed_at) throw new Error("This investment is no longer available.");
    return (await import("@/lib/questionnaire-signed-copy.server")).questionnaireSignedCopy(await admin(), a.row, a.role === "investor" ? "investor" : "team");
  });

export const commitmentUpdateCopyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ onboardingId: uuid, updateId: uuid }).parse)
  .handler(async ({ data, context }) => {
    const a = await access(context.userId, data.onboardingId);
    return (await import("@/lib/subscription-commitment.server")).commitmentUpdateCopy(await admin(), a.row, data.updateId, a.role !== "investor");
  });

async function assertManagerOrStaff(userId: string, offeringId: string) {
  const actor = await (await import("@/lib/investor-onboarding.server")).onboardingActor(userId);
  if (!actor.isStaff && !actor.managedOfferingIds.includes(offeringId)) throw new Error("Only this fund's managers or Harmonious can change this setting.");
}

export const getSubscriptionSigningFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: uuid }).parse)
  .handler(async ({ data, context }) => {
    await assertManagerOrStaff(context.userId, data.offeringId);
    const { data: o } = await (await admin()).from("offerings").select("subscription_signing_method").eq("id", data.offeringId).maybeSingle();
    return { method: parseSubscriptionSigningMethod(o?.subscription_signing_method) };
  });

export const setSubscriptionSigningFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .validator(z.object({ offeringId: uuid, method: z.enum(SUBSCRIPTION_SIGNING_METHODS) }).parse)
  .handler(async ({ data, context }) => {
    await assertManagerOrStaff(context.userId, data.offeringId);
    const db = await admin();
    const { data: o } = await db.from("offerings").select("subscription_signing_method").eq("id", data.offeringId).maybeSingle();
    if (!o) throw new Error("Fund not found.");
    if (o.subscription_signing_method === data.method) return { ok: true };
    const { error } = await db.from("offerings").update({ subscription_signing_method: data.method, updated_at: new Date().toISOString() }).eq("id", data.offeringId);
    if (error) throw new Error("Couldn't save this setting.");
    await db.from("offering_subscription_signing_events").insert({ offering_id: data.offeringId, previous_value: o.subscription_signing_method ?? null, new_value: data.method, changed_by: context.userId });
    return { ok: true };
  });
