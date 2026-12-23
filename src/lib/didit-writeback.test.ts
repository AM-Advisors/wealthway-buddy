import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>, writes: [] as { table: string; patch: any }[],
  failPersonWrite: false, failEventWrite: false,
  fetch: vi.fn(), reconcile: vi.fn(), tax: vi.fn(), notify: vi.fn(),
}));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    let rows = [...(state.tables[table] ?? [])];
    let operation = 'read'; let patch: any = null; let max = Infinity;
    const q: any = {
      select: () => q,
      eq: (key: string, value: any) => { rows = rows.filter(r => (key === 'payload->>workflow_id' ? r.payload?.workflow_id : r[key]) === value); return q; },
      is: (key: string, value: any) => { rows = rows.filter(r => (r[key] ?? null) === value); return q; },
      in: (key: string, values: any[]) => { rows = rows.filter(r => values.includes(r[key])); return q; },
      not: (key: string, _operator: string, value: any) => { rows = rows.filter(r => (r[key] ?? null) !== value); return q; },
      like: () => q,
      or: () => { rows = rows.filter(r => !r.processed_at || r.error); return q; },
      order: (key: string, options: { ascending: boolean } = { ascending: true }) => { rows.sort((a, b) => String(a[key] ?? '').localeCompare(String(b[key] ?? '')) * (options.ascending ? 1 : -1)); return q; },
      limit: (n: number) => { max = n; return q; },
      update: (value: any) => { operation = 'update'; patch = value; return q; },
      insert: (value: any) => { operation = 'insert'; patch = value; return q; },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: (v: any) => void) => {
        const error = operation === 'update' && ((table === 'persons' && state.failPersonWrite) || (table === 'didit_webhook_events' && state.failEventWrite)) ? { message: 'synthetic write failure' } : null;
        if (!error && operation !== 'read') {
          state.writes.push({ table, patch });
          if (operation === 'update') rows.forEach(r => Object.assign(r, patch));
          else (state.tables[table] ??= []).push(...(Array.isArray(patch) ? patch : [patch]));
        }
        return Promise.resolve({ data: rows.slice(0, max), error }).then(resolve);
      },
    };
    return q;
  },
} }));
vi.mock('@/lib/didit.server', () => ({ fetchDiditSessionDecision: state.fetch }));
vi.mock('@/lib/investor-onboarding.server', () => ({ reconcileInvestmentReadiness: state.reconcile }));
vi.mock('@/lib/verified-tax-identifier.server', () => ({ captureVerifiedTaxIdentifiers: state.tax }));
vi.mock('@/lib/ops-slack-notify.server', () => ({ notifyVerificationConfirmation: state.notify, notifyComplianceClear: state.notify }));
vi.mock('@/lib/client-work-notify.server', () => ({ notifyFundManagers: state.notify }));
import { autoApplyDiditForOnboarding, autoApplyDiditSession, reconcileUnappliedDiditSessions } from './didit-auto-apply.server';
import { autoLinkFundSessions } from './fund-verification-link.server';

const sid = '11111111-1111-4111-8111-111111111111';
const payload = () => ({ session_id: sid, status: 'Approved', _harmonious_full_payload_verified: true,
  decision: { status: 'Approved', id_verifications: [{ status: 'Approved', first_name: 'Taylor', last_name: 'Example' }], aml_screenings: [{ status: 'Approved', hits: [] }] },
});
const person = () => state.tables['persons']?.[0];
const event = () => state.tables['didit_webhook_events']?.[0];
beforeEach(() => {
  vi.clearAllMocks();
  state.failPersonWrite = false; state.failEventWrite = false;
  state.writes = [];
  state.fetch.mockResolvedValue(null); state.tax.mockResolvedValue({ filled: 0 }); state.reconcile.mockResolvedValue(undefined);
  state.tables = {
    investor_onboardings: [{ id: 'investment', offering_id: 'fund', person_id: 'person', investment_profile_id: 'profile', questionnaire_didit_session_id: sid, removed_at: null }],
    persons: [{ id: 'person', user_id: null, legal_first_name: 'Taylor', legal_last_name: 'Example', kyc_status: 'not_started', aml_status: 'not_started' }],
    didit_webhook_events: [{ event_id: 'event', session_id: sid, webhook_type: 'status.updated', status: 'Approved', payload: payload(), received_at: '2026-12-01T20:00:00Z', processed_at: null, error: null, application_id: null }],
  };
});
describe('manual no-login verification write-back and recovery', () => {
  it('applies the signed delivered approval without any provider fetch or login', async () => {
    expect(await autoApplyDiditSession(sid, payload())).toEqual({ linked: 1, applied: 1, failed: 0 });
    expect(person()).toMatchObject({ user_id: null, kyc_status: 'approved', aml_status: 'approved' });
    expect(state.fetch).not.toHaveBeenCalled();
    expect(state.reconcile).toHaveBeenCalledWith('investment', { actorUserId: null, trigger: 'didit_auto_apply' });
    expect(state.tables['investor_record_changes']?.some(r => r.field === 'kyc_status' && r.new_value === 'approved')).toBe(true);
  });
  it('uses stored fully signed evidence to recover a missed approval', async () => {
    expect(await reconcileUnappliedDiditSessions()).toEqual({ attempted: 1, applied: 1, pending: 0 });
    expect(person()?.kyc_status).toBe('approved');
    expect(event()?.processed_at).toBeTruthy(); expect(event()?.error).toBeNull();
    expect(state.fetch).not.toHaveBeenCalled();
  });
  it('does not trust legacy or simple-signature stored identity fields', async () => {
    delete event()?.payload._harmonious_full_payload_verified;
    expect((await autoApplyDiditForOnboarding('investment')).applied).toBe(false);
    expect(state.fetch).toHaveBeenCalledWith(sid); expect(person()?.kyc_status).toBe('not_started');
  });
  it('does not apply review or an unapproved identity document', async () => {
    const review = payload(); review.status = 'In Review'; review.decision.status = 'In Review';
    expect((await autoApplyDiditSession(sid, review)).applied).toBe(0);
    const invalidId = payload(); const id = invalidId.decision.id_verifications[0]; if (id) id.status = 'In Review';
    expect((await autoApplyDiditSession(sid, invalidId)).applied).toBe(0);
    expect(person()?.kyc_status).toBe('review'); expect(person()?.kyc_verified_at ?? null).toBeNull();
  });
  it('keeps failed writes pending and retries the same event successfully', async () => {
    state.failPersonWrite = true;
    expect((await reconcileUnappliedDiditSessions()).pending).toBe(1);
    expect(event()?.error).toBe('manual_verification_write_incomplete'); expect(person()?.kyc_status).toBe('not_started');
    state.failPersonWrite = false;
    expect((await reconcileUnappliedDiditSessions()).applied).toBe(1);
    expect(person()?.kyc_status).toBe('approved'); expect(event()?.error).toBeNull();
  });
  it('does not guess a person before a link exists; late exact linking then recovers', async () => {
    const ob = state.tables['investor_onboardings']?.[0]; if (ob) ob.questionnaire_didit_session_id = null;
    expect((await reconcileUnappliedDiditSessions()).pending).toBe(1); expect(person()?.kyc_status).toBe('not_started');
    if (ob) ob.questionnaire_didit_session_id = sid;
    expect((await autoApplyDiditForOnboarding('investment')).applied).toBe(true); expect(person()?.kyc_status).toBe('approved');
  });
  it('does not apply a second session or removed investment', async () => {
    expect(await autoApplyDiditSession('different', payload())).toEqual({ linked: 0, applied: 0, failed: 0 });
    const ob = state.tables['investor_onboardings']?.[0]; if (ob) ob.removed_at = '2026-12-01';
    expect((await autoApplyDiditSession(sid, payload())).applied).toBe(0); expect(person()?.kyc_status).toBe('not_started');
  });
  it('retries readiness after a partial success without duplicating status-change history', async () => {
    state.reconcile.mockRejectedValueOnce(new Error('synthetic readiness failure'));
    expect((await reconcileUnappliedDiditSessions()).pending).toBe(1); expect(person()?.kyc_status).toBe('approved');
    const count = state.tables['investor_record_changes']?.length;
    expect((await reconcileUnappliedDiditSessions()).pending).toBe(0);
    expect(state.tables['investor_record_changes']?.length).toBe(count); expect(state.reconcile).toHaveBeenCalledTimes(2);
  });
  it('keeps provider-approved screening approved with an unresolved match and retains its evidence', async () => {
    const p: any = payload(); p.decision.aml_screenings = [{ status: 'Approved', hits: [{ caption: 'Taylor Example', match: true, review_status: 'Unreviewed' }] }];
    await autoApplyDiditSession(sid, p);
    expect(person()?.kyc_status).toBe('approved'); expect(person()?.aml_status).toBe('approved');
    expect(state.tables['person_kyc_requests']?.[0]?.result_summary).toMatchObject({ amlHits: 1, amlAutomatic: false });
  });
  it('leaves unresolved screening in review', async () => {
    const p: any = payload(); p.decision.aml_screenings = [{ status: 'In Review', hits: [{ caption: 'Taylor Example', match: true, review_status: 'Unreviewed' }] }];
    await autoApplyDiditSession(sid, p);
    expect(person()?.kyc_status).toBe('approved'); expect(person()?.aml_status).toBe('review');
  });
  it('does not auto-clear provider review when a match has a different birth year', async () => {
    const p: any = payload();
    p.decision.id_verifications[0].date_of_birth = '1970-01-01';
    p.decision.id_verifications[0].nationality = 'US';
    p.decision.aml_screenings = [{ status: 'In Review', hits: [{ caption: 'Different Taylor', match: true, properties: { birthDate: ['1950'], country: ['US'] } }] }];
    await autoApplyDiditSession(sid, p);
    expect(person()?.aml_status).toBe('review');
  });
  it('recovers a missed In Review event to review status without approving', async () => {
    const e = event()!; const p = payload(); p.status = 'In Review'; p.decision.status = 'In Review'; e.status = 'In Review'; e.payload = p;
    expect(await reconcileUnappliedDiditSessions()).toEqual({ attempted: 1, applied: 0, pending: 0 });
    expect(person()?.kyc_status).toBe('review'); expect(person()?.kyc_verified_at ?? null).toBeNull(); expect(event()?.error).toBeNull();
  });
  it('never acknowledges recovery when its delivery log cannot save', async () => {
    state.failEventWrite = true;
    await expect(reconcileUnappliedDiditSessions()).rejects.toThrow('verification_recovery_log_failed');
  });
  it('does not clear a separate account-check failure after manual write-back', async () => {
    const e = event(); if (e) e.error = 'account_verification_processing_failed';
    expect((await reconcileUnappliedDiditSessions()).pending).toBe(1);
    expect(person()?.kyc_status).toBe('approved'); expect(event()?.error).toBe('account_verification_processing_failed');
  });
  it('uses newer review evidence rather than replaying an older approved event', async () => {
    const p = payload(); p.status = 'In Review'; p.decision.status = 'In Review';
    state.tables['didit_webhook_events']?.push({ event_id: 'later', session_id: sid, webhook_type: 'status.updated', status: 'In Review', payload: p, received_at: '2026-12-01T21:00:00Z' });
    expect((await reconcileUnappliedDiditSessions()).applied).toBe(0); expect(person()?.kyc_status).toBe('review');
  });
  it('keeps fund follow-up open when a late-linked approval fails to write', async () => {
    state.tables['offerings'] = [{ id: 'fund', name: 'Example Fund', didit_workflow_id: 'workflow' }];
    const ob = state.tables['investor_onboardings']?.[0]; if (ob) ob.questionnaire_didit_session_id = null;
    const e = event(); if (e) { e.payload.workflow_id = 'workflow'; e.decision = e.payload.decision; }
    state.tables['staff_tasks'] = [{ id: 'task', offering_id: 'fund', source_ref: `verification_link:${sid}`, status: 'open' }];
    state.failPersonWrite = true;
    expect((await autoLinkFundSessions('fund', { onlyOnboardingId: 'investment' })).linked).toBe(1);
    expect(ob?.questionnaire_didit_session_id).toBe(sid);
    expect(person()?.kyc_status).toBe('not_started');
    expect(state.tables['staff_tasks']?.[0]?.status).toBe('open');
  });
});