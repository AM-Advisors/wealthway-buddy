import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARING, addMemberStatus, canManageFamily, familyPicture, leadMayEditFor, leaveBlocker, maySetSharing, visibilityFor, type FamilyMember, type MemberData } from './family-portfolio';

const fam = { id: 'f', name: 'Smith', leadUserId: 'u-lead' };
const m = (o: Partial<FamilyMember>): FamilyMember => ({ id: 'm', userId: 'u', name: 'Member', relationship: 'spouse', status: 'active', sharing: 'nothing', leadMayEdit: false, ...o });
const data = (own: number, owe: number, lines: MemberData['lines'] = []): MemberData => ({ totals: [{ currency: 'USD', valueCents: own, missingValues: 0 }], debts: owe ? [{ name: 'Loan', currency: 'USD', amount_cents: owe }] : [], lines });
const item = (key: string, name: string, valueCents: number): MemberData['lines'][number] => ({ key, name, holder: 'You', assetClass: 'real_estate', currency: 'USD', valueCents, counted: true });

describe('family portfolio rules', () => {
  it('shares nothing until the person switches it on themselves', () => {
    expect(DEFAULT_SHARING).toBe('nothing');
    expect(visibilityFor('u-lead', m({ userId: 'u-a', sharing: 'nothing' }))).toBe('nothing');
    expect(visibilityFor('u-lead', m({ userId: 'u-a', sharing: 'totals' }))).toBe('totals');
    expect(visibilityFor('u-a', m({ userId: 'u-a', sharing: 'nothing' }))).toBe('everything');
    expect(visibilityFor('u-lead', m({ userId: 'u-a', sharing: 'everything', status: 'invited' }))).toBe('nothing');
    expect(visibilityFor('u-lead', m({ userId: 'u-a', sharing: 'everything', status: 'left' }))).toBe('nothing');
  });

  it('only the person changes their own sharing, even the lead cannot', () => {
    const a = m({ userId: 'u-a' });
    expect(maySetSharing('u-a', a)).toBe(true);
    expect(maySetSharing('u-lead', a)).toBe(false);
    expect(maySetSharing('u-a', m({ userId: 'u-a', status: 'invited' }))).toBe(false);
  });

  it('the lead edits another adult only while that adult allows it', () => {
    expect(leadMayEditFor(fam, 'u-lead', m({ userId: 'u-a', leadMayEdit: true }))).toBe(true);
    expect(leadMayEditFor(fam, 'u-lead', m({ userId: 'u-a', leadMayEdit: false }))).toBe(false);
    expect(leadMayEditFor(fam, 'u-b', m({ userId: 'u-a', leadMayEdit: true }))).toBe(false);
    expect(leadMayEditFor(fam, 'u-lead', m({ userId: 'u-a', leadMayEdit: true, status: 'left' }))).toBe(false);
    expect(leadMayEditFor(fam, 'u-lead', m({ userId: null, leadMayEdit: true, status: 'listed' }))).toBe(false);
  });

  it('only the lead manages the family, and cannot leave others without a lead', () => {
    expect(canManageFamily(fam, 'u-lead')).toBe(true);
    expect(canManageFamily(fam, 'u-a')).toBe(false);
    expect(leaveBlocker(fam, [m({ userId: 'u-lead' }), m({ userId: 'u-a' })], 'u-lead')).toBe('Choose another family lead before you leave.');
    expect(leaveBlocker(fam, [m({ userId: 'u-lead' })], 'u-lead')).toBeNull();
    expect(leaveBlocker(fam, [m({ userId: 'u-lead' }), m({ userId: 'u-a' })], 'u-a')).toBeNull();
    expect(addMemberStatus({ email: 'a@example.com' })).toBe('invited');
    expect(addMemberStatus({ email: null })).toBe('listed');
  });

  it('adds only what each person shares, hides items for totals only, and flags possible double entries', () => {
    const members = [
      m({ id: 'me', userId: 'u-lead', name: 'Dana', relationship: 'self' }),
      m({ id: 'all', userId: 'u-a', name: 'Alex', sharing: 'everything' }),
      m({ id: 'tot', userId: 'u-b', name: 'Blake', sharing: 'totals' }),
      m({ id: 'none', userId: 'u-c', name: 'Casey', sharing: 'nothing' }),
      m({ id: 'kid', userId: null, name: 'Robin', relationship: 'child', status: 'listed' }),
    ];
    const d = new Map<string, MemberData>([
      ['me', data(100_000_00, 20_000_00, [item('a', 'Lake House', 100_000_00)])],
      ['all', data(50_000_00, 0, [item('b', 'lake house', 50_000_00)])],
      ['tot', data(30_000_00, 5_000_00, [item('c', 'Secret', 30_000_00)])],
      ['none', data(999_000_00, 0, [item('d', 'Hidden', 999_000_00)])],
    ]);
    const p = familyPicture('u-lead', members, d);
    expect(p.totals).toEqual([{ currency: 'USD', ownCents: 180_000_00, oweCents: 25_000_00, netCents: 155_000_00, missingValues: 0 }]);
    expect(p.views.find(v => v.member.id === 'tot')?.items).toEqual([]);
    expect(p.views.find(v => v.member.id === 'tot')?.worth[0]?.netCents).toBe(25_000_00);
    expect(p.views.find(v => v.member.id === 'none')?.worth).toEqual([]);
    expect(p.notSharing).toEqual(['Casey']);
    expect(p.possibleDoubles).toEqual([{ name: 'Lake House', members: ['Dana', 'Alex'] }]);
  });
});
