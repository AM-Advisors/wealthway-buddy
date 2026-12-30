import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  isStaff: false,
  kind: 'tax_form',
  fund: 'fund-a',
  status: 'new',
  fileName: 'Stacy Vince W9s.pdf',
  rpcError: null as { message: string } | null,
  ops: [] as string[],
  writes: [] as { table: string; patch: any }[],
  inserts: [] as { table: string; row: any }[],
  rpcs: [] as { name: string; args: any }[],
  removed: [] as string[],
}));

vi.mock('./fund-setup.server', () => ({ setupActor: async () => ({ isStaff: state.isStaff, offeringIds: ['fund-a'] }), forbid: (m: string) => { throw new Error(m); } }));
const decide = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock('./accreditation-review.server', () => ({ decideOnboardingProof: decide }));
vi.mock('./reviewer-activity.server', () => ({ logReviewerActivity: vi.fn() }));
const reconcile = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/lib/investor-onboarding.server', () => ({ reconcileReadinessForSubjects: reconcile, reconcileInvestmentReadiness: vi.fn(async () => undefined) }));

vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  rpc: async (name: string, args: any) => {
    state.ops.push('rpc:' + name);
    state.rpcs.push({ name, args });
    if (state.rpcError) return { data: null, error: state.rpcError };
    return { data: { removed: true }, error: null };
  },
  from: (table: string) => {
    const q: any = {
      // Inserts and deletes are awaited by the caller, so the builder must resolve like a query.
      then: (onFulfilled: any, onRejected: any) => Promise.resolve({ data: null, error: null }).then(onFulfilled, onRejected),
      select: () => q,
      eq: () => q,
      update: (patch: any) => { state.writes.push({ table, patch }); return q; },
      insert: (row: any) => { state.ops.push('insert:' + table); state.inserts.push({ table, row }); return q; },
      maybeSingle: async () => ({ data: table === 'investor_documents'
        ? { id: 'doc', offering_id: state.fund, onboarding_id: 'ob', application_id: null, investment_profile_id: 'profile', user_id: 'investor', uploaded_by: 'manager', doc_kind: state.kind, review_status: state.status, file_name: state.fileName, storage_path: 'investor/investor/ob/stacy-vince-w9s.pdf' }
        : { id: 'ob', offering_id: state.fund, investment_profile_id: 'profile', investor_user_id: 'investor', removed_at: null } }),
    };
    return q;
  },
  storage: { from: () => ({ remove: async (paths: string[]) => { state.ops.push('storage:remove'); state.removed.push(...paths); return { error: null }; } }) },
} }));

import { reviewInvestorUpload, removeInvestorUpload } from './investor-upload-review.server';

describe('manager uploaded document review', () => {
  beforeEach(() => { state.isStaff = false; state.kind = 'tax_form'; state.fund = 'fund-a'; state.status = 'new'; state.fileName = 'Stacy Vince W9s.pdf'; state.rpcError = null; state.ops = []; state.writes = []; state.inserts = []; state.rpcs = []; state.removed = []; });
  it('allows the manager to approve their own uploaded signed tax copy without certifying tax or signing', async () => {
    await reviewInvestorUpload('manager', { id: 'doc', status: 'accepted' });
    expect(state.writes).toHaveLength(1);
    expect(state.writes[0]?.table).toBe('investor_documents');
    expect(state.writes[0]?.patch.review_status).toBe('accepted');
    expect(state.writes[0]?.patch.reviewed_by).toBe('manager');
  });
  it('denies an unrelated fund', async () => { state.fund = 'fund-b'; await expect(reviewInvestorUpload('manager', { id: 'doc', status: 'accepted' })).rejects.toThrow(/do not manage/); expect(state.writes).toEqual([]); });
  it.each(['identification', 'proof_of_address', 'bank_letter'])('keeps %s on its dedicated protected path', async kind => { state.kind = kind; await expect(reviewInvestorUpload('manager', { id: 'doc', status: 'accepted' })).rejects.toThrow(/dedicated/); expect(state.writes).toEqual([]); });
  it('keeps reviewed originals unchanged', async () => { state.status = 'accepted'; await expect(reviewInvestorUpload('manager', { id: 'doc', status: 'accepted' })).rejects.toThrow(/already been reviewed/); expect(state.writes).toEqual([]); });
  it('requires an explanation when requesting more', async () => { await expect(reviewInvestorUpload('manager', { id: 'doc', status: 'needs_followup' })).rejects.toThrow(/Explain/); expect(state.writes).toEqual([]); });
  it('routes accreditation proof approval to the accreditation decision', async () => { state.kind = 'accreditation_proof'; await reviewInvestorUpload('manager', { id: 'doc', status: 'accepted' }); expect(decide).toHaveBeenCalledWith('manager', { documentId: 'doc', decision: 'approved', notes: '' }); expect(state.writes).toEqual([]); });
});

describe('removing a mistakenly uploaded copy', () => {
  beforeEach(() => { state.isStaff = true; state.kind = 'tax_form'; state.fund = 'fund-a'; state.status = 'new'; state.fileName = 'Stacy Vince W9s.pdf'; state.rpcError = null; state.ops = []; state.writes = []; state.inserts = []; state.rpcs = []; state.removed = []; reconcile.mockClear(); });

  it('refuses without a written reason and keeps the file', async () => {
    await expect(removeInvestorUpload('staff', { id: 'doc', reason: '' })).rejects.toThrow(/reason is required/i);
    expect(state.rpcs).toEqual([]);
    expect(state.removed).toEqual([]);
  });

  it('refuses fund managers even on their own fund and keeps the file', async () => {
    state.isStaff = false;
    await expect(removeInvestorUpload('manager', { id: 'doc', reason: 'uploaded to the wrong investor' })).rejects.toThrow(/Only Harmonious staff/);
    expect(state.rpcs).toEqual([]);
    expect(state.removed).toEqual([]);
  });

  it('deletes and logs atomically via the database action before removing storage and refreshing readiness', async () => {
    await removeInvestorUpload('staff', { id: 'doc', reason: 'This file belongs to a different investor.' });
    expect(state.rpcs).toEqual([{
      name: 'remove_investor_document',
      args: { _document_id: 'doc', _actor_id: 'staff', _reason: 'This file belongs to a different investor.' },
    }]);
    expect(state.ops.indexOf('rpc:remove_investor_document')).toBe(0);
    expect(state.ops.indexOf('storage:remove')).toBeGreaterThan(0);
    expect(state.removed).toEqual(['investor/investor/ob/stacy-vince-w9s.pdf']);
    expect(reconcile).toHaveBeenCalledWith({ investmentProfileId: 'profile' }, 'profile_document_removed');
  });

  it('removes a copy that was already approved, since a mistaken tax form must stop counting', async () => {
    state.status = 'completed_outside';
    await removeInvestorUpload('staff', { id: 'doc', reason: 'wrong investor' });
    expect(state.rpcs).toHaveLength(1);
    expect(state.removed).toEqual(['investor/investor/ob/stacy-vince-w9s.pdf']);
  });

  it('refuses a file linked as evidence on a party amendment without touching storage or activity', async () => {
    state.rpcError = { message: 'evidence_on_party_amendment' };
    await expect(removeInvestorUpload('staff', { id: 'doc', reason: 'uploaded to the wrong investor' })).rejects.toThrow(/party amendment/i);
    expect(state.removed).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('keeps storage and writes no activity events when deletion fails', async () => {
    state.rpcError = { message: 'unexpected error' };
    await expect(removeInvestorUpload('staff', { id: 'doc', reason: 'uploaded to the wrong investor' })).rejects.toThrow(/could not be removed/i);
    expect(state.removed).toEqual([]);
    expect(state.inserts).toEqual([]);
  });
});
