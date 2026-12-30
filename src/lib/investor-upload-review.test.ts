import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  kind: 'tax_form',
  fund: 'fund-a',
  status: 'new',
  fileName: 'Stacy Vince W9s.pdf',
  ops: [] as string[],
  writes: [] as { table: string; patch: any }[],
  inserts: [] as { table: string; row: any }[],
  deletes: [] as { table: string; id: string }[],
  removed: [] as string[],
}));

vi.mock('./fund-setup.server', () => ({ setupActor: async () => ({ isStaff: false, offeringIds: ['fund-a'] }), forbid: (m: string) => { throw new Error(m); } }));
const decide = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock('./accreditation-review.server', () => ({ decideOnboardingProof: decide }));
vi.mock('./reviewer-activity.server', () => ({ logReviewerActivity: vi.fn() }));
const reconcile = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/lib/investor-onboarding.server', () => ({ reconcileReadinessForSubjects: reconcile, reconcileInvestmentReadiness: vi.fn(async () => undefined) }));

vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from: (table: string) => {
    const q: any = {
      // Inserts and deletes are awaited by the caller, so the builder must resolve like a query.
      then: (onFulfilled: any, onRejected: any) => Promise.resolve({ data: null, error: null }).then(onFulfilled, onRejected),
      select: () => q,
      eq: (_column: string, value: any) => { if (q._deleting) { state.ops.push('delete:' + table); state.deletes.push({ table, id: value }); } return q; },
      update: (patch: any) => { state.writes.push({ table, patch }); return q; },
      insert: (row: any) => { state.ops.push('insert:' + table); state.inserts.push({ table, row }); return q; },
      delete: () => { q._deleting = true; return q; },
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
  beforeEach(() => { state.kind = 'tax_form'; state.fund = 'fund-a'; state.status = 'new'; state.fileName = 'Stacy Vince W9s.pdf'; state.ops = []; state.writes = []; state.inserts = []; state.deletes = []; state.removed = []; });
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
  beforeEach(() => { state.kind = 'tax_form'; state.fund = 'fund-a'; state.status = 'new'; state.fileName = 'Stacy Vince W9s.pdf'; state.ops = []; state.writes = []; state.inserts = []; state.deletes = []; state.removed = []; reconcile.mockClear(); });

  it('refuses without a written reason and keeps the file', async () => {
    await expect(removeInvestorUpload('manager', { id: 'doc', reason: '' })).rejects.toThrow(/reason is required/i);
    expect(state.deletes).toEqual([]);
    expect(state.removed).toEqual([]);
  });

  it('refuses a fund the caller does not manage and keeps the file', async () => {
    state.fund = 'fund-b';
    await expect(removeInvestorUpload('manager', { id: 'doc', reason: 'uploaded to the wrong investor' })).rejects.toThrow(/do not manage/);
    expect(state.deletes).toEqual([]);
    expect(state.removed).toEqual([]);
  });

  it('records the file and the reason before anything is deleted', async () => {
    await removeInvestorUpload('manager', { id: 'doc', reason: 'This file belongs to a different investor.' });
    const audit = state.inserts.find((i) => i.table === 'reviewer_activity');
    expect(audit?.row.note).toBe('This file belongs to a different investor.');
    expect(audit?.row.metadata.fileName).toBe('Stacy Vince W9s.pdf');
    expect(audit?.row.metadata.documentId).toBe('doc');
    const recorded = state.ops.indexOf('insert:reviewer_activity');
    expect(recorded).toBeGreaterThanOrEqual(0);
    expect(state.ops.indexOf('delete:investor_documents')).toBeGreaterThan(recorded);
    expect(state.removed).toEqual(['investor/investor/ob/stacy-vince-w9s.pdf']);
    expect(reconcile).toHaveBeenCalledWith({ investmentProfileId: 'profile' }, 'profile_document_removed');
  });

  it('removes a copy that was already approved, since a mistaken tax form must stop counting', async () => {
    state.status = 'completed_outside';
    await removeInvestorUpload('manager', { id: 'doc', reason: 'wrong investor' });
    expect(state.deletes).toEqual([{ table: 'investor_documents', id: 'doc' }]);
  });

  it('keeps the file when the removal could not be recorded', async () => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    (supabaseAdmin as any).from = () => { throw new Error('audit unavailable'); };
    await expect(removeInvestorUpload('manager', { id: 'doc', reason: 'uploaded to the wrong investor' })).rejects.toThrow();
    expect(state.deletes).toEqual([]);
  });
});
