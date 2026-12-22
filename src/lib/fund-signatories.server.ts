/**
 * Fund Signatories: one or more canonical Persons authorized to sign for a
 * Fund, chosen from people already on the Client account (contacts) or the
 * Fund's managers, or added as a new Client contact. New people go through
 * Person Resolution; possible matches stop for review, never silent reuse.
 * The primary signatory is mirrored to offerings.fund_signatory_person_id,
 * which document signing already reads. Staff only; rows are soft-removed.
 */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { setupActor, forbid } from "@/lib/fund-setup.server";
import { resolvePersonServer, withPersonCreationLock } from "@/lib/person-resolution.server";
import { planContactSave } from "@/lib/client-contacts-model";
import { managesExactFund } from "@/lib/fund-manager-responsibility";

const db = () => supabaseAdmin as any;
const legalOf = (p: any) => [p?.legal_first_name, p?.legal_middle_name, p?.legal_last_name].filter(Boolean).join(" ");
/** Shows the name someone goes by (e.g. a middle name), keeping the legal name visible. */
const nameOf = (p: any) => (p?.preferred_name ? `${p.preferred_name} ${p.legal_last_name ?? ""}`.trim() : [p?.legal_first_name, p?.legal_last_name].filter(Boolean).join(" ")) || "Unnamed person";
const split = (n: string) => {
  const t = n.trim().replace(/\s+/g, " ");
  const i = t.indexOf(" ");
  return i < 0 ? { first: t, last: "" } : { first: t.slice(0, i), last: t.slice(i + 1) };
};

async function staffFor(userId: string, offeringId: string) {
  const actor = await setupActor(userId);
  if (!actor.isStaff && !actor.offeringIds.includes(offeringId)) forbid("you do not manage that fund.");
  return actor;
}

async function audit(offeringId: string, userId: string, event: string, summary: string, changes: unknown) {
  await db().from("offering_audit_events").insert({ offering_id: offeringId, event_type: event, summary, changes, actor_id: userId }).then(() => null, () => null);
}

async function syncPrimary(offeringId: string) {
  const { data: p } = await db().from("fund_signatories").select("person_id, title, capacity")
    .eq("offering_id", offeringId).eq("status", "active").eq("is_primary", true).maybeSingle();
  await db().from("offerings").update({
    fund_signatory_person_id: p?.person_id ?? null, signatory_title: p?.title ?? null, signatory_capacity: p?.capacity ?? null,
    updated_at: new Date().toISOString(),
  }).eq("id", offeringId);
}

export type KycState = "verified" | "in_progress" | "none";

/** Identity-check state per Person: an approved investment KYC, an approved account check,
 *  or a Didit session linked by an append-only confirm_match decision. Read-only. */
async function kycFor(personIds: string[]): Promise<Map<string, KycState>> {
  const out = new Map<string, KycState>();
  if (!personIds.length) return out;
  const [{ data: kyc }, { data: links }, { data: people }] = await Promise.all([
    db().from("kyc_verifications").select("person_id, status").in("person_id", personIds),
    db().from("source_reconciliation_decisions").select("proposed_person_id, source_ref").eq("source", "didit").eq("decision", "confirm_match").in("proposed_person_id", personIds),
    db().from("persons").select("id, user_id").in("id", personIds),
  ]);
  const bump = (id: string, s: KycState) => { const c = out.get(id); if (c !== "verified") out.set(id, s === "verified" ? s : c ?? s); };
  for (const k of (kyc ?? []) as any[]) bump(k.person_id, k.status === "approved" ? "verified" : "in_progress");
  const sessions = ((links ?? []) as any[]).map((l) => l.source_ref).filter(Boolean);
  if (sessions.length) {
    const { data: ev } = await db().from("didit_webhook_events").select("session_id, status").in("session_id", sessions);
    const approved = new Set(((ev ?? []) as any[]).filter((e) => String(e.status ?? "").toLowerCase() === "approved").map((e) => e.session_id));
    for (const l of (links ?? []) as any[]) bump(l.proposed_person_id, approved.has(l.source_ref) ? "verified" : "in_progress");
  }
  const uids = ((people ?? []) as any[]).filter((p) => p.user_id);
  if (uids.length) {
    const { data: checks } = await db().from("account_identity_checks").select("user_id, status").in("user_id", uids.map((p) => p.user_id));
    for (const p of uids) {
      const c = ((checks ?? []) as any[]).filter((x) => x.user_id === p.user_id);
      if (c.some((x) => x.status === "approved")) bump(p.id, "verified");
      else if (c.length) bump(p.id, "in_progress");
    }
  }
  return out;
}

/** People already on the Fund's Client or the Fund, with identity-check state, for click-to-choose pickers. */
export async function listFundPeople(userId: string, offeringId: string) {
  await staffFor(userId, offeringId);
  const { data: o } = await db().from("offerings").select("client_id").eq("id", offeringId).maybeSingle();
  const [{ data: contacts }, { data: managers }] = await Promise.all([
    o?.client_id ? db().from("client_contacts").select("id, full_name, email, title, person_id, user_id, invited_at").eq("client_id", o.client_id).eq("status", "active").is("deactivated_at", null).order("full_name") : { data: [] },
    db().from("fund_managers").select("user_id").eq("offering_id", offeringId),
  ]);
  const managerIds = ((managers ?? []) as any[]).map((m) => m.user_id);
  const { data: managerPeople } = managerIds.length ? await db().from("persons").select("id, user_id, legal_first_name, legal_last_name, preferred_name, email").in("user_id", managerIds) : { data: [] };
  const cPersons = ((contacts ?? []) as any[]).map((c) => c.person_id).filter(Boolean);
  const kyc = await kycFor([...new Set([...cPersons, ...((managerPeople ?? []) as any[]).map((p) => p.id)])]);
  const seen = new Set<string>();
  const people: { key: string; personId: string | null; name: string; email: string | null; title: string | null; source: string; kyc: KycState; hasAccount: boolean; invited: boolean }[] = [];
  for (const c of (contacts ?? []) as any[]) {
    if (c.person_id) seen.add(c.person_id);
    people.push({ key: `contact:${c.id}`, personId: c.person_id ?? null, name: c.full_name, email: c.email ?? null, title: c.title ?? null, source: "Client contact", kyc: (c.person_id && kyc.get(c.person_id)) || "none", hasAccount: Boolean(c.user_id), invited: Boolean(c.invited_at) });
  }
  for (const p of (managerPeople ?? []) as any[]) {
    if (seen.has(p.id)) continue;
    people.push({ key: `person:${p.id}`, personId: p.id, name: nameOf(p), email: p.email ?? null, title: null, source: "Fund manager", kyc: kyc.get(p.id) ?? "none", hasAccount: true, invited: true });
  }
  return { hasClient: Boolean(o?.client_id), people };
}

/** Sends the Harmonious sign-in invitation to a Client contact. On first sign-in the platform
 *  requires their own identity check (Didit) before anything else. Staff only; logged. */
async function sendContactInvite(userId: string, contactId: string) {
  const { data: c } = await db().from("client_contacts").select("*").eq("id", contactId).maybeSingle();
  if (!c) throw new Error("Contact not found.");
  if (!c.email) throw new Error("Add an email address before sending the invitation.");
  const { data: client } = await db().from("clients").select("name").eq("id", c.client_id).maybeSingle();
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const day = new Date().toISOString().slice(0, 10);
  await sendTemplateEmail("client-admin-alert", String(c.email).toLowerCase(), {
    templateData: {
      contactName: c.full_name,
      headline: `You're invited to ${client?.name ?? "a Harmonious client"} on Harmonious`,
      intro: `${client?.name ?? "A Harmonious client"} added you on Harmonious. When you sign in you'll complete a short identity check and your onboarding.`,
      actionLabel: "Sign in to Harmonious",
      actionUrl: "https://app.harmonious.co/auth",
      footnote: "Sign in or create an account with this email address.",
    },
    idempotencyKey: `client-contact-invite-${c.id}-${day}`,
  });
  await db().from("client_contacts").update({ invited_at: new Date().toISOString(), invite_count: (c.invite_count ?? 0) + 1, last_invited_by: userId, invite_cancelled_at: null }).eq("id", c.id);
  await db().from("client_contact_events").insert({ contact_id: c.id, client_id: c.client_id, actor_id: userId, event_kind: c.invited_at ? "invite_resent" : "invited", detail: { email: c.email, via: "fund_setup" } });
}

/** Find or add a Client contact by email for this Fund, then send the identity-check + onboarding invitation. */
export async function inviteFundPerson(userId: string, input: { offeringId: string; contactKey?: string | null | undefined; fullName?: string | null | undefined; email?: string | null | undefined }) {
  // Staff or this fund's managers (client self-service). Contacts stay scoped to the fund's own client; identity checks are unchanged.
  await staffFor(userId, input.offeringId);
  const { data: o } = await db().from("offerings").select("client_id").eq("id", input.offeringId).maybeSingle();
  if (!o?.client_id) throw new Error("Link this Fund to a Client before inviting people.");
  let contactId = input.contactKey?.startsWith("contact:") ? input.contactKey.slice(8) : null;
  if (contactId) {
    const { data: c } = await db().from("client_contacts").select("client_id").eq("id", contactId).maybeSingle();
    if (c?.client_id !== o.client_id) throw new Error("That contact is not on this Fund's Client.");
  } else {
    const email = input.email?.trim().toLowerCase();
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid email to send the invitation.");
    const { data: ex } = await db().from("client_contacts").select("id").eq("client_id", o.client_id).ilike("email", email).eq("status", "active").limit(1).maybeSingle();
    if (ex) contactId = ex.id;
    else {
      const { data: c, error } = await db().from("client_contacts").insert({ client_id: o.client_id, full_name: (input.fullName ?? email).trim(), email, status: "active", created_by: userId, added_for_offering_id: input.offeringId }).select("id").single();
      if (error || !c) throw new Error(error?.message ?? "Could not add that contact.");
      contactId = c.id;
    }
  }
  await sendContactInvite(userId, contactId!);
  await audit(input.offeringId, userId, "fund_person_invited", "Identity check and onboarding invitation sent", { contactId });
  return { ok: true };
}

export async function listFundSignatories(userId: string, offeringId: string) {
  const actor = await staffFor(userId, offeringId);
  const { data: o } = await db().from("offerings").select("client_id").eq("id", offeringId).maybeSingle();
  const [{ data: rows }, { data: contacts }, { data: managers }, { data: teamRows }] = await Promise.all([
    db().from("fund_signatories").select("*").eq("offering_id", offeringId).eq("status", "active").order("added_at"),
    o?.client_id
      ? db().from("client_contacts").select("id, full_name, email, title, person_id, user_id").eq("client_id", o.client_id).eq("status", "active").is("deactivated_at", null).order("full_name")
      : { data: [] },
    db().from("fund_managers").select("user_id").eq("offering_id", offeringId),
    db().from("fund_team_members").select("id, full_name, email, user_id, team_role, permissions").eq("offering_id", offeringId).is("removed_at", null),
  ]);
  const team = ((teamRows ?? []) as any[]);
  const teamPeople = await teamPersons(team);
  const personIds = [...new Set(((rows ?? []) as any[]).map((r) => r.person_id))];
  const managerIds = ((managers ?? []) as any[]).map((m) => m.user_id);
  const [{ data: people }, { data: managerPeople }] = await Promise.all([
    personIds.length ? db().from("persons").select("id, legal_first_name, legal_middle_name, legal_last_name, preferred_name, email").in("id", personIds) : { data: [] },
    managerIds.length ? db().from("persons").select("id, legal_first_name, legal_middle_name, legal_last_name, preferred_name, email").in("user_id", managerIds) : { data: [] },
  ]);
  const pMap = new Map(((people ?? []) as any[]).map((p) => [p.id, p]));
  const contactPersons = ((contacts ?? []) as any[]).map((c) => c.person_id).filter(Boolean);
  const kyc = await kycFor([...new Set([...personIds, ...contactPersons, ...((managerPeople ?? []) as any[]).map((p) => p.id), ...[...teamPeople.values()].filter(Boolean) as string[]])]);
  const taken = new Set(personIds);
  const candidates = [
    ...((contacts ?? []) as any[]).filter((c) => !c.person_id || !taken.has(c.person_id))
      .map((c) => ({ key: `contact:${c.id}`, name: c.full_name as string, detail: [c.title, c.email].filter(Boolean).join(" · ") || "Client contact", source: "Client contact", email: (c.email ?? null) as string | null, kyc: ((c.person_id && kyc.get(c.person_id)) || "none") as KycState, hasAccount: Boolean(c.user_id) })),
    ...((managerPeople ?? []) as any[]).filter((p) => !taken.has(p.id))
      .map((p) => ({ key: `person:${p.id}`, name: nameOf(p), detail: p.email ?? "Fund manager", source: "Fund manager", email: (p.email ?? null) as string | null, kyc: (kyc.get(p.id) ?? "none") as KycState, hasAccount: true })),
  ];
  // Fund team members, unless the same person or email is already listed or signing.
  const seenPersons = new Set<string>([...taken, ...contactPersons, ...((managerPeople ?? []) as any[]).map((p) => p.id)]);
  const seenEmails = new Set(candidates.map((c) => c.email?.toLowerCase()).filter(Boolean) as string[]);
  for (const m of team) {
    const pid = teamPeople.get(m.id) ?? null;
    const em = m.email ? String(m.email).toLowerCase() : null;
    if ((pid && seenPersons.has(pid)) || (em && seenEmails.has(em))) continue;
    if (pid) seenPersons.add(pid); if (em) seenEmails.add(em);
    candidates.push({ key: `team:${m.id}`, name: m.full_name as string, detail: m.email ?? "Fund team", source: "Fund team", email: em, kyc: ((pid && kyc.get(pid)) || "none") as KycState, hasAccount: Boolean(m.user_id) });
  }
  return {
    canEdit: managesExactFund(actor, offeringId),
    canEditPerson: actor.isStaff,
    hasClient: Boolean(o?.client_id),
    signatories: ((rows ?? []) as any[]).map((r) => ({
      id: r.id as string, personId: r.person_id as string, name: nameOf(pMap.get(r.person_id)), legalName: legalOf(pMap.get(r.person_id)) || null, preferredName: (pMap.get(r.person_id)?.preferred_name ?? null) as string | null, email: (pMap.get(r.person_id)?.email ?? null) as string | null,
      title: r.title as string | null, capacity: r.capacity as string | null, isPrimary: Boolean(r.is_primary), kyc: (kyc.get(r.person_id) ?? "none") as KycState, contactId: (r.client_contact_id ?? null) as string | null,
    })),
    candidates,
  };
}

/** Person for a Client contact: linked Person, the contact's own account, or a resolved/new unclaimed Person. */
async function personForContact(userId: string, c: any, confirmSeparate: boolean): Promise<string> {
  if (c.person_id) return c.person_id;
  if (c.user_id) {
    const { data: p } = await db().from("persons").select("id").eq("user_id", c.user_id).maybeSingle();
    if (p) { await db().from("client_contacts").update({ person_id: p.id }).eq("id", c.id); return p.id; }
  }
  const n = split(c.full_name);
  const signals = { email: c.email ?? null, firstName: n.first, lastName: n.last };
  return withPersonCreationLock(signals, async () => {
    const r = await resolvePersonServer(signals);
    let personId: string | null = null;
    if (r.outcome === "exact_match" && r.personId) personId = r.personId;
    else if (r.outcome !== "no_match" && !confirmSeparate) {
      throw new Error(`Person Review Required: "${c.full_name}" may already exist in Harmonious. Confirm this is a separate person, or ask Operations to review.`);
    }
    if (!personId) {
      const { data: p, error } = await db().from("persons").insert({
        user_id: null, legal_first_name: n.first, legal_last_name: n.last || null, email: c.email ? String(c.email).trim().toLowerCase() : null,
        entry_source: "fund_signatory", created_by: userId, onboarding_state: "account_created",
      }).select("id").single();
      if (error || !p) throw new Error(error?.message ?? "Could not save that person.");
      personId = p.id as string;
    }
    await db().from("client_contacts").update({ person_id: personId }).eq("id", c.id);
    return personId as string;
  });
}

/** A fund signer is invited as that fund's manager automatically (see fund-manager-auto-invite.server.ts). */
async function inviteSignerAsManager(userId: string, offeringId: string, personId: string | null, contactId: string | null, callerAuthorized = false) {
  const [{ data: p }, { data: c }] = await Promise.all([
    personId ? db().from("persons").select("email, legal_first_name, legal_last_name, preferred_name").eq("id", personId).maybeSingle() : Promise.resolve({ data: null }),
    contactId ? db().from("client_contacts").select("email, full_name").eq("id", contactId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const { autoInviteFundManager } = await import("@/lib/fund-manager-auto-invite.server");
  return autoInviteFundManager({ actorId: userId, offeringId, email: p?.email || c?.email, name: c?.full_name || (p ? nameOf(p) : ""), source: "signer", callerAuthorized });
}

export type AddSignatoryInput = {
  offeringId: string;
  candidateKey?: string | null | undefined;
  newPerson?: { fullName: string; email?: string | null | undefined; title?: string | null | undefined } | null | undefined;
  title?: string | null | undefined;
  capacity?: string | null | undefined;
  makePrimary?: boolean | undefined;
  confirmSeparate?: boolean | undefined;
  sendInvite?: boolean | undefined;
};

export async function addFundSignatory(userId: string, input: AddSignatoryInput) {
  const actor = await staffFor(userId, input.offeringId);
  if (!actor.isStaff && input.newPerson) forbid("invite the person first, then choose their recorded identity from the list.");
  const { data: o } = await db().from("offerings").select("client_id").eq("id", input.offeringId).maybeSingle();
  if (!o) throw new Error("Fund not found.");
  let personId: string | null = null;
  let contactId: string | null = null;

  if (input.newPerson) {
    if (!o.client_id) throw new Error("Link this Fund to a Client before adding a new person.");
    const { data: existing } = await db().from("client_contacts").select("id, full_name, email, designations").eq("client_id", o.client_id).eq("status", "active").is("deactivated_at", null);
    const row = { full_name: input.newPerson.fullName.trim(), email: input.newPerson.email?.trim() || null, title: input.newPerson.title?.trim() || null, designations: ["Signatory"] };
    const plan = planContactSave(existing ?? [], [...((existing ?? []) as any[]).map((e) => ({ ...e })), row], input.confirmSeparate ? [(existing ?? []).length] : []);
    if (plan.error) throw new Error(plan.error);
    const matched = plan.rows[plan.rows.length - 1]!;
    if (matched.id) {
      contactId = matched.id;
      await db().from("client_contacts").update({ designations: matched.designations, updated_at: new Date().toISOString() }).eq("id", contactId);
    } else {
      const { data: c, error } = await db().from("client_contacts").insert({
        client_id: o.client_id, full_name: row.full_name, email: row.email, title: row.title, designations: row.designations, status: "active", created_by: userId, added_for_offering_id: input.offeringId,
      }).select("id").single();
      if (error || !c) throw new Error(error?.message ?? "Could not add that contact.");
      contactId = c.id;
    }
  } else if (input.candidateKey?.startsWith("contact:")) {
    contactId = input.candidateKey.slice(8);
  } else if (input.candidateKey?.startsWith("person:")) {
    personId = input.candidateKey.slice(7);
    const { data: mgrs } = await db().from("fund_managers").select("user_id").eq("offering_id", input.offeringId);
    const { data: p } = await db().from("persons").select("id, user_id").eq("id", personId).maybeSingle();
    if (!p || !((mgrs ?? []) as any[]).some((m) => m.user_id === p.user_id)) throw new Error("That person is not listed on this Fund.");
  } else if (input.candidateKey?.startsWith("team:")) {
    const { data: m } = await db().from("fund_team_members").select("*").eq("id", input.candidateKey.slice(5)).eq("offering_id", input.offeringId).is("removed_at", null).maybeSingle();
    if (!m) throw new Error("That person is not on this Fund's team.");
    const r = await personForTeamMember(userId, m, o.client_id ?? null, actor.isStaff, Boolean(input.confirmSeparate));
    personId = r.personId; contactId = r.contactId;
  } else {
    throw new Error("Choose a person or add a new one.");
  }

  if (contactId) {
    const { data: c } = await db().from("client_contacts").select("*").eq("id", contactId).maybeSingle();
    if (!c || c.client_id !== o.client_id) throw new Error("That contact is not on this Fund's Client.");
    if (!actor.isStaff && !c.person_id) forbid("this person must finish connecting their identity before being selected as a signer.");
    personId = actor.isStaff ? await personForContact(userId, c, Boolean(input.confirmSeparate)) : c.person_id;
    if (actor.isStaff) {
      const d = new Set<string>(c.designations ?? []); d.add("Signatory");
      await db().from("client_contacts").update({ designations: [...d] }).eq("id", contactId);
    }
  }

  const { count } = await db().from("fund_signatories").select("id", { count: "exact", head: true }).eq("offering_id", input.offeringId).eq("status", "active");
  const primary = Boolean(input.makePrimary) || !count;
  if (primary) await db().from("fund_signatories").update({ is_primary: false }).eq("offering_id", input.offeringId).eq("status", "active");
  const { error } = await db().from("fund_signatories").insert({
    offering_id: input.offeringId, person_id: personId, client_contact_id: contactId, title: input.title?.trim() || null,
    capacity: input.capacity?.trim() || null, is_primary: primary, added_by: userId,
  });
  if (error) throw new Error(error.code === "23505" ? "That person is already a signatory for this Fund." : error.message);
  if (primary) await syncPrimary(input.offeringId);
  await audit(input.offeringId, userId, "fund_signatory_added", "Fund signatory added", { personId, contactId, primary });
  await ensureTeamSignatoryPermission(userId, input.offeringId, personId!);
  const managerInvite = await inviteSignerAsManager(userId, input.offeringId, personId, contactId);
  let invited = managerInvite.status === "invited";
  if (input.sendInvite && contactId && !invited) {
    await sendContactInvite(userId, contactId);
    await audit(input.offeringId, userId, "fund_person_invited", "Identity check and onboarding invitation sent", { contactId, personId });
    invited = true;
  }
  return { ok: true, invited, managerInvite: { status: managerInvite.status, note: managerInvite.note } };
}

export async function updateFundSignatory(userId: string, input: { offeringId: string; id: string; title?: string | null | undefined; capacity?: string | null | undefined; preferredName?: string | null | undefined; email?: string | null | undefined; makePrimary?: boolean | undefined; remove?: boolean | undefined }) {
  const actor = await staffFor(userId, input.offeringId);
  if (!actor.isStaff && (input.preferredName !== undefined || input.email !== undefined)) forbid("personal identity and account details must be changed by the person, not the fund manager.");
  const { data: row } = await db().from("fund_signatories").select("*").eq("id", input.id).eq("offering_id", input.offeringId).eq("status", "active").maybeSingle();
  if (!row) throw new Error("Signatory not found.");
  if (input.remove) {
    await db().from("fund_signatories").update({ status: "removed", is_primary: false, removed_by: userId, removed_at: new Date().toISOString() }).eq("id", row.id);
    if (row.is_primary) {
      const { data: next } = await db().from("fund_signatories").select("id").eq("offering_id", input.offeringId).eq("status", "active").order("added_at").limit(1).maybeSingle();
      if (next) await db().from("fund_signatories").update({ is_primary: true }).eq("id", next.id);
      await syncPrimary(input.offeringId);
    }
    await audit(input.offeringId, userId, "fund_signatory_removed", "Fund signatory removed", { personId: row.person_id });
    await dropTeamSignatoryPermission(userId, input.offeringId, row.person_id);
    return { ok: true };
  }
  if (input.preferredName !== undefined || input.email !== undefined) {
    const { data: person } = await db().from("persons").select("id, user_id, preferred_name, email").eq("id", row.person_id).maybeSingle();
    if (!person) throw new Error("Signatory person not found.");
    const patch: Record<string, unknown> = {};
    if (input.preferredName !== undefined) patch["preferred_name"] = input.preferredName?.trim() || null;
    if (input.email !== undefined) {
      if (person.user_id) throw new Error("This person has their own sign-in; their email can only change from their account.");
      const e = input.email?.trim().toLowerCase() || null;
      if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error("Enter a valid email.");
      patch["email"] = e;
    }
    await db().from("persons").update(patch).eq("id", person.id);
    if (row.client_contact_id && patch["email"] !== undefined) await db().from("client_contacts").update({ email: patch["email"] }).eq("id", row.client_contact_id);
    await audit(input.offeringId, userId, "fund_signatory_person_updated", "Signatory name/email updated", { personId: person.id, before: { preferredName: person.preferred_name, email: person.email }, after: patch });
  }
  if (input.makePrimary && !row.is_primary) {
    await db().from("fund_signatories").update({ is_primary: false }).eq("offering_id", input.offeringId).eq("status", "active");
  }
  await db().from("fund_signatories").update({
    ...(input.title !== undefined ? { title: input.title?.trim() || null } : {}),
    ...(input.capacity !== undefined ? { capacity: input.capacity?.trim() || null } : {}),
    ...(input.makePrimary ? { is_primary: true } : {}),
  }).eq("id", row.id);
  if (row.is_primary || input.makePrimary) await syncPrimary(input.offeringId);
  await audit(input.offeringId, userId, "fund_signatory_updated", "Fund signatory updated", { personId: row.person_id, makePrimary: !!input.makePrimary });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Fund team <-> signatories sync. "Authorized signatory" on the team and an
// active fund_signatories row describe the same fact; each side keeps the other
// in step. Idempotent, never merges Persons, logged via audit().

async function personsByEmailOrUser(m: { user_id?: string | null; email?: string | null }) {
  if (m.user_id) {
    const { data } = await db().from("persons").select("id").eq("user_id", m.user_id).is("merged_into_person_id", null).limit(2);
    if ((data ?? []).length === 1) return String(data[0].id);
  }
  return null;
}

/** Person id for each active team member: own login's Person, else the same-email contact on the Client. */
async function teamPersons(team: any[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (const m of team) out.set(m.id, await personsByEmailOrUser(m));
  return out;
}

async function personForTeamMember(userId: string, m: any, clientId: string | null, isStaff: boolean, confirmSeparate: boolean): Promise<{ personId: string; contactId: string | null }> {
  const email = m.email ? String(m.email).trim().toLowerCase() : null;
  let contact: any = null;
  if (clientId && email) {
    const { data } = await db().from("client_contacts").select("*").eq("client_id", clientId).eq("status", "active").is("deactivated_at", null).ilike("email", email).limit(2);
    if ((data ?? []).length === 1) contact = data[0];
  }
  const own = await personsByEmailOrUser(m);
  if (contact) {
    if (contact.person_id) return { personId: contact.person_id, contactId: contact.id };
    if (own) { await db().from("client_contacts").update({ person_id: own }).eq("id", contact.id); return { personId: own, contactId: contact.id }; }
    if (!isStaff) forbid("this person must finish connecting their identity before being selected as a signer.");
    return { personId: await personForContact(userId, contact, confirmSeparate), contactId: contact.id };
  }
  if (own) return { personId: own, contactId: null };
  forbid("this team member needs a sign-in or a matching contact on the Client before they can be a signer.");
  throw new Error("unreachable");
}

async function teamRowsForPerson(offeringId: string, personId: string) {
  const { data: p } = await db().from("persons").select("user_id, email").eq("id", personId).maybeSingle();
  const { data: rows } = await db().from("fund_team_members").select("id, user_id, email, permissions").eq("offering_id", offeringId).is("removed_at", null);
  const em = p?.email ? String(p.email).toLowerCase() : null;
  return ((rows ?? []) as any[]).filter((r) => (p?.user_id && r.user_id === p.user_id) || (em && String(r.email ?? "").toLowerCase() === em));
}

async function ensureTeamSignatoryPermission(userId: string, offeringId: string, personId: string) {
  try {
    for (const r of await teamRowsForPerson(offeringId, personId)) {
      const perms: string[] = r.permissions ?? [];
      if (!perms.includes("authorized_signatory")) {
        await db().from("fund_team_members").update({ permissions: [...perms, "authorized_signatory"] }).eq("id", r.id);
        await audit(offeringId, userId, "fund_team_signatory_synced", "Team member marked Authorized signatory to match signer list", { teamMemberId: r.id, personId });
      }
    }
  } catch (e) { console.error("[fund-signatories] team sync", (e as Error).message); }
}

async function dropTeamSignatoryPermission(userId: string, offeringId: string, personId: string) {
  try {
    for (const r of await teamRowsForPerson(offeringId, personId)) {
      const perms: string[] = r.permissions ?? [];
      if (perms.includes("authorized_signatory")) {
        await db().from("fund_team_members").update({ permissions: perms.filter((x) => x !== "authorized_signatory") }).eq("id", r.id);
        await audit(offeringId, userId, "fund_team_signatory_synced", "Authorized signatory removed from team member to match signer list", { teamMemberId: r.id, personId });
      }
    }
  } catch (e) { console.error("[fund-signatories] team sync", (e as Error).message); }
}

/** Called after a team member is saved or removed: keeps the signer list matching "Authorized signatory". */
export async function syncTeamMemberSignatory(userId: string, offeringId: string, teamMemberId: string): Promise<{ note: string | null }> {
  const { data: m } = await db().from("fund_team_members").select("*").eq("id", teamMemberId).eq("offering_id", offeringId).maybeSingle();
  if (!m) return { note: null };
  const wants = !m.removed_at && (m.permissions ?? []).includes("authorized_signatory");
  const { data: o } = await db().from("offerings").select("client_id").eq("id", offeringId).maybeSingle();
  let personId: string | null = await personsByEmailOrUser(m);
  if (!personId && o?.client_id && m.email) {
    const { data: c } = await db().from("client_contacts").select("person_id").eq("client_id", o.client_id).eq("status", "active").is("deactivated_at", null).ilike("email", String(m.email).trim()).limit(2);
    if ((c ?? []).length === 1 && c[0].person_id) personId = c[0].person_id;
  }
  const { data: active } = personId ? await db().from("fund_signatories").select("*").eq("offering_id", offeringId).eq("person_id", personId).eq("status", "active").maybeSingle() : { data: null };
  if (wants && !active) {
    try {
      await addFundSignatory(userId, { offeringId, candidateKey: `team:${m.id}` });
      return { note: null };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/already a signatory/.test(msg)) return { note: null };
      return { note: `Saved to the team, but not added as a signer yet: ${msg.replace(/^Forbidden:\s*/i, "")}` };
    }
  }
  if (!wants && active) {
    await updateFundSignatory(userId, { offeringId, id: active.id, remove: true });
  }
  return { note: null };
}

/** Logins allowed to sign fund documents as the fund: assigned managers plus active signatories with a login. */
export async function fundSignerUserIds(offeringId: string): Promise<string[]> {
  const { data } = await db().from("fund_signatories").select("persons(user_id)").eq("offering_id", offeringId).eq("status", "active");
  return [...new Set(((data ?? []) as any[]).map((r) => r.persons?.user_id).filter(Boolean))] as string[];
}

export async function isFundSignerUser(offeringId: string, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const { data: mgr } = await db().from("fund_managers").select("user_id").eq("offering_id", offeringId).eq("user_id", userId).maybeSingle();
  if (mgr) return true;
  return (await fundSignerUserIds(offeringId)).includes(userId);
}

/**
 * Server-only: records the signer the client named on their new fund request as the fund's signatory.
 * Called only after the request itself was authorized (the client's own submission or Operations
 * conversion). Uses the same Client contact + Person Resolution path as staff "Add new person":
 * a possible existing match stops for review instead of silent reuse. Returns a note when it could not.
 */
export async function addRequestedSignatory(userId: string, offeringId: string, person: { fullName: string; email?: string | null; title?: string | null }): Promise<{ added: boolean; note: string | null }> {
  const fullName = person.fullName.trim();
  if (!fullName) return { added: false, note: null };
  const { data: o } = await db().from("offerings").select("client_id").eq("id", offeringId).maybeSingle();
  if (!o?.client_id) return { added: false, note: "The fund has no client, so the requested signer could not be recorded." };
  try {
    const { data: existing } = await db().from("client_contacts").select("id, full_name, email, designations, title").eq("client_id", o.client_id).eq("status", "active").is("deactivated_at", null);
    const row = { full_name: fullName, email: person.email?.trim().toLowerCase() || null, title: person.title?.trim() || null, designations: ["Signatory"] };
    const plan = planContactSave(existing ?? [], [...((existing ?? []) as any[]).map((e) => ({ ...e })), row], []);
    if (plan.error) return { added: false, note: plan.error };
    const matched = plan.rows[plan.rows.length - 1]!;
    let contactId: string;
    if (matched.id) {
      contactId = matched.id;
      await db().from("client_contacts").update({ designations: matched.designations, updated_at: new Date().toISOString() }).eq("id", contactId);
    } else {
      const { data: c, error } = await db().from("client_contacts").insert({
        client_id: o.client_id, full_name: row.full_name, email: row.email, title: row.title, designations: row.designations, status: "active", created_by: userId, added_for_offering_id: offeringId,
      }).select("id").single();
      if (error || !c) return { added: false, note: error?.message ?? "Could not add the signer as a client contact." };
      contactId = c.id;
    }
    const { data: c } = await db().from("client_contacts").select("*").eq("id", contactId).maybeSingle();
    const personId = await personForContact(userId, c, false);
    const { data: already } = await db().from("fund_signatories").select("id").eq("offering_id", offeringId).eq("person_id", personId).eq("status", "active").maybeSingle();
    if (already) return { added: true, note: null };
    const { count } = await db().from("fund_signatories").select("id", { count: "exact", head: true }).eq("offering_id", offeringId).eq("status", "active");
    const primary = !count;
    const { error } = await db().from("fund_signatories").insert({
      offering_id: offeringId, person_id: personId, client_contact_id: contactId, title: row.title, capacity: null, is_primary: primary, added_by: userId,
    });
    if (error) return { added: false, note: error.code === "23505" ? null : error.message };
    if (primary) await syncPrimary(offeringId);
    await audit(offeringId, userId, "fund_signatory_added", "Fund signatory recorded from the client's fund request", { personId, contactId, primary, source: "client_request" });
    await ensureTeamSignatoryPermission(userId, offeringId, personId);
    // Callers authorized the request already (the client's own submission or Operations conversion).
    await inviteSignerAsManager(userId, offeringId, personId, contactId, true);
    return { added: true, note: null };
  } catch (e) {
    return { added: false, note: (e instanceof Error ? e.message : String(e)).replace(/^Forbidden:\s*/i, "") };
  }
}

/**
 * Fund-scoped sign-up email for a fund Team page entry. Never creates a company contact:
 * company contacts auto-link to view the whole company, while a team entry links to this
 * fund only (connect_listed_entries + liveGrants). Logged on the fund.
 */
async function sendFundTeamInvite(userId: string, offeringId: string, m: { id: string; fullName: string | null; email: string; teamRole?: string | null }, kind: "signup" | "access_notice" = "signup") {
  const { data: o } = await db().from("offerings").select("name").eq("id", offeringId).maybeSingle();
  const fundName = String(o?.name ?? "a fund").split(", a series of")[0]!.split(", A series of")[0]!.trim();
  const { sendTemplateEmail } = await import("@/lib/email-templates/send-email");
  const day = new Date().toISOString().slice(0, 10);
  if (kind === "access_notice") {
    const { TEAM_ROLES } = await import("@/lib/fund-doc-templates");
    const role = TEAM_ROLES.find((r) => r.value === m.teamRole)?.label ?? "Team member";
    const result = await sendTemplateEmail("client-admin-alert", m.email, {
      auditTarget: { kind: "fund_team_members", id: m.id, actorId: userId, recipientEmail: m.email },
      templateData: {
        contactName: m.fullName ?? m.email,
        headline: `You were added to ${fundName} on Harmonious`,
        intro: `You were added to the ${fundName} team on Harmonious as ${role}. Sign in with your existing account to see this fund.`,
        actionLabel: "Open Harmonious",
        actionUrl: "https://app.harmonious.co/auth",
        footnote: "Use the email address and password you already have.",
      },
      idempotencyKey: `fund-team-added-${m.id}`,
    });
    if (!result.sent) {
      await (await import("./user-email-audit.server")).recordUserEmail({ kind: "fund_team_members", id: m.id, actorId: userId, recipientEmail: m.email }, result);
      throw new Error("The invitation was not sent.");
    }
    await audit(offeringId, userId, "fund_team_member_notified", "Fund team access email sent to an existing account", { memberId: m.id });
    return;
  }
  const result = await sendTemplateEmail("client-admin-alert", m.email, {
    auditTarget: { kind: "fund_team_members", id: m.id, actorId: userId, recipientEmail: m.email },
    templateData: {
      contactName: m.fullName ?? m.email,
      headline: `You're invited to ${fundName} on Harmonious`,
      intro: `You were added to the ${fundName} team on Harmonious. When you sign in you'll complete a short identity check, then you'll see this fund.`,
      actionLabel: "Sign in to Harmonious",
      actionUrl: "https://app.harmonious.co/auth",
      footnote: "Sign in or create an account with this email address.",
    },
    idempotencyKey: `fund-team-invite-${m.id}-${day}`,
  });
  if (!result.sent) {
    await (await import("./user-email-audit.server")).recordUserEmail({ kind: "fund_team_members", id: m.id, actorId: userId, recipientEmail: m.email }, result);
    throw new Error("The invitation was not sent.");
  }
  await audit(offeringId, userId, "fund_team_member_invited", "Fund team sign-up invitation sent", { memberId: m.id });
}

/**
 * Sign-up invitation for one fund team member (fund-team-invite.ts rules). Claims
 * invited_at atomically before sending so repeats never double-send; releases the claim
 * if the email fails. Fund-only invite (sendFundTeamInvite): never a company contact or manager rights.
 */
export async function inviteTeamMember(userId: string, offeringId: string, memberId: string, resend = false, newlyAdded = false) {
  await staffFor(userId, offeringId);
  const { teamInviteDecision } = await import("@/lib/fund-team-invite");
  const { data: m } = await db().from("fund_team_members").select("id, full_name, email, team_role, user_id, invited_at, removed_at").eq("id", memberId).eq("offering_id", offeringId).maybeSingle();
  if (!m) throw new Error("That team member is not on this fund.");
  const decision = teamInviteDecision({ teamRole: m.team_role, email: m.email, userId: m.user_id, invitedAt: m.invited_at, removedAt: m.removed_at, resend, newlyAdded, actorId: userId });
  if (!decision.invite) return { status: "skipped" as const, reason: decision.reason };
  // Already invited as this fund's client contact (e.g. the form's invite box): record it, never send twice.
  if (!resend && decision.kind === "signup") {
    const { data: o } = await db().from("offerings").select("client_id").eq("id", offeringId).maybeSingle();
    const { data: c } = o?.client_id
      ? await db().from("client_contacts").select("invited_at").eq("client_id", o.client_id).ilike("email", decision.email).not("invited_at", "is", null).limit(1).maybeSingle()
      : { data: null };
    if (c?.invited_at) {
      await db().from("fund_team_members").update({ invited_at: c.invited_at }).eq("id", memberId).is("invited_at", null);
      return { status: "skipped" as const, reason: "already_invited" as const };
    }
  }
  const now = new Date().toISOString();
  let claim = db().from("fund_team_members").update({ invited_at: now }).eq("id", memberId);
  claim = m.invited_at ? claim.eq("invited_at", m.invited_at) : claim.is("invited_at", null);
  const { data: claimed } = await claim.select("id");
  if (!claimed?.length) return { status: "skipped" as const, reason: "already_invited" as const };
  try {
    await sendFundTeamInvite(userId, offeringId, { id: m.id, fullName: m.full_name, email: decision.email, teamRole: m.team_role }, decision.kind);
    return { status: "invited" as const, kind: decision.kind };
  } catch (e) {
    await db().from("fund_team_members").update({ invited_at: m.invited_at ?? null }).eq("id", memberId).eq("invited_at", now);
    return { status: "failed" as const, note: (e as Error).message };
  }
}
