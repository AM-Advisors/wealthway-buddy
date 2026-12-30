import { describe, expect, it } from 'vitest';
import { canRemoveInvestorUpload, uploadRemovalProblem } from './investor-upload-removal';

describe('removing a mistakenly uploaded investor file', () => {
  it("lets Harmonious or that fund's manager do it", () => {
    expect(canRemoveInvestorUpload({ isStaff: true, managesFund: false }).ok).toBe(true);
    expect(canRemoveInvestorUpload({ isStaff: false, managesFund: true }).ok).toBe(true);
  });
  it('refuses anyone with no link to the fund', () => {
    expect(canRemoveInvestorUpload({ isStaff: false, managesFund: false })).toEqual({ ok: false, reason: expect.stringMatching(/Only Harmonious or this fund's manager/) });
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
