import { describe, expect, it } from "vitest";
import { createQaState, handleQaServerCall, QaBlockedError } from "./mock-server";
import { QA_BANK_PREFILL, QA_FUND_ID } from "./fictional-data";

const newInvestor = {
  offeringId: QA_FUND_ID,
  personId: null,
  profileId: null,
  confirmedNew: false,
  person: { firstName: "Taylor", lastName: "Reyes", email: "taylor.reyes@example.com" },
  profile: { type: "individual" },
  investment: { amountCents: 2500000 },
};

describe("QA sandbox mock server", () => {
  it("saves and reads fictional financial answers through the protected model only", () => {
    const state = createQaState();
    const answers = { occupation: "Engineer", sourceOfFunds: "employment_income", fundsOriginCountry: "US", thirdPartyFunding: "no", politicallyExposed: "no", expectedActivity: "single_investment" };
    handleQaServerCall("submitAmlFn", { onboardingId: "qa-financial-investment", certifiedName: "John Smith", answers }, state);
    expect((handleQaServerCall("investorComplianceFn", { onboardingId: "qa-financial-investment" }, state) as any).aml).toMatchObject({ state: "valid", answers });
    expect(() => handleQaServerCall("submitAmlFn", { onboardingId: "real-investment", certifiedName: "John Smith", answers }, state)).toThrow(QaBlockedError);
  });
  it("reuses fictional tax details and saves only the fictional confirmation", () => {
    const state = createQaState();
    const view = handleQaServerCall("investorComplianceFn", { onboardingId: "qa-tax-investment" }, state) as any;
    expect(view.tax.reviewDetails.legalName).toBe("John Smith");
    expect(view.tax.state).toBe("missing");
    handleQaServerCall("certifyTaxFormFn", { onboardingId: "qa-tax-investment", certifiedName: "John Smith" }, state);
    expect((handleQaServerCall("investorComplianceFn", { onboardingId: "qa-tax-investment" }, state) as any).tax.state).toBe("valid");
    expect(() => handleQaServerCall("investorComplianceFn", { onboardingId: "real-investment" }, state)).toThrow(QaBlockedError);
  });
  it("saves and reloads fictional routine minimum without protected edits", () => {
    const state = createQaState("manager");
    handleQaServerCall("saveFundSetupFieldsFn", { offeringId: QA_FUND_ID, fields: { minInvestmentCents: 2500000 } }, state);
    expect((handleQaServerCall("getFundSetupOverview", {}, state) as any).offering.minInvestmentCents).toBe(2500000);
    expect(() => handleQaServerCall("saveFundSetupFieldsFn", { offeringId: QA_FUND_ID, fields: { taxClassification: "changed" } }, state)).toThrow("Protected");
  });
  it("fictional generation requires recorded routine review before availability", () => {
    const state = createQaState("manager");
    handleQaServerCall("generateFundTypeDocumentsFn", {}, state);
    expect(() => handleQaServerCall("activateDocumentVersionFn", {}, state)).toThrow("Approve");
    handleQaServerCall("reviewGeneratedDocumentFn", { decision: "approve" }, state);
    expect(state.documentDraft?.self_serve_review_state).toBe("approved");
    handleQaServerCall("activateDocumentVersionFn", {}, state);
    expect(state.documentDraft?.active).toBe(true);
  });
  it("searches fictional people by email and masks the result", () => {
    const state = createQaState();
    const r = handleQaServerCall("searchInvestorsFn", { email: "john.smith@example.com" }, state) as any;
    expect(r.matches).toHaveLength(1);
    expect(r.matches[0].strength).toBe("email");
    expect(r.matches[0].maskedEmail).not.toContain("john.smith@example.com");
    expect(r.matches[0].alreadyInFund).toBe(true);
  });

  it("creates a fictional investor and returns a fictional onboarding id", () => {
    const state = createQaState();
    const r = handleQaServerCall("createInvestorFn", newInvestor, state) as any;
    expect(r.onboardingId).toMatch(/^qa-onboarding-/);
    expect(r.emailSent).toBe(true);
    expect(state.createdInvestors).toHaveLength(1);
    expect(state.createdInvestors[0]!.name).toBe("Taylor Reyes");
  });

  it("rejects an invalid new investor with a validation message", () => {
    const state = createQaState();
    expect(() =>
      handleQaServerCall("createInvestorFn", { ...newInvestor, person: { firstName: "", lastName: "", email: "nope" } }, state),
    ).toThrow(/first and last name|valid email/);
  });

  it("blocks creating a new person when an exact email match exists and was not confirmed", () => {
    const state = createQaState();
    handleQaServerCall("searchInvestorsFn", { email: "john.smith@example.com" }, state);
    expect(() =>
      handleQaServerCall("createInvestorFn", { ...newInvestor, person: { firstName: "John", lastName: "Smith", email: "john.smith@example.com" } }, state),
    ).toThrow(/already exists/);
  });

  it("lets staff save wire instructions and masks nothing from managers", () => {
    const state = createQaState("staff");
    handleQaServerCall("saveManagedWireInstructions", { offering_id: QA_FUND_ID, ...QA_BANK_PREFILL }, state);
    const listed = handleQaServerCall("listManagedWireInstructions", {}, state) as any;
    expect(listed.isAdmin).toBe(true);
    expect(listed.funds[0].wire_instructions.bank_name).toBe("First Fictional Bank");
  });

  it("denies wire saves to the fund manager role", () => {
    const state = createQaState("manager");
    expect(() => handleQaServerCall("saveManagedWireInstructions", { offering_id: QA_FUND_ID, ...QA_BANK_PREFILL }, state)).toThrow(/Harmonious/);
    const listed = handleQaServerCall("listManagedWireInstructions", {}, state) as any;
    expect(listed.isAdmin).toBe(false);
  });

  it("requires a 9 digit routing number", () => {
    const state = createQaState("staff");
    expect(() =>
      handleQaServerCall("saveManagedWireInstructions", { offering_id: QA_FUND_ID, ...QA_BANK_PREFILL, routing_number: "123" }, state),
    ).toThrow(/9 digits/);
  });

  it("allows only the fictional staff confirmation resend", () => {
    const state = createQaState("staff");
    expect(handleQaServerCall("resendAccountConfirmation", { userId: "qa-unconfirmed-user" }, state)).toEqual({ ok: true });
    expect(() => handleQaServerCall("resendAccountConfirmation", { userId: "real-user" }, state)).toThrow(QaBlockedError);
    state.role = "manager";
    expect(() => handleQaServerCall("resendAccountConfirmation", { userId: "qa-unconfirmed-user" }, state)).toThrow(QaBlockedError);
  });

  it("gives only a fictional phone confirmation code, to fictional staff", () => {
    const state = createQaState("staff");
    expect(handleQaServerCall("issueAccountConfirmationCode", { userId: "qa-unconfirmed-user" }, state)).toMatchObject({ code: "QATEST22" });
    expect(() => handleQaServerCall("issueAccountConfirmationCode", { userId: "real-user" }, state)).toThrow(QaBlockedError);
    state.role = "manager";
    expect(() => handleQaServerCall("issueAccountConfirmationCode", { userId: "qa-unconfirmed-user" }, state)).toThrow(QaBlockedError);
  });

  it("blocks any server function the sandbox does not model", () => {
    const state = createQaState();
    expect(() => handleQaServerCall("someRealServerFunction", {}, state)).toThrow(QaBlockedError);
  });
});
