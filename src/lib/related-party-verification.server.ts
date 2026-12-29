/**
 * Server-only verification sync and re-invite actions for owners, control
 * persons and signers on an investor's profile.
 *
 * Authority: Harmonious staff or that exact fund's managers (assertOnboardingAccess).
 * Never merges People or grants login/account access.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertOnboardingAccess, reconcileAfter } from "@/lib/investor-onboarding.server";
import { literalEmailPattern } from "@/lib/account-connect-model";
import { OWNER_RESEND_DAILY_LIMIT } from "@/lib/entity-owners";
import { pickUniqueVerifiedMatch, relatedRoleEmailText, sessionMatchesRelatedPerson } from "@/lib/related-party-verification";

const db = () => supabaseAdmin as any;
function fail(m: string): never { throw new Error(m); }

async function loadRelatedContext(userId: string, onboardingId: string, relationshipId: string) {
  const access = await assertOnboardingAccess(userId, onboardingId);
  if (access.role === "investor") fail("Only Harmonious or this fund's managers can do this.");
  const { row } = access;
  if (row.removed_at) fail("This investor has been removed from the fund.");
  if (!row.investment_profile_id) fail("This investment has no investor profile yet.");

  const { data: rel } = await db().from("investment_profile_relationships")
    .select("id, profile_id, person_id, role, verification_status, status")
    .eq("id", relationshipId).eq("profile_id", row.investment_profile_id).neq("status", "removed").maybeSingle();
  if (!rel?.person_id) fail("That person isn't listed on this investment.");

  const { data: person } = await db().from("persons").select("*").eq("id", rel.person_id).maybeSingle();
  if (!person || person.merged_into_person_id) fail("That person's record could not be found.");

  return { access, row, rel, person };
}

async function findSessionForPerson(personId: string, userId: string | null): Promise<{ sessionId: string | null; fallbackDob: string | null; loginUserId: string | null; accountApproved: boolean }> {
  // 1. Direct verification link sent to this person
  const { data: reqs } = await db().from("person_kyc_requests")
    .select("session_id").eq("person_id", personId).eq("mode", "link").not("session_id", "is", null)
    .order("created_at", { ascending: false }).limit(1);
  const reqSession = ((reqs ?? []) as any[])[0]?.session_id as string | null | undefined;

  // 2. Approved account identity check for this person or their login
  const ors = [userId ? `user_id.eq.${userId}` : null, `person_id.eq.${personId}`].filter(Boolean);
  const { data: checks } = ors.length
    ? await db().from("account_identity_checks")
      .select("session_id, user_id, status, review_details")
      .or(ors.join(",")).eq("status", "approved")
      .order("updated_at", { ascending: false }).limit(1)
    : { data: [] };
  const chk = ((checks ?? []) as any[])[0] ?? null;
  const chkSession = (chk?.session_id ?? null) as string | null;
  const fallbackDob = (chk?.review_details?.idDocument?.dateOfBirth ?? null) as string | null;
  if (chkSession) return { sessionId: chkSession, fallbackDob, loginUserId: chk?.user_id ?? userId, accountApproved: true };
  if (reqSession) return { sessionId: reqSession, fallbackDob, loginUserId: userId, accountApproved: Boolean(chk) };

  // 3. Linked onboarding verification session for this person
  const obOrs = [`person_id.eq.${personId}`, userId ? `investor_user_id.eq.${userId}` : null].filter(Boolean);
  const { data: obs } = await db().from("investor_onboardings")
    .select("questionnaire_didit_session_id").or(obOrs.join(","))
    .not("questionnaire_didit_session_id", "is", null)
    .order("updated_at", { ascending: false }).limit(1);
  const obSession = ((obs ?? []) as any[])[0]?.questionnaire_didit_session_id as string | null | undefined;
  return { sessionId: obSession ?? null, fallbackDob, loginUserId: userId, accountApproved: Boolean(chk) };
}

async function syncRelationshipVerificationFlag(relId: string, personId: string) {
  const { data: after } = await db().from("persons").select("kyc_status, aml_status").eq("id", personId).maybeSingle();
  if (after?.kyc_status === "approved" && after?.aml_status === "approved") {
    await db().from("investment_profile_relationships")
      .update({ verification_status: "approved" })
      .eq("id", relId).neq("verification_status", "approved");
  }
  return { kyc: (after?.kyc_status ?? null) as string | null, aml: (after?.aml_status ?? null) as string | null };
}

/**
 * Pulls an existing completed identity verification result onto this related
 * person's record without merging or overwriting accounts.
 */
export async function syncRelatedPartyVerification(
  userId: string,
  input: { onboardingId: string; relationshipId: string; sessionId?: string | null | undefined },
): Promise<{ applied: boolean; kyc: string | null; aml: string | null; message: string }> {
  const { row, rel, person } = await loadRelatedContext(userId, input.onboardingId, input.relationshipId);
  const { applyApprovedAccountCheck } = await import("@/lib/didit-auto-apply.server");
  const { applyPersonKycLinkSession } = await import("@/lib/person-kyc-link.server");
  const { fetchDiditSessionDecision } = await import("@/lib/didit.server");

  const applyVerifiedSession = async (sessionId: string, opts: { requireMatch?: boolean; loginUserId?: string | null; fallbackDateOfBirth?: string | null } = {}) => {
    const decision: any = await fetchDiditSessionDecision(sessionId);
    if (!decision) fail("That verification session could not be loaded right now. Try again in a moment.");
    if (opts.requireMatch && !sessionMatchesRelatedPerson(decision, person)) {
      fail("That verification session does not match this person's email or date of birth, so nothing was synced.");
    }
    await applyPersonKycLinkSession(sessionId);
    if (String(decision.status ?? "").toLowerCase() !== "approved") {
      const st = await syncRelationshipVerificationFlag(rel.id, person.id);
      await reconcileAfter([row.id], { actorUserId: userId, trigger: "related_party_verification_synced" });
      return { applied: false, ...st, message: `Latest verification status is ${String(decision.status ?? "pending").toLowerCase()}, not approved yet.` };
    }
    await applyApprovedAccountCheck(person.id, sessionId, userId, {
      loginUserId: opts.loginUserId ?? null,
      fallbackDateOfBirth: opts.fallbackDateOfBirth ?? null,
    });
    const st = await syncRelationshipVerificationFlag(rel.id, person.id);
    await reconcileAfter([row.id], { actorUserId: userId, trigger: "related_party_verification_synced" });
    return { applied: true, ...st, message: "Verification result synced." };
  };

  // Explicit session reference provided
  if (input.sessionId?.trim()) {
    return applyVerifiedSession(input.sessionId.trim(), { requireMatch: true });
  }

  // Already fully verified on the person record: ensure relationship status and readiness are in step
  if (person.kyc_status === "approved" && person.aml_status === "approved") {
    const st = await syncRelationshipVerificationFlag(rel.id, person.id);
    await reconcileAfter([row.id], { actorUserId: userId, trigger: "related_party_verification_synced" });
    return { applied: true, ...st, message: "Verification is already complete and synced." };
  }

  // 1. Check sessions directly on this person record or their linked login
  const direct = await findSessionForPerson(person.id, person.user_id ?? null);
  if (direct.sessionId) {
    return applyVerifiedSession(direct.sessionId, {
      requireMatch: false,
      loginUserId: direct.loginUserId,
      fallbackDateOfBirth: direct.fallbackDob,
    });
  }
  if (direct.accountApproved && person.kyc_status !== "approved") {
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { kyc_status: "approved", kyc_verified_at: now, identity_verified_at: now, updated_at: now };
    if (!person.date_of_birth && direct.fallbackDob && /^\d{4}-\d{2}-\d{2}$/.test(direct.fallbackDob.slice(0, 10))) {
      patch["date_of_birth"] = direct.fallbackDob.slice(0, 10);
    }
    await db().from("persons").update(patch).eq("id", person.id);
    await db().from("investor_record_changes").insert({
      offering_id: row.offering_id, onboarding_id: row.id, subject_table: "persons", subject_id: person.id,
      field: "kyc_status", old_value: person.kyc_status ?? null, new_value: "approved",
      source: "identity_check_staff", actor_user_id: userId, manager_visible: true,
    });
    const st = await syncRelationshipVerificationFlag(rel.id, person.id);
    await reconcileAfter([row.id], { actorUserId: userId, trigger: "related_party_verification_synced" });
    return { applied: true, ...st, message: "Verification result synced." };
  }

  // 2. Unclaimed related person: look for one unambiguous verified record with the exact same email and name.
  // Never merges records, never sets user_id, never reveals candidate details.
  if (person.email?.trim()) {
    const { data: sameEmail } = await db().from("persons")
      .select("id, user_id, email, legal_first_name, legal_last_name, date_of_birth, citizenship_country, kyc_status, kyc_verified_at, identity_verified_at, aml_status, aml_screened_at")
      .neq("id", person.id).is("merged_into_person_id", null)
      .ilike("email", literalEmailPattern(person.email)).limit(10);
    const rows = (sameEmail ?? []) as any[];
    if (rows.length) {
      const candIds = rows.map((r) => r.id);
      const candUsers = rows.map((r) => r.user_id).filter(Boolean);
      const ors = [`person_id.in.(${candIds.join(",")})`, candUsers.length ? `user_id.in.(${candUsers.join(",")})` : null].filter(Boolean);
      const { data: approvedChecks } = await db().from("account_identity_checks")
        .select("person_id, user_id, session_id, review_details")
        .or(ors.join(",")).eq("status", "approved").order("updated_at", { ascending: false }).limit(20);
      const checkList = (approvedChecks ?? []) as any[];
      const enriched = rows.map((r) => ({
        ...r,
        hasApprovedAccountCheck: checkList.some((c) => c.person_id === r.id || (r.user_id && c.user_id === r.user_id)),
      }));
      const { match, conflict } = pickUniqueVerifiedMatch(person, enriched);
      if (conflict) {
        fail("More than one record matches this email, or the saved details do not match. Ask Harmonious to review the match first.");
      }
      if (match) {
        const matchedSession = await findSessionForPerson(match.id, match.user_id ?? null);
        if (matchedSession.sessionId) {
          return applyVerifiedSession(matchedSession.sessionId, {
            requireMatch: true,
            loginUserId: null,
            fallbackDateOfBirth: matchedSession.fallbackDob,
          });
        }
        // Verified without a provider session id (e.g. approved manual/prior check): copy only verified statuses and blank DOB/citizenship.
        const now = new Date().toISOString();
        const update: Record<string, unknown> = {};
        const changes: Array<{ field: string; from: unknown; to: unknown }> = [];
        if (person.kyc_status !== "approved" && (match.kyc_status === "approved" || match.hasApprovedAccountCheck)) {
          update["kyc_status"] = "approved";
          update["kyc_verified_at"] = match.kyc_verified_at ?? now;
          update["identity_verified_at"] = match.identity_verified_at ?? now;
          changes.push({ field: "kyc_status", from: person.kyc_status ?? null, to: "approved" });
        }
        if (person.aml_status !== "approved" && match.aml_status === "approved") {
          update["aml_status"] = "approved";
          update["aml_screened_at"] = match.aml_screened_at ?? now;
          changes.push({ field: "aml_status", from: person.aml_status ?? null, to: "approved" });
        }
        if (!person.date_of_birth && match.date_of_birth) {
          update["date_of_birth"] = match.date_of_birth;
          changes.push({ field: "date_of_birth", from: null, to: match.date_of_birth });
        }
        if (!person.citizenship_country && match.citizenship_country) {
          update["citizenship_country"] = match.citizenship_country;
          changes.push({ field: "citizenship_country", from: null, to: match.citizenship_country });
        }
        if (Object.keys(update).length) {
          update["updated_at"] = now;
          const { error } = await db().from("persons").update(update).eq("id", person.id);
          if (error) fail(error.message);
          await db().from("investor_record_changes").insert(changes.map((c) => ({
            offering_id: row.offering_id, onboarding_id: row.id, subject_table: "persons", subject_id: person.id,
            field: c.field, old_value: c.from, new_value: c.to, source: "identity_check_staff",
            actor_user_id: userId, manager_visible: c.field !== "date_of_birth",
          })));
          await db().from("person_onboarding_events").insert({
            person_id: person.id, from_state: person.onboarding_state ?? null, to_state: person.onboarding_state ?? "kyc_pending",
            actor_kind: "staff", actor_user_id: userId,
            reason: "Completed verification result synced from matching verified record",
            detail: { fields: changes.map((c) => c.field), source_person_id: match.id },
          });
        }
        const st = await syncRelationshipVerificationFlag(rel.id, person.id);
        await reconcileAfter([row.id], { actorUserId: userId, trigger: "related_party_verification_synced" });
        return { applied: true, ...st, message: "Verification result synced." };
      }
    }
  }

  return fail("No completed verification result was found for this person yet. Use Re-invite to send them an identity check link.");
}

/**
 * Sends a fresh identity verification email to an owner, control person or
 * signer who has not completed identity verification yet.
 */
export async function reinviteRelatedParty(
  userId: string,
  input: { onboardingId: string; relationshipId: string },
): Promise<{ emailed: boolean; email: string }> {
  const { row, rel, person } = await loadRelatedContext(userId, input.onboardingId, input.relationshipId);
  if (person.kyc_status === "approved" || rel.verification_status === "approved") {
    fail("This person's identity is already verified.");
  }
  if (!person.email?.trim()) {
    fail("Add an email address for this person before sending an invitation.");
  }
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db().from("person_kyc_requests")
    .select("id", { count: "exact", head: true })
    .eq("person_id", person.id).eq("mode", "link").gte("created_at", since);
  if ((count ?? 0) >= OWNER_RESEND_DAILY_LIMIT) {
    fail("This person has already been sent an identity check invitation several times today. Try again tomorrow.");
  }
  const [{ data: prof }, { data: fund }] = await Promise.all([
    db().from("investment_profiles").select("legal_name, display_label").eq("id", row.investment_profile_id).maybeSingle(),
    db().from("offerings").select("name").eq("id", row.offering_id).maybeSingle(),
  ]);
  const { sendPersonKycLink } = await import("@/lib/person-kyc-link.server");
  const res = await sendPersonKycLink(person, userId, {
    relatedTo: {
      companyName: String(prof?.legal_name ?? prof?.display_label ?? "An investing entity"),
      fundName: (fund?.name ?? null) as string | null,
      roleLabel: relatedRoleEmailText(String(rel.role ?? "")),
    },
  });
  if (!res.emailed) fail("The invitation email could not be sent right now. Please try again in a few minutes.");
  await db().from("investor_onboarding_events").insert({
    onboarding_id: row.id, offering_id: row.offering_id, event: "related_party_kyc_reinvited",
    actor_user_id: userId, detail: { relationshipId: rel.id, personId: person.id, role: rel.role },
  });
  return { emailed: true, email: String(person.email) };
}