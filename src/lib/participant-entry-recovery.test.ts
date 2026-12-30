import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null as any, writes: [] as any[], editable: true }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from: (table: string) => state.db.from(table),
  auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: id === 'helper' ? 'helper@example.com' : 'other@example.com' } } }) } },
} }));
vi.mock('@/lib/investor-onboarding.server', () => ({
  onboardingActor: async (id: string) => ({ userId: id, isStaff: true, managedOfferingIds: [] }),
  forbid: (message: string) => { throw new Error(message); },
}));
vi.mock('@/lib/manager-edit-window.server', () => ({ investorEditWindow: async () => state.editable }));
import { activePreparer, contactWorkspace, listParticipants, liveSignerOrControlPersonEntry, myParticipantAssignments, preparerWorkspace } from './onboarding-participants.server';

const old = { id: 'old', onboarding_id: 'trust', offering_id: 'fund', role: 'contact', email: 'helper@example.com', full_name: 'Fictional Trustee', status: 'removed', removed_at: '2026-11-25', token: 'old-token', user_id: 'helper' };
const current = { ...old, id: 'current', role: 'preparer', status: 'active', removed_at: null, token: 'current-token' };
function fixture(options: { participants?: any[]; investment?: Record<string, unknown>; listed?: boolean; profileType?: string; taxIdLast4?: string | null; persons?: any[]; relationships?: any[] } = {}) {
  const rows: Record<string, any[]> = {
    onboarding_participants: options.participants ?? [old, current],
    investor_onboardings: [{ id: 'trust', offering_id: 'fund', stage: 'signature', removed_at: null, merged_into_onboarding_id: null, investment_profile_id: 'profile', funded_amount_cents: 5_000_000, persons: { legal_first_name: 'Fictional', legal_last_name: 'Investor' }, offerings: { name: 'Fictional Fund' }, investment_profiles: { profile_type: options.profileType ?? 'trust', legal_name: 'Fictional Family Trust' }, ...options.investment }],
    investment_profiles: [{ id: 'profile', profile_type: options.profileType ?? 'trust', legal_name: 'Fictional Family Trust', details: {}, tax_id_last4: options.taxIdLast4 ?? null }],
    persons: options.persons ?? [],
    investment_profile_relationships: options.relationships ?? (options.listed === false ? [] : [{ id: 'relationship', profile_id: 'profile', person_id: 'p-helper', status: 'active', role: 'trustee', is_authorized_signer: false, amendment_contract_only: false, persons: { user_id: 'helper', email: 'helper@example.com', legal_first_name: 'Fictional', legal_last_name: 'Trustee' } }]),
  };
  return { from(table: string) {
    let data = rows[table] ?? [];
    const chain: any = {
      select: () => chain, order: () => chain, limit: () => chain,
      eq: (key: string, value: unknown) => { data = data.filter(r => r[key] === value); return chain; },
      neq: (key: string, value: unknown) => { data = data.filter(r => r[key] !== value); return chain; },
      in: (key: string, values: unknown[]) => { data = data.filter(r => values.includes(r[key])); return chain; },
      ilike: (key: string, pattern: string) => {
        const literal = pattern.replace(/\\([%_\\])/g, '$1').toLowerCase();
        data = data.filter(r => String(r[key] ?? '').toLowerCase() === literal);
        return chain;
      },
      not: (key: string, op: string, raw: string) => {
        if (op === 'in') {
          const banned = raw.replace(/^\(|\)$/g, '').split(',');
          data = data.filter(r => !banned.includes(String(r[key] ?? '')));
        }
        return chain;
      },
      is: (key: string, value: unknown) => { data = data.filter(r => (r[key] ?? null) === value); return chain; },
      update: (value: unknown) => { state.writes.push(value); return chain; },
      maybeSingle: async () => ({ data: data[0] ?? null, error: null }),
      then: (resolve: any) => resolve({ data, error: null }),
    };
    return chain;
  } };
}

beforeEach(() => { state.db = fixture(); state.writes = []; state.editable = true; });
describe('current paperwork access across Home and old contact entry', () => {
  it('Home shows only the live preparer and opens their current paperwork link', async () => {
    expect(await myParticipantAssignments('helper')).toEqual([expect.objectContaining({ id: 'current', role: 'preparer', roleLabel: 'Prepares details', href: '/onboard/prepare/current-token' })]);
  });
  it('an old removed contact link redirects using an existing current grant without restoring the old row', async () => {
    expect(await contactWorkspace('helper', 'old-token')).toEqual({ kind: 'preparer', prepareToken: 'current-token' });
    expect(state.writes).toEqual([]);
  });
  it('removed access alone never permits entry', async () => {
    state.db = fixture({ participants: [old] });
    await expect(contactWorkspace('helper', 'old-token')).rejects.toThrow('access has ended');
    await expect(activePreparer('helper', 'old')).rejects.toThrow('access has ended');
  });
  it('neither another email nor another bound login may use the link', async () => {
    await expect(contactWorkspace('other', 'old-token')).rejects.toThrow('account this invitation');
    state.db = fixture({ participants: [{ ...old, user_id: 'other' }, current] });
    await expect(contactWorkspace('helper', 'old-token')).rejects.toThrow('account this invitation');
  });
  it('a preparer assigned to another investment does not restore this investment', async () => {
    state.db = fixture({ participants: [old, { ...current, onboarding_id: 'other-investment' }] });
    await expect(contactWorkspace('helper', 'old-token')).rejects.toThrow('access has ended');
  });
  it('declined, cancelled, removed and merged investments stay unavailable', async () => {
    for (const investment of [{ stage: 'declined' }, { stage: 'cancelled' }, { removed_at: '2026-11-25' }, { merged_into_onboarding_id: 'other' }]) {
      state.db = fixture({ investment });
      await expect(contactWorkspace('helper', 'old-token')).rejects.toThrow('access has ended');
      await expect(activePreparer('helper', 'current')).rejects.toThrow('access has ended');
    }
  });
  it('lists an entitled trustee as preparing while keeping the recorded contact role intact', async () => {
    state.db = fixture({ participants: [{ ...current, role: 'contact' }] });
    const result = await listParticipants('staff', 'trust');
    expect(result.participants).toEqual([expect.objectContaining({ role: 'contact', canPrepare: true, roleLabel: 'Prepares details' })]);
    expect(await contactWorkspace('helper', 'current-token')).toEqual({ kind: 'preparer', prepareToken: 'current-token' });
  });
  it('a contact not listed on the trust still gets only a view', async () => {
    state.db = fixture({ participants: [{ ...current, role: 'contact' }], listed: false });
    const result = await contactWorkspace('helper', 'current-token');
    expect(result.kind).toBe('contact');
    expect(result.prepareToken).toBeNull();
    expect((await listParticipants('staff', 'trust')).participants[0]).toMatchObject({ canPrepare: false, roleLabel: 'Point of contact (view only)' });
  });
  it('keeps funded but unsigned paperwork editable in the preparer workspace', async () => {
    const workspace = await preparerWorkspace('helper', 'current-token');
    expect(workspace).toMatchObject({ onboardingId: 'trust', participantId: 'current', editable: true });
  });
  it('keeps only a missing tax ID editable after the ordinary edit window', async () => {
    state.editable = false;
    const workspace = await preparerWorkspace('helper', 'current-token');
    expect(workspace).toMatchObject({ editable: false, taxIdEditable: true });
  });
  it('does not reopen a saved tax ID after the ordinary edit window', async () => {
    state.editable = false;
    state.db = fixture({ taxIdLast4: '6789' });
    const workspace = await preparerWorkspace('helper', 'current-token');
    expect(workspace).toMatchObject({ editable: false, taxIdEditable: false });
  });
  it('fails on ambiguous current invitations rather than guessing one', async () => {
    state.db = fixture({ participants: [old, current, { ...current, id: 'second', token: 'second-token' }] });
    await expect(contactWorkspace('helper', 'old-token')).rejects.toThrow('More than one');
  });
});

describe('control person and signer account entry', () => {
  it('recognizes an active signer invitation on a live investment without writes', async () => {
    state.db = fixture({ participants: [{ ...current, role: 'signer', email: 'signer@example.test', status: 'invited' }] });
    expect(await liveSignerOrControlPersonEntry('signer@example.test')).toBe(true);
    expect(await liveSignerOrControlPersonEntry('uninvited@example.test')).toBe(false);
    expect(state.writes).toEqual([]);
  });
  it('recognizes a listed control person on a live investment and blocks passive owners or cancelled investments', async () => {
    const person = { id: 'p-ctrl', email: 'control_person@example.test', merged_into_person_id: null };
    const rel = { id: 'rel-1', profile_id: 'profile', person_id: 'p-ctrl', status: 'active', role: 'control_person', is_authorized_signer: false, amendment_contract_only: false };
    state.db = fixture({ participants: [], persons: [person], relationships: [rel] });
    expect(await liveSignerOrControlPersonEntry('control_person@example.test')).toBe(true);
    expect(await liveSignerOrControlPersonEntry('controlXperson@example.test')).toBe(false);
    state.db = fixture({ participants: [], persons: [person], relationships: [{ ...rel, role: 'beneficial_owner' }] });
    expect(await liveSignerOrControlPersonEntry('control_person@example.test')).toBe(false);
    state.db = fixture({ participants: [], persons: [person], relationships: [rel], investment: { stage: 'cancelled' } });
    expect(await liveSignerOrControlPersonEntry('control_person@example.test')).toBe(false);
    expect(state.writes).toEqual([]);
  });
});