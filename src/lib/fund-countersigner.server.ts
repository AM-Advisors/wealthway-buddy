/**
 * Server-only: resolves the countersigner chosen on a fund document. An explicit
 * choice must still be an assigned manager or active Fund Signatory. When no
 * choice is stored, the active primary Fund Signatory is used and may sign from
 * the provider's email without a Harmonious login.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isFundSignerUser } from "@/lib/fund-signatories.server";

export type DocumentFundCountersigner = {
  userId: string | null;
  personId: string | null;
  email: string;
  name: string;
  primaryFallback: boolean;
};

export async function resolveFundCountersigner(
  offeringId: string,
  userId: string,
): Promise<{ email: string; name: string } | null> {
  if (!(await isFundSignerUser(offeringId, userId))) return null;
  const db = supabaseAdmin as any;
  const [{ data: profile }, { data: person }, account] = await Promise.all([
    db.from("profiles").select("legal_name, email").eq("user_id", userId).maybeSingle(),
    db.from("persons").select("*").eq("user_id", userId).limit(1).maybeSingle(),
    db.auth.admin.getUserById(userId).catch(() => ({ data: null })),
  ]);
  const email = String(profile?.email ?? person?.email ?? account?.data?.user?.email ?? "").trim().toLowerCase();
  if (!email) return null;
  const personName = [person?.legal_first_name, person?.legal_last_name].filter(Boolean).join(" ").trim();
  const name = String(profile?.legal_name ?? "").trim() || personName || String(person?.preferred_name ?? "").trim() || email;
  return { email, name };
}

/** The active primary Person, including one who has never created an account. */
export async function primaryFundCountersigner(offeringId: string): Promise<DocumentFundCountersigner | null> {
  const db = supabaseAdmin as any;
  const { data: assignment, error } = await db.from("fund_signatories").select("person_id")
    .eq("offering_id", offeringId).eq("status", "active").eq("is_primary", true).maybeSingle();
  if (error) throw new Error("The fund signatory could not be checked.");
  if (!assignment?.person_id) return null;
  const { data: person, error: personError } = await db.from("persons")
    .select("id, user_id, email, legal_first_name, legal_middle_name, legal_last_name, preferred_name, merged_into_person_id")
    .eq("id", assignment.person_id).maybeSingle();
  if (personError) throw new Error("The fund signatory could not be checked.");
  if (!person || person.merged_into_person_id) return null;
  const email = String(person.email ?? "").trim().toLowerCase();
  if (!email) return null;
  const legalName = [person.legal_first_name, person.legal_middle_name, person.legal_last_name].filter(Boolean).join(" ").trim();
  const preferredName = [person.preferred_name, person.legal_last_name].filter(Boolean).join(" ").trim();
  return {
    userId: person.user_id ?? null,
    personId: String(person.id),
    email,
    name: legalName || preferredName || email,
    primaryFallback: true,
  };
}

/** An explicit document choice wins; only a blank choice falls back to the primary Person. */
export async function resolveDocumentFundCountersigner(
  offeringId: string,
  countersignerUserId: string | null | undefined,
): Promise<DocumentFundCountersigner | null> {
  if (!countersignerUserId) return primaryFundCountersigner(offeringId);
  const resolved = await resolveFundCountersigner(offeringId, countersignerUserId);
  return resolved ? { ...resolved, userId: countersignerUserId, personId: null, primaryFallback: false } : null;
}

/** Recheck current exact-fund authority before a countersign reminder is sent. */
export async function isCurrentFundCountersigner(
  offeringId: string,
  input: { userId?: string | null; email: string },
): Promise<boolean> {
  if (input.userId) return isFundSignerUser(offeringId, input.userId);
  const primary = await primaryFundCountersigner(offeringId);
  return primary?.email === input.email.trim().toLowerCase();
}
