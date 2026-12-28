import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { emailConnects, literalEmailPattern } from "@/lib/account-connect-model";
import { portalAllowed, portalConnectionMode } from "@/lib/portal-access-model";

import { requireSupabaseAuth, requireSupabaseAuthUnverified } from "@/lib/require-auth";

const emailSchema = z.object({ email: z.string().trim().email().max(255), next: z.string().max(200).nullish() });

/**
 * Public check used before an account is created: is this email address one the
 * fund team actually invited (or already gave access to)?
 * Returns a boolean only - never any fund or investor detail.
 */
export const checkInviteEligibility = createServerFn({ method: "POST" })
  .validator((data: unknown) => emailSchema.parse(data))
  .handler(async ({ data }) => {
    const email = data.email.toLowerCase();
    const pattern = literalEmailPattern(email);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // The fund team's own staff always keep access.
    if (email.split("@")[1] === "harmonious.co") return { eligible: true };

    const { data: invite } = await supabaseAdmin
      .from("fund_invitations")
      .select("id, email, status, expires_at")
      .ilike("email", pattern)
      .limit(5);

    const hasInvite = (invite ?? []).some(
      (row: any) => emailConnects(row.email, { email, verified: true }) && (
        row.status === "accepted" ||
        (row.status === "pending" && (!row.expires_at || new Date(row.expires_at) > new Date()))),
    );
    if (hasInvite) return { eligible: true };

    // Listed on a fund team, given fund team access, as a client contact, or invited to a client: a login with this
    // email connects to those entries automatically (connect_listed_entries), so no separate
    // fund invitation is needed. Exact match only; ilike alone treats "_" as a wildcard.
    const exact = (rows: any[] | null, col = "email") => (rows ?? []).some((r) => String(r[col] ?? "").trim().toLowerCase() === email);
    // Already connected to a login under another address: creating a second account would split
    // their records. Staff correct the email on View account instead.
    const { data: linkedPeople } = await supabaseAdmin
      .from("persons").select("email, user_id, merged_into_person_id").ilike("email", pattern).not("user_id", "is", null).limit(5);
    const linkedIds = (linkedPeople ?? []).filter((r: any) => !r.merged_into_person_id && String(r.email).trim().toLowerCase() === email).map((r: any) => r.user_id);
    if (linkedIds.length) {
      const { data: logins } = await supabaseAdmin.from("profiles").select("email").in("user_id", linkedIds);
      if ((logins ?? []).some((l: any) => String(l.email ?? "").trim().toLowerCase() !== email)) return { eligible: false, reason: "different_login" as const };
    }
    const [team, contacts, clientInv, grants] = await Promise.all([
      supabaseAdmin.from("fund_team_members").select("email").ilike("email", pattern).is("removed_at", null).limit(5),
      supabaseAdmin.from("client_contacts").select("email").ilike("email", pattern).eq("status", "active").is("invite_cancelled_at", null).limit(5),
      supabaseAdmin.from("client_invitations").select("email, expires_at").ilike("email", pattern).eq("status", "pending").limit(5),
      (supabaseAdmin as any).from("fund_team_grants").select("grantee_email").ilike("grantee_email", pattern).eq("status", "active").limit(5),
    ]);
    if (exact(team.data as any[]) || exact(contacts.data as any[]) || exact(grants.data as any[], "grantee_email")) return { eligible: true };
    if ((clientInv.data ?? []).some((r: any) => String(r.email).toLowerCase() === email && (!r.expires_at || new Date(r.expires_at) > new Date()))) return { eligible: true };

    // Paperwork helpers and view-only contacts create their own accounts; this grants no investor or manager role.
    const { liveParticipantInvitations, liveSignerOrControlPersonEntry } = await import("@/lib/onboarding-participants.server");
    if ((await liveParticipantInvitations(email)).length > 0) return { eligible: true };
    if (await liveSignerOrControlPersonEntry(email)) return { eligible: true };

    // Recorded by the fund team as an investor on a live investment: the notices they receive point
    // here, so they may set up an account. Linking still needs the confirmed address (claimPreparedRecords).
    const { data: prepared } = await supabaseAdmin
      .from("persons").select("id, email, user_id, merged_into_person_id").ilike("email", pattern).is("user_id", null).is("merged_into_person_id", null).limit(5);
    const preparedRows = ((prepared ?? []) as any[]).map((r) => ({ id: String(r.id), email: r.email as string | null, userId: r.user_id as string | null, merged: Boolean(r.merged_into_person_id) }));
    if (preparedRows.length) {
      const { data: liveOnbs } = await supabaseAdmin.from("investor_onboardings").select("person_id").in("person_id", preparedRows.map((r) => r.id)).is("removed_at", null).is("merged_into_onboarding_id", null).not("stage", "in", "(declined,cancelled)").limit(20);
      const { preparedInvestorMaySignUp } = await import("@/lib/investor-record-model");
      if (preparedInvestorMaySignUp(email, preparedRows, ((liveOnbs ?? []) as any[]).map((o) => String(o.person_id)))) return { eligible: true };
    }

    // Someone who already has a profile with access (added manually by an admin).
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("user_id, email")
      .ilike("email", pattern)
      .maybeSingle();
    if (profile?.user_id && emailConnects(profile.email, { email, verified: true })) {
      const [{ data: roles }, { data: access }] = await Promise.all([
        supabaseAdmin.from("user_roles").select("role").eq("user_id", profile.user_id),
        supabaseAdmin
          .from("investor_fund_access")
          .select("id")
          .eq("user_id", profile.user_id)
          .limit(1),
      ]);
      if ((roles ?? []).length > 0 || (access ?? []).length > 0) return { eligible: true };
    }

    // Arrived from a fund's own onboarding link: that link is how the fund admits new
    // investors, so no prior listing is needed. The link is re-checked here and again at start.
    const { fundLinkTokenFromPath } = await import("@/lib/fund-onboarding-link");
    const linkToken = fundLinkTokenFromPath(data.next);
    if (linkToken) {
      const { getRequestHeader } = await import("@tanstack/react-start/server");
      const ip = getRequestHeader("cf-connecting-ip") ?? getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`fund-link:${ip}`));
      const callerHash = Array.from(new Uint8Array(buf)).map((x) => x.toString(16).padStart(2, "0")).join("");
      const { fundLinkAllowsSignup } = await import("@/lib/fund-onboarding-link.server");
      if (await fundLinkAllowsSignup(linkToken, callerHash)) return { eligible: true };
    }

    return { eligible: false, reason: "no_invitation" as const };
  });

export interface PortalAccess {
  allowed: boolean;
  email: string | null;
  roles: string[];
  /** True when the fund team invited this person but access has not been granted yet. */
  pending_invite: boolean;
  /** Investment just connected on sign-in; the portal opens it. */
  openOnboardingId?: string | null;
}

/**
 * Signed-in gate for the portal. Claims any invitation matching the signed-in
 * email, then reports whether this person is allowed inside.
 */
export const getPortalAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuthUnverified])
  .handler(async ({ context }): Promise<PortalAccess> => {
    const { supabase, userId, claims } = context;
    const email = String((claims as any)?.email ?? "").toLowerCase() || null;

    const { data: roleRows } = await supabase.from("user_roles").select("role").eq("user_id", userId);
    let roles = ((roleRows ?? []) as any[]).map((r) => r.role as string);

    let openOnboardingId: string | null = null;
    if (email) {
      // Accept waiting invitations and connect records. Manager-only accounts
      // skip the repeated investor-record scan; server permissions stay unchanged.
      const { connectAccount } = await import("@/lib/account-connect.server");
      try {
        const r = await connectAccount(userId, { investorRecords: portalConnectionMode(roles) === "full" });
        // Only steer into an investment when the account had no access before.
        if (roles.length === 0) openOnboardingId = r.openOnboardingId;
        if (r.invitationsAccepted || r.recordsLinked) {
          const { data: refreshed } = await supabase.from("user_roles").select("role").eq("user_id", userId);
          roles = ((refreshed ?? []) as any[]).map((x) => x.role as string);
        }
      } catch (e) {
        console.error("[portal-access] account connection failed", (e as Error).message);
      }
    }

    if (roles.length > 0 || openOnboardingId) {
      return { allowed: true, email, roles, pending_invite: false, openOnboardingId };
    }

    // No role: allowed with exact relationship rows only: fund access, an application,
    // an active client membership, a linked fund Team entry or a live team-access grant.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const [{ data: access }, { data: apps }, { data: members }, { data: team }, { data: grants }, { data: fundContacts }] = await Promise.all([
      supabase.from("investor_fund_access").select("id").eq("user_id", userId).limit(1),
      supabase.from("investor_applications").select("id").eq("user_id", userId).limit(1),
      db.from("client_users").select("id").eq("user_id", userId).is("revoked_at", null).limit(1),
      db.from("fund_team_members").select("id").eq("user_id", userId).is("removed_at", null).limit(1),
      db.from("fund_team_grants").select("id").eq("grantee_user_id", userId).eq("status", "active").limit(1),
      db.from("client_contacts").select("id").eq("user_id", userId).eq("status", "active").is("deactivated_at", null).not("added_for_offering_id", "is", null).limit(1),
    ]);
    const { liveParticipantInvitations, liveSignerOrControlPersonEntry } = await import("@/lib/onboarding-participants.server");
    const participants = email ? await liveParticipantInvitations(email) : [];
    const controlOrSigner = email ? await liveSignerOrControlPersonEntry(email) : false;
    const allowed = portalAllowed({
      roles, fundAccessRows: (access ?? []).length, applications: (apps ?? []).length,
      clientMemberships: (members ?? []).length, fundTeamEntries: (team ?? []).length + (fundContacts ?? []).length, sharedFundGrants: (grants ?? []).length,
      participantAssignments: participants.length,
      controlOrSignerAssignments: controlOrSigner ? 1 : 0,
    });

    return { allowed, email, roles, pending_invite: false };
  });
