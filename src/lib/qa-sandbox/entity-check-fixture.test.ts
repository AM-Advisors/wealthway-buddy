import { describe, expect, it } from "vitest";
import { QA_COMPANY_ONBOARDING_ID, QA_RETIREMENT_ONBOARDING_ID, qaCompanyCheckCall } from "./entity-check-fixture";

const data = { onboardingId: QA_COMPANY_ONBOARDING_ID };

describe("fictional company check", () => {
  it("never offers or runs a business check for the fictional retirement account", () => {
    const state: any = { role: "staff" };
    const retirement = { onboardingId: QA_RETIREMENT_ONBOARDING_ID };
    expect(qaCompanyCheckCall("companyCheckCardFn", retirement, state)).toEqual({ isCompany: false });
    expect(() => qaCompanyCheckCall("runCompanyCheckFn", retirement, state)).toThrow("Retirement accounts do not need a business check.");
    expect(state.companyCheck).toBeUndefined();
  });
  it("asks a person to pick when two companies share the name, then keeps every check", () => {
    const state: any = { role: "manager" };
    expect(qaCompanyCheckCall("runCompanyLookupFn", data, state)).toMatchObject({ status: "candidates" });
    const card = qaCompanyCheckCall("companyCheckCardFn", data, state) as any;
    const picking = card.results[0];
    expect(picking.candidates).toHaveLength(2);
    expect(qaCompanyCheckCall("runCompanyLookupFn", { ...data, resultId: picking.id, candidateId: picking.candidates[0].id }, state)).toMatchObject({ status: "resolved" });
    qaCompanyCheckCall("sendFullCompanyCheckFn", { ...data, email: "avery@example.test" }, state);
    const after = qaCompanyCheckCall("companyCheckCardFn", data, state) as any;
    expect(after.results.map((r: any) => r.method)).toEqual(["link", "lookup"]);
    expect(after.compare.filter((c: any) => c.differs).map((c: any) => c.label)).toEqual(["Date formed"]);
    expect(JSON.stringify(after)).not.toContain("12-3456789");
  });
  it("does not send a second link the same day, and only Harmonious attaches", () => {
    const state: any = { role: "manager" };
    qaCompanyCheckCall("sendFullCompanyCheckFn", { ...data, email: "avery@example.test" }, state);
    expect(() => qaCompanyCheckCall("sendFullCompanyCheckFn", { ...data, email: "avery@example.test" }, state)).toThrow("last day");
    expect(() => qaCompanyCheckCall("attachCompanyCheckFn", { ...data, sessionId: "x" }, state)).toThrow("Only Harmonious");
    expect((qaCompanyCheckCall("companyCheckCardFn", data, state) as any).unattached).toEqual([]);
    expect(state.companyCheck.emails).toHaveLength(1);
  });
});
