import { describe, expect, it } from "vitest";
import { SETUP_PLACES, STEP_DETAIL_KEYS, WIRED_DETAIL_KEYS, checkRequestAgainstSetup, checkSummary, questionsStatus, type SetupSnapshot } from "./setup-request-check";
import { PROVIDER_FIELDS, SETUP_DETAIL_FIELDS } from "./fund-setup-details";
import { sectionStatuses, type SetupFacts } from "./fund-setup-canonical";
import { alignSingleClass, emptyRequest, requestClassFields } from "./fund-request-model";

const snap = (o: Partial<SetupSnapshot> = {}): SetupSnapshot => ({
  legalName: null, displayName: null, fundType: null, entityType: null, jurisdiction: null, formationDate: null, regType: null,
  targetRaiseCents: null, minInvestmentCents: null, offeringCloseDate: null, gpName: null, signatoryNames: [], signatoryTitles: [], teamNames: [],
  managementFeePct: null, carryPct: null, preferredReturnPct: null, fundTermMonths: null, investmentPeriodMonths: null, classNames: [],
  hasEin: false, bankingStarted: false, documentCount: 0, serviceProviders: {}, investmentStrategy: null, ...o,
});
const request = {
  _kind: "fund_request_v2", fund_name: "Acme I", legal_name: "Acme I LP", kind: "venture_capital", vehicle_structure: "LP",
  jurisdiction: "Delaware", offering_exemption: "506(c)", target_raise: "$10,000,000", minimum_investment: "100000",
  management_fee: "2%", carried_interest: "20%", investor_eligibility: "Accredited only",
  managers: [{ name: "Thomas Morgan", email: "", title: "" }], signatory: { name: "Thomas Morgan", email: "", title: "Managing Partner" },
  classes: [{ name: "Class A", fee: "2%", carry: "20%", hurdle: "", minimum: "" }, { name: "Class B", fee: "0%", carry: "0%", hurdle: "", minimum: "$250,000" }],
};
const state = (rows: ReturnType<typeof checkRequestAgainstSetup>, key: string) => rows.find((r) => r.key === key)?.state;

describe("fund request answers vs Setup", () => {
  it("flags an answer Setup does not have yet", () => {
    const rows = checkRequestAgainstSetup(request, snap());
    expect(state(rows, "minimum")).toBe("missing");
    expect(state(rows, "class_class b")).toBe("missing");
  });
  it("counts a matching value as in Setup, even when formatted differently", () => {
    const rows = checkRequestAgainstSetup(request, snap({ minInvestmentCents: 10_000_000, targetRaiseCents: 1_000_000_000, managementFeePct: 2, regType: "506c" }));
    expect(state(rows, "minimum")).toBe("in_setup");
    expect(state(rows, "target_raise")).toBe("in_setup");
    expect(state(rows, "management_fee")).toBe("in_setup");
    expect(state(rows, "reg_type")).toBe("in_setup");
  });
  it("shows a changed value as a difference, not a missing item", () => {
    const rows = checkRequestAgainstSetup(request, snap({ carryPct: 15 }));
    expect(state(rows, "carry")).toBe("changed");
  });
  it("investor eligibility has a Setup home in the Offering step and is matched against it", () => {
    const r = { ...request, investor_eligibility: "Accredited investors only" };
    expect(state(checkRequestAgainstSetup(r, snap()), "investor_eligibility")).toBe("missing");
    expect(state(checkRequestAgainstSetup(r, snap({ eligibilityKeys: ["accredited_investor"] })), "investor_eligibility")).toBe("in_setup");
    expect(state(checkRequestAgainstSetup({ ...request, investor_eligibility: "Open to all investors" }, snap()), "investor_eligibility")).toBe("in_setup");
  });
  it("a preferred return answered Not applicable or None is not flagged when Setup has none", () => {
    for (const answer of ["Not applicable", "None", "N/A"]) {
      const rows = checkRequestAgainstSetup({ ...request, preferred_return: answer }, snap());
      expect(state(rows, "preferred_return")).toBe("in_setup");
    }
    expect(state(checkRequestAgainstSetup({ ...request, preferred_return: "Not applicable" }, snap({ preferredReturnPct: 8 })), "preferred_return")).toBe("changed");
    expect(state(checkRequestAgainstSetup({ ...request, preferred_return: "8%" }, snap()), "preferred_return")).toBe("missing");
  });
  it("older intake answers with no Setup field stay for a person to check", () => {
    expect(state(checkRequestAgainstSetup({ fund_name: "Old I", expected_investors: "12" }, snap()), "expected_investors")).toBe("reference");
  });
  it("matches the signatory only when that person is a recorded signer", () => {
    expect(state(checkRequestAgainstSetup(request, snap({ teamNames: ["Thomas Morgan"] })), "signatory")).toBe("missing");
    expect(state(checkRequestAgainstSetup(request, snap({ signatoryNames: ["Thomas Morgan"] })), "signatory")).toBe("in_setup");
  });
  it("reads the older intake form and never shows an EIN number", () => {
    const rows = checkRequestAgainstSetup({ fund_name: "Old Fund", legal_entity_name: "Old Fund LLC", min_investment: "50000", has_ein: true, ein: "12-3456789", reg_type: "506b" }, snap({ hasEin: true }));
    expect(state(rows, "legal_name")).toBe("missing");
    expect(state(rows, "ein")).toBe("in_setup");
    expect(JSON.stringify(rows)).not.toContain("3456789");
  });
});

describe("additional investor questions in Setup", () => {
  it("a waiting draft is a to-do; approved alone is not", () => {
    expect(questionsStatus([{ status: "draft", version: 1, questions: [{}, {}] }]).next).toBe("Approve the additional investor questions");
    expect(questionsStatus([{ status: "approved", version: 2, questions: [{}] }]).next).toBeNull();
    expect(questionsStatus([]).state).toBe("none");
  });
  it("the to-do list names every missing answer and a waiting draft", () => {
    const rows = checkRequestAgainstSetup(request, snap());
    const s = checkSummary(rows, questionsStatus([{ status: "draft", version: 1 }]));
    expect(s.toDo).toContain('Add "Minimum investment" in Fund Details');
    expect(s.toDo).toContain("Approve the additional investor questions");
  });
  it("a waiting questions draft keeps Offering Documents open", () => {
    const facts = { documentsStatus: { status: "complete", next: null }, questionsNext: "Approve the additional investor questions" } as unknown as SetupFacts;
    const base = { fundType: "SPV", hasMultipleClasses: false, classCount: 0, documentCount: 1, bankingState: "none", adminConfigured: false, economicsStatus: "none" };
    expect(sectionStatuses({ ...base, ...facts } as SetupFacts).offering_documents).toEqual({ status: "in_progress", next: "Approve the additional investor questions" });
    expect(sectionStatuses({ ...base, ...facts, questionsNext: null } as SetupFacts).offering_documents.status).toBe("complete");
  });
});

describe("request classes carry into Setup", () => {
  it("two named classes with terms mark the fund as multiple classes", () => {
    expect(requestClassFields({ classes: request.classes })).toEqual({ has_multiple_classes: true, planned_class_count: 2 });
    expect(requestClassFields({ classes: [request.classes[0]!] })).toEqual({});
  });
});

describe("one-class funds have one set of terms", () => {
  const one = { ...emptyRequest(), management_fee: "1%", carried_interest: "20%", preferred_return: "Not applicable", classes: [{ name: "Class A", fee: "", carry: "", hurdle: "", minimum: "" }] };
  it("fund terms fill the single class", () => {
    expect(alignSingleClass(one).classes[0]).toMatchObject({ fee: "1%", carry: "20%", hurdle: "Not applicable" });
  });
  it("a class change feeds the fund terms", () => {
    const r = alignSingleClass({ ...one, classes: [{ ...one.classes[0]!, minimum: "50000" }] }, "class");
    expect(r.minimum_investment).toBe("50000");
  });
  it("clearing the fund fee or minimum clears it instead of restoring the old value", () => {
    const synced = alignSingleClass({ ...one, minimum_investment: "50000" });
    const r = alignSingleClass({ ...synced, management_fee: "", minimum_investment: "" }, "fund", ["management_fee", "minimum_investment"]);
    expect(r.management_fee).toBe("");
    expect(r.minimum_investment).toBe("");
    expect(r.classes[0]).toMatchObject({ fee: "", minimum: "", carry: "20%" });
  });
  it("clearing the single class minimum clears the fund minimum", () => {
    const synced = alignSingleClass({ ...one, minimum_investment: "50000" });
    const r = alignSingleClass({ ...synced, classes: [{ ...synced.classes[0]!, minimum: "" }] }, "class", ["management_fee", "carried_interest", "preferred_return", "minimum_investment"]);
    expect(r.minimum_investment).toBe("");
    expect(r.management_fee).toBe("1%");
  });
  it("two classes keep their own terms", () => {
    const two = { ...one, classes: [...one.classes, { name: "Class B", fee: "0%", carry: "0%", hurdle: "", minimum: "" }] };
    expect(alignSingleClass(two)).toBe(two);
  });
  it("the single class name is part of the fund default terms, not a missing item", () => {
    const req = { ...request, classes: [{ name: "Class A", fee: "1%", carry: "20%", hurdle: "Not applicable", minimum: "" }] };
    const row = checkRequestAgainstSetup(req, snap()).find((x) => x.key === "class_name");
    expect(row?.state).toBe("in_setup");
    expect(row?.place).toBe("fees");
  });
  it("every request answer sits inside a Setup step, never a separate details section", () => {
    const full = { ...request, bank_name: "Chase", bank_or_custodian: "Chase", counsel: "Smith LLP", auditor: "A", tax_preparer: "T", investment_asset: "Real estate", gp_commitment: "1%", notes: "Call me", management_llc_path: "setup", documents_path: "have", investor_eligibility: "Accredited only" };
    const rows = checkRequestAgainstSetup(full, snap());
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) expect(Object.keys(SETUP_PLACES)).toContain(r.place);
    const place = (k: string) => rows.find((r) => r.key === k)?.place;
    expect(place("investor_eligibility")).toBe("offering");
    expect(place("gp_commitment")).toBe("fees");
    expect(place("provider_counsel")).toBe("team");
    expect(place("bank")).toBe("bank");
    expect(place("documents_path")).toBe("documents");
    expect(rows.find((r) => r.key === "investment_asset")).toBeUndefined();
  });
  it("each request-only Setup field is edited in exactly one step", () => {
    const all = [...SETUP_DETAIL_FIELDS.map((f) => `d:${f.key}`), ...PROVIDER_FIELDS.map((f) => `p:${f.key}`), "services"];
    const placed = [...Object.values(STEP_DETAIL_KEYS).flat(), ...WIRED_DETAIL_KEYS];
    for (const k of all) expect(placed.filter((x) => x === k)).toHaveLength(1);
    expect(placed.filter((k) => !all.includes(k))).toEqual([]);
  });
  it("the request's Investment answer is not a Setup field", () => {
    const rows = checkRequestAgainstSetup({ ...request, investment_asset: "Real estate" }, snap({ investmentStrategy: "Real estate" }));
    expect(rows.find((r) => r.key === "investment_asset")).toBeUndefined();
    expect(Object.values(STEP_DETAIL_KEYS).flat()).not.toContain("investment_strategy");
    expect(checkSummary(rows, questionsStatus([])).toDo.some((t) => t.includes('"Investment"'))).toBe(false);
  });
  it("banking and management company answers are checked against the real Banking and Team records", () => {
    const r = { ...request, banking_path: "harmonious", management_llc_path: "setup" };
    expect(state(checkRequestAgainstSetup(r, snap()), "banking_setup_by")).toBe("missing");
    expect(state(checkRequestAgainstSetup(r, snap({ bankingSetupBy: "harmonious" })), "banking_setup_by")).toBe("in_setup");
    expect(state(checkRequestAgainstSetup(r, snap({ bankingSetupBy: "fund" })), "banking_setup_by")).toBe("changed");
    expect(state(checkRequestAgainstSetup(r, snap()), "management_llc_path")).toBe("missing");
    expect(state(checkRequestAgainstSetup(r, snap({ managementCompanies: ["Acme Management LLC"] })), "management_llc_path")).toBe("in_setup");
  });
  it("saved bank details or the Banking choice answer who opens the bank account", () => {
    const r = { ...request, banking_path: "client", bank_name: "Chase" };
    expect(state(checkRequestAgainstSetup(r, snap({ bankingPath: "client" })), "banking_setup_by")).toBe("in_setup");
    expect(state(checkRequestAgainstSetup(r, snap({ bankOnFile: true })), "banking_setup_by")).toBe("in_setup");
    expect(state(checkRequestAgainstSetup(r, snap({ bankOnFile: true })), "bank")).toBe("in_setup");
    expect(state(checkRequestAgainstSetup(r, snap({ bankingPath: "harmonious" })), "banking_setup_by")).toBe("changed");
    expect(state(checkRequestAgainstSetup(r, snap()), "banking_setup_by")).toBe("missing");
  });
});
