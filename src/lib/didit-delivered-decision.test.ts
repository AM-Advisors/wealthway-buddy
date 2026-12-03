import { describe, expect, it } from 'vitest';
import { deliveredDiditDecision } from './didit-delivered-decision';

const sessionId = '11111111-1111-4111-8111-111111111111';
const decision = { status: 'Approved', id_verifications: [{ status: 'Approved', first_name: 'Taylor' }], aml_screenings: [{ status: 'Approved', hits: [] }] };
describe('fully authenticated delivered identity decisions', () => {
  it('unwraps the delivered decision with its exact recorded session', () => {
    expect(deliveredDiditDecision({ session_id: sessionId, status: 'Approved', decision }, sessionId)).toEqual({ ...decision, session_id: sessionId });
  });
  it('rejects a status-only notification as identity evidence', () => {
    expect(deliveredDiditDecision({ session_id: sessionId, status: 'Approved' }, sessionId)).toBeNull();
  });
  it('refuses a different session rather than guessing the person', () => {
    expect(deliveredDiditDecision({ session_id: 'other', decision }, sessionId)).toBeNull();
    expect(deliveredDiditDecision({ session_id: sessionId, decision: { ...decision, session_id: 'other' } }, sessionId)).toBeNull();
  });
  it('refuses contradictory outer and inner decisions', () => {
    expect(deliveredDiditDecision({ session_id: sessionId, status: 'In Review', decision }, sessionId)).toBeNull();
  });
  it('retains review rather than treating a complete payload as approval', () => {
    expect(deliveredDiditDecision({ session_id: sessionId, decision: { ...decision, status: 'In Review' } }, sessionId)?.['status']).toBe('In Review');
  });
});