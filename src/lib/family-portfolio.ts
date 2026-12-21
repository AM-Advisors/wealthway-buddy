/**
 * Pure rules for families on the Portfolio page. A family groups people; it never
 * widens what anyone can see on its own: each adult's own sharing choice decides.
 */
import { netWorth, groupLabelFor, type NetWorthRow } from './what-i-own';

export const RELATIONSHIPS = ['spouse', 'partner', 'child', 'parent', 'other'] as const;
export type Relationship = (typeof RELATIONSHIPS)[number] | 'self';
export const RELATIONSHIP_LABELS: Record<Relationship, string> = { self: 'Me', spouse: 'Spouse', partner: 'Partner', child: 'Child', parent: 'Parent', other: 'Other family' };
export const SHARING = ['nothing', 'totals', 'everything'] as const;
export type Sharing = (typeof SHARING)[number];
export const SHARING_LABELS: Record<Sharing, { label: string; detail: string }> = {
  nothing: { label: 'Nothing', detail: 'The family sees that you are a member, and no amounts.' },
  totals: { label: 'Totals only', detail: 'The family sees your totals, not the individual items.' },
  everything: { label: 'Everything', detail: 'The family sees each item you have recorded.' },
};
/** Nothing is shared until the person switches it on themselves. */
export const DEFAULT_SHARING: Sharing = 'nothing';
export type MemberStatus = 'active' | 'invited' | 'listed' | 'declined' | 'left';
export type FamilyMember = { id: string; userId: string | null; name: string; relationship: Relationship; status: MemberStatus; sharing: Sharing; leadMayEdit: boolean };
export type Family = { id: string; name: string; leadUserId: string };

export const STATUS_LABELS: Record<MemberStatus, string> = { active: 'Joined', invited: 'Invited, not joined yet', listed: 'Listed without a login', declined: 'Declined', left: 'Left the family' };

export function isActiveMember(members: FamilyMember[], userId: string) { return members.some(m => m.userId === userId && m.status === 'active'); }
/** Only the family lead adds, removes or renames. */
export function canManageFamily(family: Family, userId: string) { return family.leadUserId === userId; }

/** What the viewer may see of one member. Only joined adults can share, and only by their own choice. */
export function visibilityFor(viewerUserId: string, member: FamilyMember): Sharing {
  if (member.userId && member.userId === viewerUserId) return 'everything';
  if (member.status !== 'active' || !member.userId) return 'nothing';
  return member.sharing;
}
/** The lead may add or correct another adult's records only while that adult allows it. */
export function leadMayEditFor(family: Family, actorUserId: string, member: FamilyMember) {
  return family.leadUserId === actorUserId && member.status === 'active' && Boolean(member.userId) && member.userId !== actorUserId && member.leadMayEdit;
}
/** A person changes only their own sharing; a new choice never applies to anyone else. */
export function maySetSharing(actorUserId: string, member: FamilyMember) { return member.status === 'active' && member.userId === actorUserId; }
export function addMemberStatus(input: { email: string | null }): MemberStatus { return input.email ? 'invited' : 'listed'; }
/** The lead cannot leave while others remain; they hand the lead to another joined adult first. */
export function leaveBlocker(family: Family, members: FamilyMember[], userId: string): string | null {
  if (family.leadUserId !== userId) return null;
  return members.some(m => m.status === 'active' && m.userId !== userId) ? 'Choose another family lead before you leave.' : null;
}

export type MemberData = { totals: { currency: string; valueCents: number; missingValues: number }[]; debts: { name: string; currency: string; amount_cents: number }[]; lines: { key: string; name: string; holder: string; assetClass: string; currency: string; valueCents: number | null; counted: boolean }[] };
export type FamilyMemberView = { member: FamilyMember; visibility: Sharing; worth: NetWorthRow[]; items: (MemberData['lines'][number] & { group: string })[]; debts: MemberData['debts'] };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The family picture for one viewer. Members who share nothing add no amounts; totals-only members add
 * their totals without items. Same-named items recorded by two members are flagged, never removed.
 */
export function familyPicture(viewerUserId: string, members: FamilyMember[], data: Map<string, MemberData>) {
  const views: FamilyMemberView[] = members.filter(m => m.status === 'active' || m.status === 'invited' || m.status === 'listed').map(member => {
    const visibility = visibilityFor(viewerUserId, member);
    const d = visibility === 'nothing' ? undefined : data.get(member.id);
    return {
      member, visibility,
      worth: d ? netWorth(d.totals, d.debts) : [],
      items: d && visibility === 'everything' ? d.lines.map(l => ({ ...l, group: groupLabelFor(l.assetClass) })) : [],
      debts: d && visibility === 'everything' ? d.debts : [],
    };
  });
  const currencies = [...new Set(views.flatMap(v => v.worth.map(w => w.currency)))].sort();
  const totals: NetWorthRow[] = currencies.map(currency => {
    const rows = views.flatMap(v => v.worth.filter(w => w.currency === currency));
    return { currency, ownCents: rows.reduce((n, r) => n + r.ownCents, 0), oweCents: rows.reduce((n, r) => n + r.oweCents, 0), netCents: rows.reduce((n, r) => n + r.netCents, 0), missingValues: rows.reduce((n, r) => n + r.missingValues, 0) };
  });
  const seen = new Map<string, { name: string; members: Set<string> }>();
  for (const v of views) for (const i of v.items) {
    if (!i.counted) continue;
    const k = `${norm(i.name)}|${i.currency}`;
    const e = seen.get(k) ?? { name: i.name, members: new Set<string>() };
    e.members.add(v.member.name); seen.set(k, e);
  }
  const possibleDoubles = [...seen.values()].filter(e => e.members.size > 1).map(e => ({ name: e.name, members: [...e.members] }));
  const notSharing = views.filter(v => v.member.status === 'active' && v.visibility === 'nothing').map(v => v.member.name);
  return { views, totals, possibleDoubles, notSharing };
}
