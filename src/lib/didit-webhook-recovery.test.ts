import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'node:crypto';

const state = vi.hoisted(() => ({
  events: [] as any[], manual: vi.fn(), account: vi.fn(), accountApply: vi.fn(), fetch: vi.fn(), company: vi.fn(), failLog: false,
}));
vi.mock('@tanstack/react-router', () => ({ createFileRoute: () => (options: any) => options }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from(table: string) {
    let key: string | null = null; let value: any = null; let update: any = null;
    const q: any = {
      select: () => q,
      eq: (k: string, v: any) => { key = k; value = v; return q; },
      insert: async (row: any) => {
        if (table !== 'didit_webhook_events') throw new Error('Unexpected write');
        if (state.events.some(e => e.event_id === row.event_id)) return { error: { code: '23505' } };
        state.events.push({ ...row, processed_at: null, error: null }); return { error: null };
      },
      update: (patch: any) => { update = patch; return q; },
      maybeSingle: async () => ({ data: state.events.find(e => key && e[key] === value) ?? null, error: null }),
      then: (resolve: (v: any) => void) => {
        if (!state.failLog && update) for (const e of state.events) if (key && e[key] === value) Object.assign(e, update);
        return Promise.resolve({ data: null, error: state.failLog ? { message: 'synthetic log outage' } : null }).then(resolve);
      },
    }; return q;
  },
} }));
vi.mock('@/lib/didit.server', async importOriginal => ({ ...await importOriginal<object>(), fetchDiditSessionDecision: state.fetch }));
vi.mock('@/lib/didit-auto-apply.server', () => ({ autoApplyDiditSession: state.manual }));
vi.mock('@/lib/account-kyc.server', () => ({ accountCheckByProviderRef: state.account, isAccountDecisionEvent: (kind: string) => kind === 'status.updated', applyAccountDecision: state.accountApply }));
vi.mock('@/lib/kyc-verification.server', () => ({ resolveVerification: async () => null, ensureVerification: vi.fn(), syncVerification: vi.fn() }));
vi.mock('@/lib/manager-alerts.server', () => ({ drainManagerAlerts: vi.fn() }));
vi.mock('@/lib/person-kyc-link.server', () => ({ applyPersonKycLinkSession: async () => ({ linked: 0, status: null }) }));
vi.mock('@/lib/entity-check.server', () => ({ applyCompanyCheckNotice: state.company }));
vi.mock('@/lib/fund-verification-link.server', () => ({ noteFundLinkSession: vi.fn() }));
import { Route } from '@/routes/api/public/webhooks/didit';

const sid = '11111111-1111-4111-8111-111111111111';
const secret = 'fictional-webhook-test-secret';
const body = () => ({ event_id: 'synthetic-event', session_id: sid, webhook_type: 'status.updated', status: 'Approved',
  decision: { status: 'Approved', id_verifications: [{ status: 'Approved', first_name: 'Taylor', last_name: 'Example' }], aml_screenings: [{ status: 'Approved', hits: [] }] },
});
const handler = (Route as any).server.handlers.POST;
function request(payload: any = body(), mode = 'raw') {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const raw = JSON.stringify(payload);
  const signed = mode === 'simple' ? `${timestamp}:${payload.session_id}:${payload.status}:${payload.webhook_type}` : raw;
  return new Request('http://localhost/api/public/webhooks/didit', { method: 'POST', body: raw,
    headers: { 'x-timestamp': timestamp, [mode === 'simple' ? 'x-signature-simple' : 'x-signature']: createHmac('sha256', secret).update(signed).digest('hex') },
  });
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv('DIDIT_WEBHOOK_SECRET', secret);
  state.events = []; state.failLog = false;
  state.manual.mockResolvedValue({ linked: 1, applied: 1, failed: 0 });
  state.account.mockResolvedValue(null); state.company.mockResolvedValue({ matched: false }); state.accountApply.mockResolvedValue(undefined); state.fetch.mockResolvedValue(null);
});
describe('authenticated verification callback lifecycle', () => {
  it('passes full signed evidence to manual write-back and records completion', async () => {
    expect((await handler({ request: request() })).status).toBe(200);
    expect(state.manual).toHaveBeenCalledWith(sid, expect.objectContaining({ session_id: sid, status: 'Approved', id_verifications: expect.any(Array) }));
    expect(state.events[0]).toMatchObject({ error: null, payload: { _harmonious_full_payload_verified: true } });
    expect(state.events[0]?.processed_at).toBeTruthy(); expect(state.fetch).not.toHaveBeenCalled();
  });
  it('keeps completed duplicate callbacks inert', async () => {
    await handler({ request: request() });
    expect(await (await handler({ request: request() })).json()).toEqual({ ok: true, duplicate: true });
    expect(state.manual).toHaveBeenCalledTimes(1); expect(state.events).toHaveLength(1);
  });
  it('retries a failed duplicate rather than losing the approval', async () => {
    state.manual.mockResolvedValueOnce({ linked: 1, applied: 0, failed: 1 });
    expect((await handler({ request: request() })).status).toBe(503);
    expect(state.events[0]?.error).toBe('manual_verification_write_incomplete');
    expect((await handler({ request: request() })).status).toBe(200);
    expect(state.events).toHaveLength(1); expect(state.manual).toHaveBeenCalledTimes(2); expect(state.events[0]?.error).toBeNull();
  });
  it('records safe failure categories when manual write-back throws', async () => {
    state.manual.mockRejectedValue(new Error('private details must not reach the delivery log'));
    state.account.mockResolvedValue({ id: 'account' });
    expect((await handler({ request: request() })).status).toBe(503);
    expect(state.events[0]?.error).toBe('manual_verification_write_failed');
  });
  it('does not use facts covered only by a simple status signature', async () => {
    expect((await handler({ request: request(body(), 'simple') })).status).toBe(200);
    expect(state.manual).toHaveBeenCalledWith(sid, null);
    expect(state.events[0]?.payload._harmonious_full_payload_verified).toBe(false);
  });
  it('rejects a forged body before any record or approval write', async () => {
    const req = request(); req.headers.set('x-signature', 'not-a-signature');
    expect((await handler({ request: req })).status).toBe(401);
    expect(state.events).toHaveLength(0); expect(state.manual).not.toHaveBeenCalled();
  });
  it('records account early-return success and ignores nondecision notices explicitly', async () => {
    state.account.mockResolvedValue({ id: 'account' });
    const p = { ...body(), webhook_type: 'user.data.updated' };
    expect((await handler({ request: request(p) })).status).toBe(200);
    expect(state.events[0]?.processed_at).toBeTruthy(); expect(state.accountApply).not.toHaveBeenCalled();
  });
  it('records account processing errors and requests a retry', async () => {
    state.account.mockResolvedValue({ id: 'account' }); state.accountApply.mockRejectedValue(new Error('synthetic outage'));
    expect((await handler({ request: request() })).status).toBe(503);
    expect(state.events[0]?.error).toBe('account_verification_processing_failed'); expect(state.events[0]?.processed_at).toBeTruthy();
  });
  it('records a failed account lookup instead of leaving an unexplained pending event', async () => {
    state.account.mockRejectedValue(new Error('synthetic lookup outage'));
    expect((await handler({ request: request() })).status).toBe(503);
    expect(state.events[0]?.error).toBe('account_verification_lookup_failed'); expect(state.events[0]?.processed_at).toBeTruthy();
  });
  it('does not acknowledge success when the lifecycle log cannot save', async () => {
    state.failLog = true;
    expect((await handler({ request: request() })).status).toBe(503);
    expect(state.events[0]?.processed_at).toBeNull();
  });
});

describe('company check notices', () => {
  const company = () => ({ ...body(), event_id: 'synthetic-company-event', session_kind: 'business', decision: { session_kind: 'business', status: 'Approved', vendor_data: '22222222-2222-4222-8222-222222222222' } });
  beforeEach(() => { state.manual.mockResolvedValue({ linked: 0, applied: 0, failed: 0 }); });
  it('lands a check the platform started on its investor and stops there', async () => {
    state.company.mockResolvedValue({ matched: true, status: 'finished' });
    const res = await handler({ request: request(company()) });
    expect(res.status).toBe(200); expect(await res.json()).toEqual({ ok: true, company: true });
    expect(state.company).toHaveBeenCalledWith(expect.objectContaining({ sessionId: sid, vendorData: '22222222-2222-4222-8222-222222222222', status: 'Approved', decision: expect.objectContaining({ session_kind: 'business' }) }));
    expect(state.events[0]).toMatchObject({ error: null }); expect(state.account).not.toHaveBeenCalled();
  });
  it('never trusts result details covered only by a simple status signature', async () => {
    state.company.mockResolvedValue({ matched: true, status: 'finished' });
    await handler({ request: request(company(), 'simple') });
    expect(state.company).toHaveBeenCalledWith(expect.objectContaining({ decision: null }));
  });
  it('leaves a check started elsewhere to the existing handling', async () => {
    state.company.mockResolvedValue({ matched: false });
    await handler({ request: request(company()) });
    expect(state.account).toHaveBeenCalled();
  });
  it('asks for a retry when the result could not be saved', async () => {
    state.company.mockRejectedValue(new Error('synthetic outage'));
    expect((await handler({ request: request(company()) })).status).toBe(503);
    expect(state.events[0]?.error).toBe('company_check_processing_failed');
  });
  it('is not consulted for a person check', async () => {
    await handler({ request: request() });
    expect(state.company).not.toHaveBeenCalled();
  });
});
