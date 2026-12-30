/**
 * Server-only: owners of 25% or more on an investing company. Callers
 * authorize first (the investor on their own investment). Owners are saved as
 * canonical beneficial-owner relationships through addRelatedPerson (never a
 * silent reuse or merge), then each is emailed their own identity check.
 * Verification results only ever come from the person's own check.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { OWNER_RESEND_DAILY_LIMIT, ownerPercent, ownerStatus, validateOwners, type OwnerInput, type OwnerStatus } from "@/lib/entity-owners";

const db = () => supabaseAdmin as any;
const OWNER_ROLES = ["beneficial_owner", "owner"];
const fail = (m: string): never => { throw new Error(m); };

export type OwnerContext = { onboardingId: string; offeringId: string; profileId: string; userId: string };
export type OwnerResult = { relationshipId: string; isSelf: boolean; emailed: boolean; underReview: boolean; alreadyVerified: boolean };

async function activeOwners(profileId: string) {
  const { data, error } = await db().from("investment_profile_relationships")
    .select("id, person_id, role, ownership_percent, verification_status, status")
    .eq("profile_id", profileId).in("role", OWNER_ROLES).neq("status", "removed").order("created_at");
  if (error) fail("The owners couldn't be loaded. Please try again.");
  return (data ?? []) as any[];
}

async function emailContext(ctx: OwnerContext) {
  const [{ data: prof }, { data: fund }] = await Promise.all([
    db().from("investment_profiles").select("legal_name, display_label").eq("id", ctx.profileId).maybeSingle(),
    db().from("offerings").select("name").eq("id", ctx.offeringId).maybeSingle(),
  ]);
  return { companyName: String(prof?.legal_name ?? prof?.display_label ?? "An investing company"), fundName: (fund?.name ?? null) as string | null };
}

async function sendCheck(person: any, ctx: OwnerContext): Promise<boolean> {
  if (!person?.email) return false;
  try {
    const { sendPersonKycLink } = await import("@/lib/person-kyc-link.server");
    const r = await sendPersonKycLink(person, ctx.userId, { ownerOf: await emailContext(ctx) });
    return r.emailed;
  } catch (e) {
    console.error("[entity-owners] identity check not sent", (e as Error).message);
    return false;
  }
}

/** Adds one owner and asks them to verify. A failed email never undoes the saved owner. */
export async function addOwner(ctx: OwnerContext, owner: OwnerInput): Promise<OwnerResult> {
  const existing = await activeOwners(ctx.profileId);
  const listed = existing.reduce((s, r) => s + Number(r.ownership_percent ?? 0), 0);
  const problem = validateOwners([owner], false, listed);
  if (problem) fail(problem);
  const pct = ownerPercent(owner.ownershipPercent)!;

  if (owner.isSelf) {
    const { ensureInvestorLoginPerson } = await import("@/lib/investor-onboarding.server");
    const personId = await ensureInvestorLoginPerson(ctx.userId);
    if (!personId) fail("We couldn't match your own record. Add yourself with your name and email instead.");
    if (existing.some((r) => r.person_id === personId)) fail("You're already listed as an owner.");
    const { data: me } = await db().from("persons").select("kyc_status, aml_status").eq("id", personId).maybeSingle();
    // Mirrors the database rule: a relationship is verified only by the person's own approved check.
    const verified = me?.kyc_status === "approved" && me?.aml_status === "approved";
    const { data: rel, error } = await db().from("investment_profile_relationships").insert({
      profile_id: ctx.profileId, person_id: personId, role: "beneficial_owner", ownership_percent: pct,
      is_authorized_signer: false, status: "active", verification_status: verified ? "approved" : "not_started", added_by: ctx.userId,
    }).select("id").single();
    if (error || !rel) fail("Could not add you as an owner. Please try again.");
    await import("@/lib/investor-onboarding.server").then((m) => m.reconcileReadinessForSubjects({ investmentProfileId: ctx.profileId }, "owner_added")).catch(() => null);
    return { relationshipId: rel.id as string, isSelf: true, emailed: false, underReview: false, alreadyVerified: verified };
  }

  const email = owner.email.trim().toLowerCase();
  if (existing.length) {
    const { data: people } = await db().from("persons").select("id, email").in("id", existing.map((r) => r.person_id));
    if (((people ?? []) as any[]).some((p) => String(p.email ?? "").toLowerCase() === email)) fail("That person is already listed as an owner.");
  }
  const { addRelatedPerson } = await import("@/lib/related-person.server");
  const res = await addRelatedPerson({
    profileId: ctx.profileId, offeringId: ctx.offeringId, firstName: owner.firstName, lastName: owner.lastName, email,
    role: "beneficial_owner", ownershipPercent: pct, isSigner: false, actorUserId: ctx.userId, entrySource: "investor",
  });
  const { data: rel } = await db().from("investment_profile_relationships").select("person_id").eq("id", res.relationshipId).maybeSingle();
  const personId = rel?.person_id as string | undefined;
  if (personId) await db().from("persons").update({ phone: owner.phone.trim().slice(0, 40) }).eq("id", personId).is("phone", null);
  const { data: person } = personId ? await db().from("persons").select("*").eq("id", personId).maybeSingle() : { data: null };
  const emailed = await sendCheck(person, ctx);
  return { relationshipId: res.relationshipId, isSelf: false, emailed, underReview: res.underReview, alreadyVerified: false };
}

/** Saves every owner entered with a new company. One failure never blocks the others. */
export async function saveOwners(ctx: OwnerContext, owners: OwnerInput[]): Promise<{ saved: OwnerResult[]; failed: string[] }> {
  const saved: OwnerResult[] = []; const failed: string[] = [];
  for (const o of owners) {
    try { saved.push(await addOwner(ctx, o)); }
    catch (e) { failed.push(`${o.isSelf ? "You" : `${o.firstName} ${o.lastName}`.trim()}: ${(e as Error).message}`); }
  }
  return { saved, failed };
}

export type OwnerListItem = { relationshipId: string; name: string; ownershipPercent: number | null; isYou: boolean; status: OwnerStatus; canResend: boolean };

/** Names, percentages and a plain status only: no contact details or check results. */
export async function listOwners(profileId: string, userId: string): Promise<{ owners: OwnerListItem[]; noOwnersOver25: boolean; totalPercent: number }> {
  const [rels, { data: prof }] = await Promise.all([
    activeOwners(profileId),
    db().from("investment_profiles").select("details").eq("id", profileId).maybeSingle(),
  ]);
  const ids = rels.map((r) => r.person_id).filter(Boolean);
  const [{ data: people }, { data: reqs }] = ids.length ? await Promise.all([
    db().from("persons").select("id, user_id, email, legal_first_name, legal_last_name, kyc_status").in("id", ids),
    db().from("person_kyc_requests").select("person_id").eq("mode", "link").in("person_id", ids).limit(500),
  ]) : [{ data: [] }, { data: [] }];
  const byId = new Map(((people ?? []) as any[]).map((p) => [String(p.id), p]));
  const sent = new Set(((reqs ?? []) as any[]).map((r) => String(r.person_id)));
  const owners = rels.map((r): OwnerListItem => {
    const p = byId.get(String(r.person_id));
    const isYou = Boolean(p?.user_id && p.user_id === userId);
    const status = ownerStatus({ kycStatus: p?.kyc_status ?? null, relationshipStatus: r.verification_status, requestSent: sent.has(String(r.person_id)) });
    return {
      relationshipId: String(r.id),
      name: [p?.legal_first_name, p?.legal_last_name].filter(Boolean).join(" ") || "Owner",
      ownershipPercent: r.ownership_percent == null ? null : Number(r.ownership_percent),
      isYou, status,
      canResend: !isYou && Boolean(p?.email) && (status === "sent" || status === "not_sent"),
    };
  });
  return {
    owners,
    noOwnersOver25: prof?.details?.kyc?.no_owners_over_25 === true,
    totalPercent: owners.reduce((s, o) => s + (o.ownershipPercent ?? 0), 0),
  };
}

/** Sends the owner's identity check again. Limited per person per day; never for a verified owner. */
export async function resendOwnerCheck(ctx: OwnerContext, relationshipId: string): Promise<{ emailed: boolean }> {
  const rel = (await activeOwners(ctx.profileId)).find((r) => String(r.id) === relationshipId);
  if (!rel) fail("That owner isn't on this investment.");
  const { data: person } = await db().from("persons").select("*").eq("id", rel.person_id).maybeSingle();
  if (!person) fail("That owner couldn't be found.");
  if (person.user_id === ctx.userId) fail("Your own identity check is on your Verification step.");
  if (rel.verification_status === "approved" || person.kyc_status === "approved") fail("This owner is already verified.");
  if (!person.email) fail("There is no email for this owner. Ask Harmonious to add one.");
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db().from("person_kyc_requests").select("id", { count: "exact", head: true }).eq("person_id", person.id).eq("mode", "link").gte("created_at", since);
  if ((count ?? 0) >= OWNER_RESEND_DAILY_LIMIT) fail("This owner has already been sent the identity check several times today. Try again tomorrow.");
  const emailed = await sendCheck(person, ctx);
  if (!emailed) fail("The email couldn't be sent. Please try again in a few minutes.");
  return { emailed };
}

/** Records that nobody owns 25% or more. Only when no owner is listed. */
export async function confirmNoOwners(profileId: string, none: boolean): Promise<void> {
  if (none && (await activeOwners(profileId)).length) fail("Owners are already listed for this company.");
  const { data: prof } = await db().from("investment_profiles").select("details").eq("id", profileId).maybeSingle();
  const details = (prof?.details ?? {}) as Record<string, any>;
  const kyc = { ...(details["kyc"] ?? {}) } as Record<string, unknown>;
  if (none) kyc["no_owners_over_25"] = true; else delete kyc["no_owners_over_25"];
  const { error } = await db().from("investment_profiles").update({ details: { ...details, kyc } }).eq("id", profileId);
  if (error) fail("That couldn't be saved. Please try again.");
}
