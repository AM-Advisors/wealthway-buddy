import { describe, expect, it } from 'vitest';
import { canRemoveInvestorUpload, uploadRemovalProblem } from './investor-upload-removal';

describe('removing a mistakenly uploaded investor file', () => {
  it('lets Harmonious staff do it', () => {
    expect(canRemoveInvestorUpload({ isStaff: true, managesFund: false }).ok).toBe(true);
  });
  it('refuses fund managers and anyone else who is not Harmonious staff', () => {
    expect(canRemoveInvestorUpload({ isStaff: false, managesFund: true })).toEqual({ ok: false, reason: expect.stringMatching(/Only Harmonious staff/) });
    expect(canRemoveInvestorUpload({ isStaff: false, managesFund: false })).toEqual({ ok: false, reason: expect.stringMatching(/Only Harmonious staff/) });
  });
  it('requires a written reason', () => {
    expect(uploadRemovalProblem('')).toMatch(/reason is required/i);
    expect(uploadRemovalProblem('   ')).toMatch(/reason is required/i);
    expect(uploadRemovalProblem(null)).toMatch(/reason is required/i);
  });
  it('needs enough detail to be useful later', () => {
    expect(uploadRemovalProblem('wrong')).toMatch(/at least 8 characters/);
    expect(uploadRemovalProblem('uploaded by mistake')).toBeNull();
  });
});
