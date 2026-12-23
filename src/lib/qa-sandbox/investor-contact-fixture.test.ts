import { describe, expect, it } from "vitest";
import {
  createQaInvestorContact,
  handleQaInvestorContactCall,
  QA_CONTACT_ONBOARDING_ID,
} from "./investor-contact-fixture";

describe("fictional manager investor contact correction", () => {
  it("saves email, phone and address for the exact fictional investment", () => {
    const state = createQaInvestorContact();
    const result = handleQaInvestorContactCall(
      "updateInvestorRecordFn",
      {
        onboardingId: QA_CONTACT_ONBOARDING_ID,
        person: {
          email: "Alex.New@Example.com",
          phone: "+13125550100",
          addressLine1: "20 New Fictional Road",
          city: "Chicago",
        },
      },
      state,
    );
    expect(result).toMatchObject({ changed: 4, suggested: 0 });
    expect(state.person).toMatchObject({
      email: "alex.new@example.com",
      phone: "+13125550100",
      addressLine1: "20 New Fictional Road",
      city: "Chicago",
    });
    expect(state.patches).toHaveLength(1);
  });
  it("keeps protected changes as suggestions and blocks another investment", () => {
    const state = createQaInvestorContact();
    const result = handleQaInvestorContactCall(
      "updateInvestorRecordFn",
      { onboardingId: QA_CONTACT_ONBOARDING_ID, person: { firstName: "Different" } },
      state,
    );
    expect(result).toMatchObject({ changed: 0, suggested: 1 });
    expect(state.person["firstName"]).toBe("Alex");
    expect(() =>
      handleQaInvestorContactCall(
        "updateInvestorRecordFn",
        { onboardingId: "another", person: { phone: "+13125550100" } },
        state,
      ),
    ).toThrow("Only the fictional investor");
  });
});
