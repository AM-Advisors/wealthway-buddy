import { describe, expect, it } from "vitest";
import { buildInvestorTodos } from "./manager-investor-todos-model";

const inv = (over: Partial<Parameters<typeof buildInvestorTodos>[0]["investors"][number]> = {}) => ({
  onboardingId: "ob1",
  investorName: "Doug Mangrum",
  applicationId: null as string | null,
  started: true,
  kyc: "approved" as string | null,
  aml: "approved" as string | null,
  questionnaireSubmitted: true,
  ...over,
});

describe("buildInvestorTodos", () => {
  it("surfaces an uploaded document copy and an accreditation proof", () => {
    const items = buildInvestorTodos({
      investors: [inv()],
      newDocs: [
        { onboardingId: "ob1", docKind: "tax_form" },
        { onboardingId: "ob1", docKind: "accreditation_proof" },
      ],
      accreditationPendingApplicationIds: new Set<string>(),
      signaturePending: [],
    });
    expect(items.map((i) => i.label)).toEqual(["Review accreditation proof", "Review uploaded tax form copy"]);
    expect(items.every((i) => i.onboardingId === "ob1")).toBe(true);
  });

  it("keeps recovered migration files in Operations review without adding manager to-dos", () => {
    const items = buildInvestorTodos({
      investors: [inv()],
      newDocs: [
        {
          onboardingId: "ob1",
          docKind: "accreditation_proof",
          note: "Recovered from the previous onboarding system (Original session, October 14, 2026 retrieval). Not yet reviewed; not marked signed or verified.",
        },
        { onboardingId: "ob1", docKind: "tax_form", note: "Uploaded by the investor for review" },
      ],
      accreditationPendingApplicationIds: new Set<string>(),
      signaturePending: [],
    });
    expect(items.map((i) => i.label)).toEqual(["Review uploaded tax form copy"]);
  });

  it("shows one approval after the investor signs, and countersign takes precedence", () => {
    const base = {
      investors: [inv()],
      newDocs: [],
      accreditationPendingApplicationIds: new Set<string>(),
    };
    const approve = buildInvestorTodos({ ...base, signaturePending: [{ onboardingId: "ob1", countersign: false }] });
    expect(approve.map((i) => i.label)).toEqual(["Investor signed: awaiting your approval"]);
    const counter = buildInvestorTodos({ ...base, signaturePending: [{ onboardingId: "ob1", countersign: true }] });
    expect(counter.map((i) => i.label)).toEqual(["Investor signed: awaiting fund countersignature"]);
  });

  it("summarizes verification in one plain line and skips investors who never started", () => {
    const items = buildInvestorTodos({
      investors: [inv({ kyc: "approved", aml: "in_review", onboardingId: "ob1", investorName: "A" }), inv({ started: false, kyc: "not_started", aml: "not_started", onboardingId: "ob2", investorName: "B" })],
      newDocs: [],
      accreditationPendingApplicationIds: new Set<string>(),
      signaturePending: [],
    });
    expect(items).toHaveLength(1);
    expect(items[0]!.label).toBe("ID approved · screening under review");
    expect(items[0]!.investorName).toBe("A");
  });

  it("never leaks screening detail into labels", () => {
    const items = buildInvestorTodos({
      investors: [inv({ kyc: "declined", aml: "hit" })],
      newDocs: [],
      accreditationPendingApplicationIds: new Set<string>(),
      signaturePending: [],
    });
    expect(items[0]!.label).toBe("Check needs review");
    expect(JSON.stringify(items)).not.toContain("hit");
  });

  it("deduplicates two uploads of the same kind", () => {
    const items = buildInvestorTodos({
      investors: [inv()],
      newDocs: [
        { onboardingId: "ob1", docKind: "tax_form" },
        { onboardingId: "ob1", docKind: "tax_form" },
      ],
      accreditationPendingApplicationIds: new Set<string>(),
      signaturePending: [],
    });
    expect(items).toHaveLength(1);
  });
});

describe("signing window that never loaded", () => {
  it("puts it first on the fund's to-do list for that investor", () => {
    const items = buildInvestorTodos({
      investors: [inv({ questionnaireSubmitted: false })],
      newDocs: [],
      accreditationPendingApplicationIds: new Set<string>(),
      signaturePending: [],
      signingNeverLoaded: [{ onboardingId: "ob1", title: "Subscription Agreement" }],
    });
    expect(items[0]?.kind).toBe("signing_window");
    expect(items[0]?.label).toBe("Subscription Agreement: signing window didn't load");
  });
  it("never shows it on another investor", () => {
    const items = buildInvestorTodos({
      investors: [inv()],
      newDocs: [],
      accreditationPendingApplicationIds: new Set<string>(),
      signaturePending: [],
      signingNeverLoaded: [{ onboardingId: "other", title: "Subscription Agreement" }],
    });
    expect(items).toEqual([]);
  });
});

describe("signed investors awaiting the manager", () => {
  it("lists an investor who signed and awaits approval", async () => {
    const { buildInvestorTodos } = await import("./manager-investor-todos-model");
    const items = buildInvestorTodos({
      investors: [{ onboardingId: "o1", investorName: "Fictional Trust", applicationId: null, started: false, kyc: null, aml: null, questionnaireSubmitted: true, stage: "harmonious_review" }],
      newDocs: [], accreditationPendingApplicationIds: new Set(), signaturePending: [],
    });
    expect(items.map((i) => i.kind)).toEqual(["admission"]);
  });
  it("countersign wins over approval and comes first", async () => {
    const { buildInvestorTodos } = await import("./manager-investor-todos-model");
    const items = buildInvestorTodos({
      investors: [{ onboardingId: "o1", investorName: "B", applicationId: null, started: false, kyc: null, aml: null, questionnaireSubmitted: true, stage: "harmonious_review" }],
      newDocs: [{ onboardingId: "o1", docKind: "accreditation_proof" }], accreditationPendingApplicationIds: new Set(), signaturePending: [{ onboardingId: "o1", countersign: true }],
    });
    expect(items[0]?.kind).toBe("countersign");
    expect(items.some((i) => i.kind === "admission")).toBe(false);
  });
});
