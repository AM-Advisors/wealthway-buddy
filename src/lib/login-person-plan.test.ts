import { describe, expect, it } from "vitest";
import { loginPersonPlan, resolvePerson, type ResolutionCandidate } from "./person-resolution";

const email = "new.investor@example.org";
const candidate = (over: Partial<ResolutionCandidate>): ResolutionCandidate =>
  ({ id: "p1", email: null, emails: [], firstName: null, lastName: null, userId: null, profileLegalNames: [], ...over }) as ResolutionCandidate;
const signals = { email, emailVerified: true };

describe("record for an investor who set up their own account from a fund link", () => {
  it("creates their own record when nobody prepared one for that email", () => {
    expect(loginPersonPlan({ hasOwnPerson: false, email, resolution: resolvePerson(signals, []) })).toBe("create");
  });

  it("keeps the record they already have", () => {
    expect(loginPersonPlan({ hasOwnPerson: true, email, resolution: resolvePerson(signals, []) })).toBe("keep");
  });

  it("never creates a second record when a prepared one with the same email exists", () => {
    const prepared = resolvePerson(signals, [candidate({ email, emails: [email] })]);
    expect(loginPersonPlan({ hasOwnPerson: false, email, resolution: prepared })).toBe("leave");
    const two = resolvePerson(signals, [candidate({ email, emails: [email] }), candidate({ id: "p2", email, emails: [email] })]);
    expect(loginPersonPlan({ hasOwnPerson: false, email, resolution: two })).toBe("leave");
  });

  it("does nothing without an email or a completed lookup", () => {
    expect(loginPersonPlan({ hasOwnPerson: false, email: " ", resolution: resolvePerson({}, []) })).toBe("leave");
    expect(loginPersonPlan({ hasOwnPerson: false, email, resolution: null })).toBe("leave");
  });
});
