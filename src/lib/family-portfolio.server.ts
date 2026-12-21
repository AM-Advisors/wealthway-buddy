/**
 * Families on the Portfolio page (server-only). Tables are service-only; every call verifies the
 * signed-in person against the family first. A family never opens anyone's records on its own:
 * each adult's own sharing choice (visibilityFor) decides what the others see.
 */
import { canManageFamily, familyPicture, isActiveMember, leadMayEditFor, leaveBlocker, maySetSharing, addMemberStatus, DEFAULT_SHARING, type Family, type FamilyMember, type MemberData, type Relationship, type Sharing } from './family-portfolio';

const admin = async () => (await import('@/integrations/supabase/client.server')).supabaseAdmin as any;
function ok<T>(r: { data: T; error: any }, what = 'Family records'): T { if (r.error) { console.error('[family-portfolio]', what, r.error?.code); throw new Error(`${what} could not be loaded. Please try again.`); } return r.data; }
const today = () => new Date().toISOString().slice(0, 10);
const toMember = (r: any): FamilyMember => ({ id: r.id, userId: r.user_id ?? null, name: r.display_name, relationship: r.relationship as Relationship, status: r.status, sharing: r.sharing as Sharing, leadMayEdit: Boolean(r.lead_may_edit) });

async function event(familyId: string, actorId: string, action: string, memberId: string | null, detail: Record<string, unknown> = {}) {
  const r = await (await admin()).from('wealth_family_events').insert({ family_id: familyId, actor_user_id: actorId, action, member_id: memberId, detail });
  if (r.error) console.error('[family-portfolio] event', r.error?.code);
}
async function myName(db: any, userId: string) {
  const p = ok<any>(await db.from('profiles').select('legal_name,email').eq('user_id', userId).maybeSingle(), 'Your name');
  return { name: String(p?.legal_name || p?.email || 'Family member'), email: p?.email ? String(p.email).toLowerCase() : null };
}
async function load(familyId: string) {
  const db = await admin();
  const f = ok<any>(await db.from('wealth_families').select('id,name,lead_user_id,archived_at').eq('id', familyId).maybeSingle());
  if (!f || f.archived_at) throw new Error('That family was not found.');
  const rows = ok<any[]>(await db.from('wealth_family_members').select('*').eq('family_id', familyId).order('created_at', { ascending: true })) ?? [];
  return { db, family: { id: f.id, name: f.name, leadUserId: f.lead_user_id } as Family, rows, members: rows.map(toMember) };
}
async function asMember(userId: string, familyId: string) {
  const ctx = await load(familyId);
  if (!isActiveMember(ctx.members, userId)) throw new Error('You are not a member of this family.');
  return ctx;
}
async function asLead(userId: string, familyId: string) {
  const ctx = await asMember(userId, familyId);
  if (!canManageFamily(ctx.family, userId)) throw new Error('Only the family lead can do this.');
  return ctx;
}

/** Families the person belongs to and invitations waiting for them. Seats added by their email attach to their login here. */
export async function myFamilies(userId: string) {
  await (await import('@/lib/client-tab-access.server')).assertTabOpen(userId, 'wealth');
  const db = await admin();
  const me = await myName(db, userId);
  if (me.email) {
    const open = ok<any[]>(await db.from('wealth_family_members').select('id,family_id').is('user_id', null).eq('status', 'invited').ilike('email', me.email)) ?? [];
    for (const seat of open) {
      const r = await db.from('wealth_family_members').update({ user_id: userId, updated_at: new Date().toISOString() }).eq('id', seat.id).is('user_id', null);
      if (!r.error) await event(seat.family_id, userId, 'invitation.matched_to_login', seat.id);
    }
  }
  const mine = ok<any[]>(await db.from('wealth_family_members').select('id,family_id,status').eq('user_id', userId).in('status', ['active', 'invited'])) ?? [];
  if (!mine.length) return { families: [], invitations: [] };
  const fams = ok<any[]>(await db.from('wealth_families').select('id,name,lead_user_id,archived_at').in('id', mine.map(m => m.family_id))) ?? [];
  const live = fams.filter(f => !f.archived_at);
  const leads = live.length ? ok<any[]>(await db.from('profiles').select('user_id,legal_name,email').in('user_id', live.map(f => f.lead_user_id)), 'Names') ?? [] : [];
  const leadName = (id: string) => { const p = leads.find(x => x.user_id === id); return String(p?.legal_name || p?.email || 'The family lead'); };
  return {
    families: mine.filter(m => m.status === 'active').flatMap(m => { const f = live.find(x => x.id === m.family_id); return f ? [{ id: f.id as string, name: f.name as string, isLead: f.lead_user_id === userId }] : []; }),
    invitations: mine.filter(m => m.status === 'invited').flatMap(m => { const f = live.find(x => x.id === m.family_id); return f ? [{ memberId: m.id as string, familyId: f.id as string, familyName: f.name as string, invitedBy: leadName(f.lead_user_id) }] : []; }),
  };
}

export async function createFamily(userId: string, name: string) {
  await (await import('@/lib/client-tab-access.server')).assertTabOpen(userId, 'wealth');
  const db = await admin();
  const me = await myName(db, userId);
  const f = await db.from('wealth_families').insert({ name, lead_user_id: userId, created_by: userId }).select('id').single();
  if (f.error) throw new Error('The family could not be created. Please try again.');
  const m = await db.from('wealth_family_members').insert({ family_id: f.data.id, user_id: userId, display_name: me.name, relationship: 'self', email: me.email, status: 'active', sharing: DEFAULT_SHARING, added_by: userId }).select('id').single();
  if (m.error) { await db.from('wealth_families').update({ archived_at: new Date().toISOString() }).eq('id', f.data.id); throw new Error('The family could not be created. Please try again.'); }
  await event(f.data.id, userId, 'family.created', m.data.id, { name });
  return { id: f.data.id as string };
}

export async function addMember(userId: string, input: { familyId: string; name: string; relationship: Exclude<Relationship, 'self'>; email: string | null }) {
  const { db } = await asLead(userId, input.familyId);
  const email = input.email ? input.email.trim().toLowerCase() : null;
  let memberUserId: string | null = null;
  if (email) {
    const p = ok<any[]>(await db.from('profiles').select('user_id').ilike('email', email).limit(2), 'That person') ?? [];
    memberUserId = p.length === 1 ? String(p[0].user_id) : null;
    if (memberUserId === userId) throw new Error('You are already in this family.');
    const dupe = ok<any[]>(await db.from('wealth_family_members').select('id').eq('family_id', input.familyId).in('status', ['active', 'invited']).ilike('email', email).limit(1)) ?? [];
    if (dupe.length) throw new Error('That person is already in this family or has been invited.');
  }
  const r = await db.from('wealth_family_members').insert({ family_id: input.familyId, user_id: memberUserId, display_name: input.name, relationship: input.relationship, email, status: addMemberStatus({ email }), sharing: DEFAULT_SHARING, added_by: userId }).select('id').single();
  if (r.error) throw new Error(r.error.code === '23505' ? 'That person is already in this family or has been invited.' : 'The family member could not be added. Please try again.');
  await event(input.familyId, userId, 'member.added', r.data.id, { relationship: input.relationship, withEmail: Boolean(email) });
  return { id: r.data.id as string, invited: Boolean(email) };
}

export async function respondToInvitation(userId: string, input: { memberId: string; accept: boolean }) {
  const db = await admin();
  const seat = ok<any>(await db.from('wealth_family_members').select('id,family_id,user_id,status').eq('id', input.memberId).maybeSingle());
  if (!seat || seat.user_id !== userId || seat.status !== 'invited') throw new Error('That invitation is no longer open.');
  const patch: Record<string, unknown> = { status: input.accept ? 'active' : 'declined', sharing: DEFAULT_SHARING, lead_may_edit: false, updated_at: new Date().toISOString() };
  if (input.accept) patch['display_name'] = (await myName(db, userId)).name;
  const r = await db.from('wealth_family_members').update(patch).eq('id', seat.id).eq('status', 'invited');
  if (r.error) throw new Error('Your answer could not be saved. Please try again.');
  await event(seat.family_id, userId, input.accept ? 'invitation.accepted' : 'invitation.declined', seat.id);
  return { ok: true };
}

export async function setMySharing(userId: string, input: { familyId: string; sharing: Sharing; leadMayEdit: boolean }) {
  const { db, members } = await asMember(userId, input.familyId);
  const mine = members.find(m => m.userId === userId && m.status === 'active');
  if (!mine || !maySetSharing(userId, mine)) throw new Error('Only you can change what you share.');
  const r = await db.from('wealth_family_members').update({ sharing: input.sharing, lead_may_edit: input.leadMayEdit, updated_at: new Date().toISOString() }).eq('id', mine.id).eq('user_id', userId);
  if (r.error) throw new Error('Your sharing choice could not be saved. Please try again.');
  await event(input.familyId, userId, 'sharing.changed', mine.id, { from: mine.sharing, to: input.sharing, leadMayEdit: input.leadMayEdit });
  return { ok: true };
}

export async function removeMember(userId: string, input: { familyId: string; memberId: string }) {
  const ctx = await asMember(userId, input.familyId);
  const target = ctx.members.find(m => m.id === input.memberId);
  if (!target || target.status === 'left' || target.status === 'declined') throw new Error('That family member was not found.');
  const self = target.userId === userId;
  if (!self && !canManageFamily(ctx.family, userId)) throw new Error('Only the family lead can remove someone.');
  if (self) { const blocker = leaveBlocker(ctx.family, ctx.members, userId); if (blocker) throw new Error(blocker); }
  const r = await ctx.db.from('wealth_family_members').update({ status: 'left', sharing: DEFAULT_SHARING, lead_may_edit: false, updated_at: new Date().toISOString() }).eq('id', target.id);
  if (r.error) throw new Error('That change could not be saved. Please try again.');
  await event(input.familyId, userId, self ? 'member.left' : 'member.removed', target.id);
  if (self && !ctx.members.some(m => m.status === 'active' && m.userId !== userId)) await ctx.db.from('wealth_families').update({ archived_at: new Date().toISOString() }).eq('id', input.familyId);
  return { ok: true };
}

export async function changeLead(userId: string, input: { familyId: string; memberId: string }) {
  const ctx = await asLead(userId, input.familyId);
  const target = ctx.members.find(m => m.id === input.memberId);
  if (!target || target.status !== 'active' || !target.userId || target.userId === userId) throw new Error('Choose a family member who has joined.');
  const r = await ctx.db.from('wealth_families').update({ lead_user_id: target.userId }).eq('id', input.familyId).eq('lead_user_id', userId);
  if (r.error) throw new Error('The family lead could not be changed. Please try again.');
  await event(input.familyId, userId, 'lead.changed', target.id);
  return { ok: true };
}

/** The family picture for the signed-in member. Only members whose own choice allows it are read. */
export async function familyView(userId: string, familyId: string) {
  const ctx = await asMember(userId, familyId);
  const { visibilityFor } = await import('./family-portfolio');
  const { ownerPortfolioLines } = await import('./wealth-portfolio.server');
  const { quarterOf } = await import('./wealth-portfolio-model');
  const asOf = today(), start = quarterOf(asOf).start;
  const data = new Map<string, MemberData>();
  for (const m of ctx.members) {
    if (!m.userId || visibilityFor(userId, m) === 'nothing') continue;
    const v = await ownerPortfolioLines(m.userId, asOf, start);
    data.set(m.id, { totals: v.totals.map(t => ({ currency: t.currency, valueCents: t.valueCents, missingValues: t.missingValues })), debts: v.debts, lines: v.lines.map(l => ({ key: l.key, name: l.name, holder: l.holder, assetClass: l.assetClass, currency: l.currency, valueCents: l.valueCents, counted: l.counted })) });
  }
  const picture = familyPicture(userId, ctx.members, data);
  const me = ctx.members.find(m => m.userId === userId && m.status === 'active')!;
  return {
    family: { id: ctx.family.id, name: ctx.family.name, isLead: canManageFamily(ctx.family, userId) },
    me: { memberId: me.id, sharing: me.sharing, leadMayEdit: me.leadMayEdit },
    asOf, totals: picture.totals, possibleDoubles: picture.possibleDoubles, notSharing: picture.notSharing,
    members: picture.views.map(v => ({ id: v.member.id, name: v.member.name, relationship: v.member.relationship, status: v.member.status, isMe: v.member.userId === userId, isLead: Boolean(v.member.userId) && v.member.userId === ctx.family.leadUserId, visibility: v.visibility, worth: v.worth, items: v.items, debts: v.debts, leadCanEdit: leadMayEditFor(ctx.family, userId, v.member) })),
  };
}

/** The lead records a dated value for an adult who allows it. Saved as that adult's own record, with the lead named in history. */
export async function saveHoldingForMember(userId: string, input: { familyId: string; memberId: string; name: string; assetClass: string; currency: string; valueCents: number | null; asOf: string; sourceNote: string }) {
  const ctx = await asLead(userId, input.familyId);
  const target = ctx.members.find(m => m.id === input.memberId);
  if (!target || !target.userId || !leadMayEditFor(ctx.family, userId, target)) throw new Error('This family member has not allowed the family lead to add records for them.');
  const holdingId = crypto.randomUUID();
  const r = await ctx.db.from('personal_wealth_observations').insert({ owner_user_id: target.userId, holding_id: holdingId, supersedes_id: null, name: input.name, asset_class: input.assetClass, currency: input.currency, cost_cents: null, value_cents: input.valueCents, as_of: input.asOf, source_note: `${input.sourceNote} (added by the family lead)`, archived: false, source: 'manual' });
  if (r.error) throw new Error('The item could not be saved. Please try again.');
  const a = await ctx.db.from('wealth_audit_events').insert({ owner_user_id: target.userId, actor_user_id: userId, action: 'holding.added', record_ref: holdingId, detail: { name: input.name, valueCents: input.valueCents, asOf: input.asOf, byFamilyLead: true, familyId: input.familyId } });
  if (a.error) console.error('[family-portfolio] audit', a.error?.code);
  await event(input.familyId, userId, 'lead.added_item_for_member', target.id, { name: input.name });
  return { ok: true };
}
