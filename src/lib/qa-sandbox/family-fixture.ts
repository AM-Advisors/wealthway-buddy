/**
 * Fictional family for /qa-sandbox. Invented people and amounts; views are computed with the same
 * pure family rules the server uses and never reach the backend.
 */
import { familyPicture, canManageFamily, leadMayEditFor, leaveBlocker, addMemberStatus, DEFAULT_SHARING, type Family, type FamilyMember, type MemberData } from '@/lib/family-portfolio';

const ME = 'qa-owner';
export type QaFamilyState = { families: (Family & { members: FamilyMember[] })[]; invitations: { memberId: string; familyId: string; familyName: string; invitedBy: string }[]; data: Record<string, MemberData>; seq: number };
const line = (key: string, name: string, assetClass: string, valueCents: number): MemberData['lines'][number] => ({ key, name, holder: 'You directly', assetClass, currency: 'USD', valueCents, counted: true });

export function createQaFamily(): QaFamilyState {
  return {
    seq: 1,
    families: [{ id: 'a1000000-0000-4000-8000-000000000001', name: 'The Smith family', leadUserId: ME, members: [
      { id: 'a1000000-0000-4000-8000-0000000000m1', userId: ME, name: 'John Smith', relationship: 'self', status: 'active', sharing: 'nothing', leadMayEdit: false },
      { id: 'a1000000-0000-4000-8000-0000000000m2', userId: 'qa-mary', name: 'Mary Smith', relationship: 'spouse', status: 'active', sharing: 'everything', leadMayEdit: true },
      { id: 'a1000000-0000-4000-8000-0000000000m3', userId: 'qa-sam', name: 'Sam Smith', relationship: 'child', status: 'active', sharing: 'nothing', leadMayEdit: false },
      { id: 'a1000000-0000-4000-8000-0000000000m4', userId: null, name: 'Lily Smith', relationship: 'child', status: 'listed', sharing: 'nothing', leadMayEdit: false },
    ] }],
    invitations: [{ memberId: 'a1000000-0000-4000-8000-0000000000m9', familyId: 'a1000000-0000-4000-8000-000000000002', familyName: 'The Rowe family', invitedBy: 'Dana Rowe' }],
    data: {
      'a1000000-0000-4000-8000-0000000000m2': { totals: [{ currency: 'USD', valueCents: 60_000_000, missingValues: 0 }], debts: [], lines: [line('mary-1', 'Fictional lake cabin', 'real_estate', 40_000_000), line('mary-2', 'Fictional savings account', 'cash', 20_000_000)] },
      'a1000000-0000-4000-8000-0000000000m3': { totals: [{ currency: 'USD', valueCents: 9_900_000, missingValues: 0 }], debts: [], lines: [line('sam-1', 'Fictional hidden account', 'cash', 9_900_000)] },
    },
  };
}

export const QA_FAMILY_FNS = ['listMyFamilies', 'createWealthFamily', 'addWealthFamilyMember', 'respondToFamilyInvitation', 'setMyFamilySharing', 'removeWealthFamilyMember', 'changeWealthFamilyLead', 'getWealthFamilyView', 'saveHoldingForFamilyMember'] as const;

/** `mine` is the fictional owner's own figures, computed from the fictional portfolio. */
export function handleQaFamilyCall(fnName: string, data: any, s: QaFamilyState, mine: MemberData): unknown {
  const find = (id: string) => { const f = s.families.find(x => x.id === id); if (!f) throw new Error('That family was not found.'); return f; };
  const lead = (f: Family) => { if (!canManageFamily(f, ME)) throw new Error('Only the family lead can do this.'); };
  switch (fnName) {
    case 'listMyFamilies': return { families: s.families.filter(f => f.members.some(m => m.userId === ME && m.status === 'active')).map(f => ({ id: f.id, name: f.name, isLead: f.leadUserId === ME })), invitations: s.invitations };
    case 'createWealthFamily': { const id = `a1000000-0000-4000-8000-00000000f${String(s.seq++).padStart(3, '0')}`; s.families.push({ id, name: data.name, leadUserId: ME, members: [{ id: `${id}-me`, userId: ME, name: 'John Smith', relationship: 'self', status: 'active', sharing: DEFAULT_SHARING, leadMayEdit: false }] }); return { id }; }
    case 'respondToFamilyInvitation': {
      const i = s.invitations.find(x => x.memberId === data.memberId); if (!i) throw new Error('That invitation is no longer open.');
      s.invitations = s.invitations.filter(x => x !== i);
      if (data.accept) s.families.push({ id: i.familyId, name: i.familyName, leadUserId: 'qa-dana', members: [{ id: 'qa-dana-seat', userId: 'qa-dana', name: i.invitedBy, relationship: 'other', status: 'active', sharing: 'nothing', leadMayEdit: false }, { id: i.memberId, userId: ME, name: 'John Smith', relationship: 'other', status: 'active', sharing: DEFAULT_SHARING, leadMayEdit: false }] });
      return { ok: true };
    }
    case 'addWealthFamilyMember': { const f = find(data.familyId); lead(f); const id = `qa-member-${s.seq++}`; f.members.push({ id, userId: null, name: data.name, relationship: data.relationship, status: addMemberStatus({ email: data.email }), sharing: DEFAULT_SHARING, leadMayEdit: false }); return { id, invited: Boolean(data.email) }; }
    case 'setMyFamilySharing': { const f = find(data.familyId); const me = f.members.find(m => m.userId === ME && m.status === 'active'); if (!me) throw new Error('Only you can change what you share.'); me.sharing = data.sharing; me.leadMayEdit = data.leadMayEdit; return { ok: true }; }
    case 'removeWealthFamilyMember': {
      const f = find(data.familyId); const t = f.members.find(m => m.id === data.memberId); if (!t) throw new Error('That family member was not found.');
      if (t.userId === ME) { const b = leaveBlocker(f, f.members, ME); if (b) throw new Error(b); } else lead(f);
      t.status = 'left'; t.sharing = DEFAULT_SHARING; t.leadMayEdit = false; return { ok: true };
    }
    case 'changeWealthFamilyLead': { const f = find(data.familyId); lead(f); const t = f.members.find(m => m.id === data.memberId); if (!t || t.status !== 'active' || !t.userId || t.userId === ME) throw new Error('Choose a family member who has joined.'); f.leadUserId = t.userId; return { ok: true }; }
    case 'saveHoldingForFamilyMember': {
      const f = find(data.familyId); lead(f); const t = f.members.find(m => m.id === data.memberId);
      if (!t || !leadMayEditFor(f, ME, t)) throw new Error('This family member has not allowed the family lead to add records for them.');
      const d = (s.data[t.id] ??= { totals: [], debts: [], lines: [] });
      d.lines.push({ key: `qa-lead-${s.seq++}`, name: data.name, holder: 'You directly', assetClass: data.assetClass, currency: data.currency, valueCents: data.valueCents, counted: true });
      const tot = d.totals.find(x => x.currency === data.currency) ?? (d.totals.push({ currency: data.currency, valueCents: 0, missingValues: 0 }), d.totals[d.totals.length - 1]!);
      if (data.valueCents === null) tot.missingValues += 1; else tot.valueCents += data.valueCents;
      return { ok: true };
    }
    case 'getWealthFamilyView': {
      const f = find(data.familyId);
      const me = f.members.find(m => m.userId === ME && m.status === 'active'); if (!me) throw new Error('You are not a member of this family.');
      const map = new Map<string, MemberData>(Object.entries(s.data)); map.set(me.id, mine);
      const p = familyPicture(ME, f.members, map);
      return { family: { id: f.id, name: f.name, isLead: canManageFamily(f, ME) }, me: { memberId: me.id, sharing: me.sharing, leadMayEdit: me.leadMayEdit }, asOf: new Date().toISOString().slice(0, 10), totals: p.totals, possibleDoubles: p.possibleDoubles, notSharing: p.notSharing,
        members: p.views.map(v => ({ id: v.member.id, name: v.member.name, relationship: v.member.relationship, status: v.member.status, isMe: v.member.userId === ME, isLead: Boolean(v.member.userId) && v.member.userId === f.leadUserId, visibility: v.visibility, worth: v.worth, items: v.items, debts: v.debts, leadCanEdit: leadMayEditFor(f, ME, v.member) })) };
    }
    default: return undefined;
  }
}
