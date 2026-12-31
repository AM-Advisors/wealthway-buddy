import { describe, expect, it } from "vitest";
import { ACCREDITATION_QUESTION_KEY } from "@/lib/accreditation-step";

import {
  amountError,
  canCloseInvestment,
  canInvestorFund,
  deriveFundingStatus,
  fundingCatchUp,
  determineOnboardingRequirements,
  invitationUsableError,
  managerSafeView,
  matchBankActivity,
  progressChecklist,
  normalizeQueueView,
  queueBucket,
  queueResponsibility,
  questionVisible,
  reuseState,
  signatureAttribution,
  stripHiddenAnswers,
  signatureTransitionError,
  stageTransitionError,
  validateQuestionnaire,
  type OfferingRequirements,
  type Question,
  type RequirementResult,
} from "@/lib/investor-onboarding-model";

const NOW = "2026-06-01T00:00:00.000Z";

const offering: OfferingRequirements = {
  accreditationRequired: true,
  accreditationMethod: "third_party",
  kycRequired: true,
  kybRequired: true,
  amlRequired: true,
  taxDocumentRequired: true,
  subscriptionQuestionnaireRequired: false,
  minInvestmentCents: 100_000_00,
};

function req(overrides: Partial<Parameters<typeof determineOnboardingRequirements>[0]> = {}) {
  return determineOnboardingRequirements({
    offering,
    person: { personId: "p1", kycStatus: "verified", amlStatus: "verified" },
    profile: {
      profileId: "pr1",
      profileType: "individual",
      accreditationStatus: "verified",
      accreditationMethod: "third_party",
      accreditationProofProvided: true,
      accreditationExpiresAt: "2027-01-01T00:00:00.000Z",
      taxFormStatus: "verified",
      taxFormExpiresOn: "2027-01-01",
    },
    subscription: {
      requestedAmountCents: 250_000_00,
      questionnaireComplete: true,
      documentsPrepared: true,
      signatureStatus: "completed",
      fundingStatus: "funded",
    },
    nowIso: NOW,
    ...overrides,
  });
}

const state = (rows: RequirementResult[], key: string) => rows.find((r) => r.key === key)?.state;

describe("stage machine", () => {
  it("allows only legal moves", () => {
    expect(stageTransitionError("started", "profile_selected")).toBeNull();
    expect(stageTransitionError("started", "closed")).toContain("cannot move");
    expect(stageTransitionError("closed", "accepted")).toContain("cannot move");
    expect(stageTransitionError("started", "nonsense")).toBeTruthy();
  });
});

describe("invitations", () => {
  it("rejects expired, declined and cancelled invitations", () => {
    expect(invitationUsableError({ status: "invited", expires_at: "2026-12-01T00:00:00Z" }, NOW)).toBeNull();
    expect(invitationUsableError({ status: "invited", expires_at: "2026-01-01T00:00:00Z" }, NOW)).toContain("expired");
    expect(invitationUsableError({ status: "cancelled", expires_at: null }, NOW)).toBeTruthy();
    expect(invitationUsableError({ status: "disabled", expires_at: "2026-12-01T00:00:00Z" }, NOW)).toBeTruthy();
    expect(invitationUsableError(null, NOW)).toBeTruthy();
  });
});

describe("returning-investor reuse", () => {
  it.each(["ira", "retirement_plan"])("requires personal identity and screening, not business verification, for %s", (profileType) => {
    const rows = req({
      person: { personId: "p1", kycStatus: null, amlStatus: "review" },
      profile: { profileId: "pr1", profileType, kybStatus: "review", entityAmlStatus: "approved" },
    });
    expect(state(rows, "entity_verification")).toBe("not_applicable");
    expect(state(rows, "identity_verification")).toBe("missing");
    expect(state(rows, "aml")).toBe("review_required");
  });
  it("reuses only what is currently valid", () => {
    expect(reuseState("verified", null, NOW)).toBe("valid");
    expect(reuseState("verified", "2026-01-01T00:00:00Z", NOW)).toBe("refresh_required");
    expect(reuseState("pending", null, NOW)).toBe("review_required");
    expect(reuseState(null, null, NOW)).toBe("missing");
    expect(reuseState("wizard", null, NOW)).toBe("missing");
  });

  it("marks a fully verified returning investor as complete", () => {
    const rows = req();
    expect(state(rows, "identity_verification")).toBe("valid");
    expect(state(rows, "accreditation")).toBe("valid");
    expect(state(rows, "tax_documentation")).toBe("valid");
    expect(state(rows, "entity_verification")).toBe("not_applicable");
  });

  it("refreshes expired accreditation and tax documents", () => {
    const rows = req({
      profile: {
        profileId: "pr1",
        profileType: "individual",
        accreditationStatus: "verified",
        accreditationMethod: "third_party",
        accreditationExpiresAt: "2026-01-01T00:00:00.000Z",
        taxFormStatus: "verified",
        taxFormExpiresOn: "2026-01-01",
      },
    });
    expect(state(rows, "accreditation")).toBe("refresh_required");
    expect(state(rows, "tax_documentation")).toBe("refresh_required");
  });

  it("never accepts self-selected accreditation when verification is required", () => {
    const rows = req({
      profile: {
        profileId: "pr1",
        profileType: "individual",
        accreditationStatus: "verified",
        accreditationMethod: "self_certification",
      },
    });
    expect(state(rows, "accreditation")).toBe("review_required");
  });
});

describe("entity and trust investors", () => {
  it("requires entity verification and verified owners", () => {
    const rows = req({
      profile: {
        profileId: "pr2",
        profileType: "llc",
        kybStatus: "verified",
        relatedPeople: [{ role: "control_person", personId: "p9", kycStatus: "pending" }],
      },
    });
    expect(state(rows, "entity_verification")).toBe("valid");
    expect(state(rows, "beneficial_owners")).toBe("missing");
  });

  it("accepts one listed person who is trustee, signer and majority owner of a partnership", () => {
    const person = { role: "trustee", personId: "p9", kycStatus: "verified", signer: true, ownershipPercent: 99.93 };
    const rows = req({ profile: { profileId: "pr4", profileType: "partnership", kybStatus: "verified", relatedPeople: [person] } });
    expect(state(rows, "beneficial_owners")).toBe("valid");
    // The same person without the signer mark or a saved share still leaves those roles open.
    const bare = req({ profile: { profileId: "pr4", profileType: "partnership", kybStatus: "verified", relatedPeople: [{ ...person, signer: false, ownershipPercent: 10 }] } });
    expect(state(bare, "beneficial_owners")).toBe("missing");
  });

  it("flags an entity with no owners recorded at all", () => {
    const rows = req({
      profile: { profileId: "pr3", profileType: "trust", kybStatus: "verified", relatedPeople: [] },
    });
    expect(state(rows, "beneficial_owners")).toBe("missing");
  });
});

describe("couples and trusts", () => {
  const joint = (over: Record<string, unknown> = {}) => req({ profile: { profileId: "pr4", profileType: "joint", relatedPeople: [{ role: "joint_owner", personId: "p2", kycStatus: "pending" }], ...over } });
  const reason = (rows: RequirementResult[], key: string) => rows.find((r) => r.key === key)?.reason;
  it("both of us: the other person must confirm their identity", () => {
    const both = joint({ coupleMode: "both" });
    expect(state(joint(), "beneficial_owners")).toBe("missing");
    expect(state(both, "beneficial_owners")).toBe("missing");
    expect(both.find((r) => r.key === "beneficial_owners")?.label).toBe("Other person");
    expect(reason(both, "beneficial_owners")).toBe("The other person still needs to verify their identity.");
    expect(state(joint({ relatedPeople: [{ role: "joint_owner", personId: "p2", kycStatus: "verified" }] }), "beneficial_owners")).toBe("valid");
  });
  it("one acts for both: the other person signs a consent instead of an identity check", () => {
    const waiting = joint({ coupleMode: "one_acts" });
    expect(state(waiting, "beneficial_owners")).toBe("missing");
    expect(waiting.find((r) => r.key === "beneficial_owners")?.label).toBe("Other person & consent");
    expect(reason(waiting, "beneficial_owners")).toMatch(/sign their consent/);
    expect(state(joint({ coupleMode: "one_acts", jointConsentSigned: true }), "beneficial_owners")).toBe("valid");
  });
  it("a couple is never asked for a company check and still needs the other person named", () => {
    expect(state(joint({ coupleMode: "one_acts", jointConsentSigned: true }), "entity_verification")).toBe("not_applicable");
    expect(reason(joint({ relatedPeople: [] }), "beneficial_owners")).toMatch(/Add the other person/);
  });
  const trust = (over: Record<string, unknown> = {}) => req({ profile: { profileId: "pr5", profileType: "trust", relatedPeople: [{ role: "trustee", personId: "p3", kycStatus: "verified", signer: true }], ...over } });
  it("asks a trust how it is taxed before anything about a company", () => {
    const rows = trust();
    expect(state(rows, "entity_verification")).toBe("missing");
    expect(reason(rows, "entity_verification")).toMatch(/how the trust is taxed/);
  });
  it("a trust under a trustee's Social Security number needs no company check", () => {
    expect(state(trust({ taxIdType: "ssn" }), "entity_verification")).toBe("not_applicable");
  });
  it("a trust on the person's own Social Security number follows the individual path", () => {
    const alone = trust({ taxIdType: "ssn", relatedPeople: [] });
    expect(state(alone, "entity_verification")).toBe("not_applicable");
    expect(state(alone, "beneficial_owners")).toBe("not_applicable");
    expect(state(trust({ taxIdType: "ssn", relatedPeople: [{ role: "trustee", personId: "p3", kycStatus: "not_started", signer: true }] }), "beneficial_owners")).toBe("not_applicable");
  });
  it("a trust on its own separate tax number is treated as an entity", () => {
    const rows = trust({ taxIdType: "ein", relatedPeople: [] });
    expect(state(rows, "entity_verification")).toBe("missing");
    expect(state(rows, "beneficial_owners")).toBe("missing");
  });
  it("a trust with its own EIN is asked whether it is registered, then waits on a reviewer", () => {
    expect(reason(trust({ taxIdType: "ein" }), "entity_verification")).toMatch(/registered with a state/);
    const answered = trust({ taxIdType: "ein", trustRegistered: false });
    expect(state(answered, "entity_verification")).not.toBe("valid");
    expect(reason(answered, "entity_verification") ?? "").not.toMatch(/registered with a state/);
    expect(state(trust({ taxIdType: "ein", trustRegistered: false, kybStatus: "verified" }), "entity_verification")).toBe("valid");
  });
  it("never reopens a trust that a reviewer already approved", () => {
    expect(state(trust({ kybStatus: "verified" }), "entity_verification")).toBe("valid");
  });
});

describe("eligibility", () => {
  it("blocks foreign investors where the fund is US-only", () => {
    const rows = determineOnboardingRequirements({
      offering: { ...offering, foreignInvestorsPermitted: false },
      person: { personId: "p1", kycStatus: "verified", amlStatus: "verified" },
      profile: { profileId: "pr1", profileType: "individual", isForeign: true },
      subscription: {},
      nowIso: NOW,
    });
    expect(state(rows, "eligibility")).toBe("review_required");
  });

  it("does not assume every fund is 506(c)", () => {
    const rows = determineOnboardingRequirements({
      offering: { ...offering, accreditationRequired: false },
      person: { personId: "p1", kycStatus: "verified", amlStatus: "verified" },
      profile: { profileId: "pr1", profileType: "individual" },
      subscription: {},
      nowIso: NOW,
    });
    expect(state(rows, "accreditation")).toBe("not_applicable");
  });
});

describe("investment amount", () => {
  it("enforces minimum, maximum and remaining capacity", () => {
    expect(amountError(50_000_00, offering)).toContain("minimum");
    expect(amountError(250_000_00, offering)).toBeNull();
    expect(amountError(900_000_00, { ...offering, maxInvestmentCents: 500_000_00 })).toContain("maximum");
    expect(amountError(250_000_00, { ...offering, remainingCapacityCents: 100_000_00 })).toContain("capacity");
    expect(amountError(0, offering)).toBeTruthy();
  });
});

describe("funding", () => {
  it("never treats a reported wire as funded", () => {
    expect(
      deriveFundingStatus({ acceptedAmountCents: 100, reconciledCents: 0, investorReportsSent: true }),
    ).toBe("investor_reports_sent");
    expect(deriveFundingStatus({ acceptedAmountCents: 100, reconciledCents: 100 })).toBe("funded");
    expect(deriveFundingStatus({ acceptedAmountCents: 100, reconciledCents: 60 })).toBe("partially_funded");
    expect(deriveFundingStatus({ acceptedAmountCents: 100, reconciledCents: 140 })).toBe("overfunded");
    expect(
      deriveFundingStatus({ acceptedAmountCents: 100, reconciledCents: 0, pendingBankCents: 100 }),
    ).toBe("reconciliation_pending");
  });

  it("opens funding after fund-manager approval without final admission", () => {
    const rows = req();
    const locked = canInvestorFund({
      stage: "harmonious_review",
      requirements: rows,
      approvedToFundAt: null,
      openBlockingExceptions: 0,
    });
    expect(locked.allowed).toBe(false);
    const open = canInvestorFund({
      stage: "approved_to_fund",
      requirements: rows,
      approvedToFundAt: NOW,
      openBlockingExceptions: 0,
    });
    expect(open.allowed).toBe(true);
    const waiting = { stage: "awaiting_funds" as const, requirements: rows, approvedToFundAt: NOW, openBlockingExceptions: 0 };
    expect(canInvestorFund(waiting).allowed).toBe(true);
    expect(canCloseInvestment({ ...waiting, fundingStatus: "not_funded", fundingReconciled: false, acceptedAt: null, acceptedAmountCents: null }).allowed).toBe(false);
  });

  it("locks funding again while a blocking issue is open", () => {
    expect(
      canInvestorFund({
        stage: "approved_to_fund",
        requirements: req(),
        approvedToFundAt: NOW,
        openBlockingExceptions: 1,
      }).allowed,
    ).toBe(false);
  });

  it("shows funding as locked on the investor checklist before approval", () => {
    const steps = progressChecklist(req(), false);
    expect(steps.find((s) => s.key === "funding")?.locked).toBe(true);
  });
});

describe("closing gate", () => {
  const base = {
    stage: "accepted" as const,
    requirements: req(),
    approvedToFundAt: NOW,
    openBlockingExceptions: 0,
    fundingStatus: "funded" as const,
    fundingReconciled: true,
    acceptedAt: NOW,
    acceptedAmountCents: 250_000_00,
  };

  it("allows closing only when everything is in place", () => {
    expect(canCloseInvestment(base).allowed).toBe(true);
    expect(canCloseInvestment({ ...base, fundingReconciled: false }).allowed).toBe(false);
    expect(canCloseInvestment({ ...base, acceptedAt: null }).allowed).toBe(false);
    expect(canCloseInvestment({ ...base, fundingStatus: "partially_funded" }).allowed).toBe(false);
  });
});

describe("bank matching", () => {
  const candidates = [
    { onboardingId: "a", offeringId: "f1", investorUserId: "u1", investmentProfileId: "p1", expectedAmountCents: 100, reference: "AAA" },
    { onboardingId: "b", offeringId: "f1", investorUserId: "u2", investmentProfileId: "p2", expectedAmountCents: 100, reference: "BBB" },
  ];

  it("matches on the reference code", () => {
    const out = matchBankActivity(
      { offeringId: "f1", amountCents: 100, reference: "aaa", transactionId: "t1" },
      candidates,
    );
    expect(out).toMatchObject({ kind: "matched", onboardingId: "a" });
  });

  it("never guesses between two investors expecting the same amount", () => {
    const out = matchBankActivity(
      { offeringId: "f1", amountCents: 100, reference: null, transactionId: "t1" },
      candidates,
    );
    expect(out.kind).toBe("exception");
  });

  it("refuses to fund two subscriptions from one transaction", () => {
    const out = matchBankActivity(
      { offeringId: "f1", amountCents: 100, reference: "AAA", transactionId: "t1" },
      candidates,
      ["t1"],
    );
    expect(out).toMatchObject({ kind: "exception" });
  });

  it("refuses a payment into the wrong fund", () => {
    const out = matchBankActivity(
      { offeringId: "f2", amountCents: 100, reference: "AAA", transactionId: "t2" },
      candidates,
    );
    expect(out.kind).toBe("exception");
  });
});

describe("questionnaire", () => {
  const questions: Question[] = [
    { key: "employed", label: "Are you employed?", type: "yes_no", required: true },
    { key: "employer", label: "Employer", type: "text", required: true, showWhen: { key: "employed", equals: [true] } },
    { key: "certify", label: "I certify the above", type: "certification", required: true },
    { key: "source", label: "Source of funds", type: "select", options: ["salary", "sale"] },
  ];

  it("skips hidden conditional questions", () => {
    const out = validateQuestionnaire(questions, { employed: false, certify: true });
    expect(out.valid).toBe(true);
  });

  it("requires a shown conditional question", () => {
    const out = validateQuestionnaire(questions, { employed: true, certify: true });
    expect(out.errors.map((e) => e.key)).toContain("employer");
  });

  it("requires certifications to be affirmative and selects to be listed", () => {
    expect(validateQuestionnaire(questions, { employed: false, certify: false }).valid).toBe(false);
    expect(
      validateQuestionnaire(questions, { employed: false, certify: true, source: "lottery" }).valid,
    ).toBe(false);
  });

  it("does not require the accreditation question, which is answered in the Accreditation section", () => {
    const withAccreditation: Question[] = [
      ...questions,
      { key: ACCREDITATION_QUESTION_KEY, label: "Please Select the Accreditation that applies to you", type: "select", options: ["Net worth over $1 million"], required: true },
    ];
    const out = validateQuestionnaire(withAccreditation, { employed: false, certify: true });
    expect(out.valid).toBe(true);
  });
});

describe("signature", () => {
  it("attributes an entity signature with capacity", () => {
    expect(
      signatureAttribution({ signerName: "Jane Doe", capacity: "Managing Member", entityName: "Example Holdings LLC" }),
    ).toBe("Signed by Jane Doe, as Managing Member, on behalf of Example Holdings LLC");
    expect(signatureAttribution({ signerName: "Jane Doe" })).toBe("Signed by Jane Doe");
  });

  it("never moves a signature backwards", () => {
    expect(signatureTransitionError("sent", "signed")).toBeNull();
    expect(signatureTransitionError("completed", "viewed")).toContain("backwards");
  });
});

describe("operations queue", () => {
  it("routes review states to the right bucket", () => {
    const rows = req({
      person: { personId: "p1", kycStatus: "verified", amlStatus: "pending" },
    });
    expect(
      queueBucket({ stage: "verification", fundingStatus: "not_funded", requirements: rows, exceptionTypes: [] }),
    ).toBe("compliance_review");
    expect(
      queueBucket({
        stage: "harmonious_review",
        fundingStatus: "not_funded",
        requirements: req(),
        exceptionTypes: [],
      }),
    ).toBe("ready_for_approval");
    expect(
      queueBucket({ stage: "funded", fundingStatus: "funded", requirements: req(), exceptionTypes: [] }),
    ).toBe("funded");
    expect(
      queueBucket({
        stage: "awaiting_funds",
        fundingStatus: "funding_exception",
        requirements: req(),
        exceptionTypes: [],
      }),
    ).toBe("funding_exception");
  });

  it("shows accreditation review even after all money is received", () => {
    const rows = req().map((r) => r.key === "accreditation" ? { ...r, state: "review_required" as const } : r);
    expect(queueBucket({ stage: "funded", fundingStatus: "funded", requirements: rows, exceptionTypes: [] })).toBe("accreditation_review");
  });

  it("shows missing tax forms and classification for funded investors", () => {
    for (const key of ["tax_documentation", "tax_classification"]) {
      const rows = req().map((r) => r.key === key ? { ...r, state: "missing" as const } : r);
      expect(queueBucket({ stage: "funded", fundingStatus: "funded", requirements: rows, exceptionTypes: [] })).toBe("tax_issue");
    }
  });

  it("does not call a funded investment ready when a signature is missing", () => {
    const rows = req().map((r) => r.key === "signature" ? { ...r, state: "missing" as const } : r);
    expect(queueBucket({ stage: "funded", fundingStatus: "funded", requirements: rows, exceptionTypes: [] })).toBe("signature_required");
  });

  it("preserves recorded acceptance", () => {
    expect(queueBucket({ stage: "funded", fundingStatus: "funded", requirements: req(), exceptionTypes: [], acceptedAt: NOW })).toBe("accepted");
  });

  it("keeps investor-owned steps out of the Harmonious review view", () => {
    for (const bucket of [
      "new",
      "waiting_on_investor",
      "signature_required",
      "tax_issue",
      "approved_to_fund",
      "awaiting_funds",
    ] as const) {
      expect(queueResponsibility({ bucket })).toBe("investor");
    }
    expect(queueResponsibility({ bucket: "closed" })).toBe("closed");
  });

  it("keeps submitted checks and funding exceptions in the Harmonious review view", () => {
    for (const bucket of [
      "compliance_review",
      "accreditation_review",
      "document_review",
      "ready_for_approval",
      "funding_exception",
      "ready_to_accept",
    ] as const) {
      expect(queueResponsibility({ bucket })).toBe("harmonious");
    }
  });

  it("surfaces material corrections even when the investor also has a next step", () => {
    expect(queueResponsibility({ bucket: "waiting_on_investor", materialCorrections: 1 })).toBe("harmonious");
  });

  it("uses the Harmonious review view for a missing or invalid URL value", () => {
    expect(normalizeQueueView(undefined)).toBe("harmonious");
    expect(normalizeQueueView("unexpected")).toBe("harmonious");
    expect(normalizeQueueView("investor")).toBe("investor");
    expect(normalizeQueueView("all")).toBe("all");
  });
});

describe("manager redaction", () => {
  it("strips compliance payloads, identifiers and executed snapshots", () => {
    const view = managerSafeView({
      id: "1",
      stage: "funded",
      decision: { provider: "secret" },
      matches: ["watchlist"],
      tax_id_last4: "1234",
      executed_snapshot: { signerName: "Jane" },
      review_notes: "internal",
    });
    expect(view).toEqual({ id: "1", stage: "funded" });
  });
});

describe("party-type applicability", () => {
  const qs: Question[] = [
    { key: "name", label: "Name", type: "text", required: true },
    { key: "formation_state", label: "State of formation", type: "text", required: true, appliesTo: ["llc", "corporation", "partnership", "trust", "family_office", "foundation", "other_entity"] },
    { key: "date_of_birth", label: "Date of birth", type: "date", required: true, appliesTo: ["individual", "joint"] },
  ];

  it("hides entity-only questions from individuals and vice versa", () => {
    expect(questionVisible(qs[1]!, {}, "individual")).toBe(false);
    expect(questionVisible(qs[2]!, {}, "individual")).toBe(true);
    expect(questionVisible(qs[1]!, {}, "llc")).toBe(true);
    expect(questionVisible(qs[2]!, {}, "llc")).toBe(false);
  });

  it("shows everything when the party type is not chosen yet", () => {
    expect(questionVisible(qs[1]!, {}, null)).toBe(true);
    expect(questionVisible(qs[1]!, {})).toBe(true);
  });

  it("does not require answers to questions that do not apply to the party", () => {
    expect(validateQuestionnaire(qs, { name: "Kim", date_of_birth: "1980-01-01" }, "individual").valid).toBe(true);
    expect(validateQuestionnaire(qs, { name: "Kim" }, "llc").valid).toBe(false);
    expect(validateQuestionnaire(qs, { name: "Kim" }, null).valid).toBe(false);
  });

  it("strips saved answers to questions that no longer apply", () => {
    const out = stripHiddenAnswers(qs, { name: "Kim", formation_state: "DE", date_of_birth: "1980-01-01" }, "individual");
    expect(out).toEqual({ name: "Kim", date_of_birth: "1980-01-01" });
  });
});

describe("recorded money catches up when the commitment is entered later", () => {
  const base = { funding_status: "not_funded", funded_amount_cents: 10_000_000, commitment_amount_cents: 10_000_000 };
  it("received equal to the commitment becomes funded", () => {
    expect(fundingCatchUp(base)).toBe("funded");
    expect(fundingCatchUp({ ...base, funding_status: "investor_reports_sent" })).toBe("funded");
    expect(fundingCatchUp({ ...base, funding_status: "partially_funded" })).toBe("funded");
  });
  it("less or more than the commitment is partly funded or overfunded", () => {
    expect(fundingCatchUp({ ...base, funded_amount_cents: 4_000_000 })).toBe("partially_funded");
    expect(fundingCatchUp({ ...base, funded_amount_cents: 12_000_000 })).toBe("overfunded");
  });
  it("overfunded against an earlier smaller amount is re-measured once the commitment is raised", () => {
    // Wire of $55,000 first measured against a $50,000 request; commitment later corrected to $55,000.
    expect(fundingCatchUp({ funding_status: "overfunded", funded_amount_cents: 5_500_000, requested_amount_cents: 5_000_000, commitment_amount_cents: 5_500_000 })).toBe("funded");
    expect(fundingCatchUp({ funding_status: "overfunded", funded_amount_cents: 5_500_000, commitment_amount_cents: 6_000_000 })).toBe("partially_funded");
  });
  it("the admitted amount comes before the commitment", () => {
    expect(fundingCatchUp({ ...base, accepted_amount_cents: 20_000_000 })).toBe("partially_funded");
  });
  it("nothing changes without recorded money or without an amount to measure against", () => {
    expect(fundingCatchUp({ ...base, funded_amount_cents: 0 })).toBeNull();
    expect(fundingCatchUp({ funding_status: "not_funded", funded_amount_cents: 10_000_000 })).toBeNull();
  });
  it("settled, review and removed records are left alone", () => {
    for (const s of ["funded", "funding_exception", "returned", "reconciliation_pending"]) expect(fundingCatchUp({ ...base, funding_status: s })).toBeNull();
    expect(fundingCatchUp({ ...base, funding_status: "overfunded", funded_amount_cents: 12_000_000 })).toBeNull();
    expect(fundingCatchUp({ ...base, removed_at: "2026-01-01" })).toBeNull();
    expect(fundingCatchUp({ ...base, merged_into_onboarding_id: "x" })).toBeNull();
  });
});
