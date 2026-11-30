import { describe, expect, it } from "vitest";
import { suggestContactName, wixInvestorDraft } from "@/lib/wix-investor-import-model";

const row = (details: Record<string, unknown>, entityName: string | null) => ({ wixId: "w1", wixFundId: "f", fullName: null, entityName, email: "alex@amberstone.com", details, committedCents: 100, receivedCents: 0 }) as any;

describe("Wix entity contact name", () => {
  it("suggests the first two words of the entity name", () => {
    expect(suggestContactName("ALEX BERNSTEIN HIPPO HEALTH HOLDING")).toEqual({ first: "Alex", last: "Bernstein" });
  });
  it("blocks a nameless entity until staff confirm a name", () => {
    const w = row({}, "ALEX BERNSTEIN HIPPO HEALTH HOLDING");
    expect(() => wixInvestorDraft(w, "o")).toThrow(/first and last name/);
    const d = wixInvestorDraft(w, "o", { first: "Alex", last: "Bernstein" });
    expect(d.person.firstName).toBe("Alex");
    expect(d.profile.legalName).toBe("ALEX BERNSTEIN HIPPO HEALTH HOLDING");
  });
  it("never overrides a name already in the source", () => {
    expect(() => wixInvestorDraft(row({ firstName: "Jo", lastName: "Lee" }, "X LLC"), "o", { first: "A", last: "B" })).toThrow();
  });
});
