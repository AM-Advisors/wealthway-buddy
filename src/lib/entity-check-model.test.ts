import { describe, expect, it } from "vitest";
import {
  autoApproval, registryFlags, type AutoApprovalInput, type RegistryView,
  candidatesFromSearch, compareTold, latestWithRegistry, linkStatus, nextStatus, pickCandidate, projectCompanyCheck,
  registryCountryCode, resendDecision, usStateCode, type RegistryCandidate,
} from "./entity-check-model";

const cand = (id: string, name: string, registrationNumber: string | null = null): RegistryCandidate => ({ id, name, registrationNumber, status: null, type: null, address: null });

describe("where to look a company up", () => {
  it("needs the state for a US company", () => {
    expect(registryCountryCode("United States", "Delaware")).toBe("US-DE");
    expect(registryCountryCode(null, "DE")).toBe("US-DE");
    expect(registryCountryCode("US", "Delaware, USA")).toBe("US-DE");
    expect(registryCountryCode("US", null)).toBeNull();
    expect(registryCountryCode("US", "Somewhere")).toBeNull();
  });
  it("uses the country outside the US", () => {
    expect(registryCountryCode("United Kingdom", "England")).toBe("GB");
    expect(registryCountryCode("Germany", "DE")).toBe("DE");
    expect(registryCountryCode(null, "Cayman Islands")).toBe("KY");
  });
  it("reads state names and codes", () => {
    expect(usStateCode("US-TX")).toBe("TX");
    expect(usStateCode("State of Wyoming")).toBe("WY");
    expect(usStateCode("Texas / USA")).toBe("TX");
    expect(usStateCode("ZZ")).toBeNull();
  });
});

describe("picking a registry candidate without a person", () => {
  it("picks a single exact legal-name match", () => {
    expect(pickCandidate([cand("a", "BLAKE EXAMPLE, L.L.C."), cand("b", "Blake Example Holdings LLC")], { name: "Blake Example LLC" })?.id).toBe("a");
  });
  it("prefers the registration number we were told", () => {
    expect(pickCandidate([cand("a", "Blake Example LLC", "111"), cand("b", "Blake Example LLC", "222")], { name: "Blake Example LLC", registrationNumber: "222" })?.id).toBe("b");
  });
  it("leaves it to a reviewer when two companies share the name", () => {
    expect(pickCandidate([cand("a", "Blake Example LLC", "111"), cand("b", "Blake Example LLC", "222")], { name: "Blake Example LLC" })).toBeNull();
  });
  it("never picks a partial match from several candidates", () => {
    expect(pickCandidate([cand("a", "Blake Example Holdings LLC"), cand("b", "Blake Example Partners LP")], { name: "Blake Example" })).toBeNull();
    expect(pickCandidate([cand("a", "Clifford, L.L.C.", "77431D")], { name: "Zzqxv Nonexistent Probe" })).toBeNull();
  });
  it("leaves a name that differs only by its company ending to a reviewer", () => {
    expect(pickCandidate([cand("a", "Blake Example Inc")], { name: "Blake Example LLC" })).toBeNull();
    expect(pickCandidate([], { name: "Blake Example LLC" })).toBeNull();
  });
  it("reads candidates from a search answer", () => {
    expect(candidatesFromSearch({ kyb_registry: { companies: [{ kyb_response_id: "x", name: "A", registration_number: "1" }, { name: "no id" }] } })).toEqual([{ id: "x", name: "A", registrationNumber: "1", status: null, type: null, address: null, region: null }]);
  });
});

const lookup = { kyb_registry: { company_name: "BLAKE EXAMPLE LLC", registration_number: "7654321", company_type: "Limited Liability Company", registry_status: "active", incorporation_date: "2019-03-04", registered_address: "1 Example Way, Dover, DE", region: "DE", country_code: "US", tax_number: "12-3456789", data_resolved: true, fetch_status: "resolved", registry_ownership_status: "not_requested", officers: [{ name: "AVERY EXAMPLE", designation: "Manager", is_active: true }] } };
const full = {
  registry_checks: [{ company: lookup.kyb_registry, warnings: [{ short_description: "Company name differs", long_description: "The name entered differs from the registry.", risk: "NAME_MISMATCH" }] }],
  key_people_checks: [{ submitted: { parties: [{ name: "Casey Example", roles: [{ role: "ubo" }], custom_fields: { ownership_percentage: 60 }, kyc_session_status: "Approved" }, { name: "Skipped Person", is_skipped: true }] }, warnings: [] }],
  document_verifications: [{ items: [{ document_type: "CERTIFICATE_OF_FORMATION", original_filename: "formation.pdf", status: "Approved", file_url: "https://files.example/secret", cross_check_result: { people: { matched: true } } }], warnings: [] }],
  aml_screenings: [{ status: "In Review", total_hits: 1, hits: [{ caption: "Blake Example Ltd", match_score: 82, datasets: ["us_ofac_sanctions"] }], warnings: [] }],
  questionnaire_responses: [{ sections: [{ items: [{ title: "Source of funds", value: "Operating income" }, { title: "Company EIN", value: "12-3456789" }, { title: "Bank account number", value: "000123" }] }] }],
};

describe("what reviewers see from a result", () => {
  it("maps a lookup to the registry record with the tax number cut to four", () => {
    const s = projectCompanyCheck(lookup);
    expect(s.registry).toMatchObject({ legalName: "BLAKE EXAMPLE LLC", registrationNumber: "7654321", registryStatus: "Active", formed: "2019-03-04", taxLast4: "6789", ownershipNote: "Owners were not requested from the registry." });
    expect(JSON.stringify(s)).not.toContain("12-3456789");
    expect(s.people).toEqual([{ name: "AVERY EXAMPLE", role: "Manager", ownershipPercent: null, identity: null, active: true, source: "registry" }]);
    expect(s.parts).toEqual(["Registry record", "People"]);
  });
  it("maps a full check and leaves out tax and bank answers and file links", () => {
    const s = projectCompanyCheck(full);
    expect(s.people.find((p) => p.source === "declared")).toMatchObject({ name: "Casey Example", ownershipPercent: 60, identity: "Approved" });
    expect(s.people.some((p) => p.name === "Skipped Person")).toBe(false);
    expect(s.documents).toEqual([{ type: "Certificate of formation", fileName: "formation.pdf", status: "Approved", matchedRegistry: true }]);
    expect(s.screening).toMatchObject({ status: "In review", totalMatches: 1, matches: [{ name: "Blake Example Ltd", score: 82, reason: "Sanctions list" }] });
    expect(s.questionnaire).toEqual([{ question: "Source of funds", answer: "Operating income" }]);
    expect(s.warnings).toEqual([{ title: "Company name differs", detail: "The name entered differs from the registry.", area: "Registry" }]);
    expect(JSON.stringify(s)).not.toContain("files.example");
  });
  it("is empty for a notice that carries no result", () => {
    expect(projectCompanyCheck({ status: "Expired" }).parts).toEqual([]);
  });
});

describe("told beside registry", () => {
  const registry = projectCompanyCheck(lookup).registry;
  it("marks only real differences", () => {
    const rows = compareTold({ legalName: "Blake Example, LLC", entityType: "llc", jurisdiction: "Delaware", formed: "2019-03-04", address: "9 Other St", taxLast4: "6789" }, registry);
    expect(rows.filter((r) => r.differs)).toEqual([]);
  });
  it("flags a different name, state, date and tax number", () => {
    const rows = compareTold({ legalName: "Blake Sample LLC", entityType: null, jurisdiction: "Texas", formed: "2020-01-01", address: null, taxLast4: "0000" }, registry);
    expect(rows.filter((r) => r.differs).map((r) => r.label)).toEqual(["Legal name", "Where it was formed", "Date formed", "Tax number, last 4"]);
  });
  it("never flags a value we were not told", () => {
    expect(compareTold({ legalName: null, entityType: null, jurisdiction: null, formed: null, address: null, taxLast4: null }, registry).some((r) => r.differs)).toBe(false);
    expect(compareTold({ legalName: "X", entityType: null, jurisdiction: null, formed: null, address: null, taxLast4: null }, null)).toEqual([]);
  });
});

describe("progress and history", () => {
  it("reads the provider's status", () => {
    expect(linkStatus("Approved")).toBe("finished");
    expect(linkStatus("In Review")).toBe("in_review");
    expect(linkStatus("Awaiting User")).toBe("in_progress");
    expect(linkStatus("Expired")).toBe("expired");
    expect(linkStatus("Not Started")).toBe("sent");
  });
  it("never moves a finished result backwards", () => {
    expect(nextStatus("finished", "in_progress")).toBe("finished");
    expect(nextStatus("in_review", "expired")).toBe("in_review");
    expect(nextStatus("in_review", "finished")).toBe("finished");
    expect(nextStatus("sent", "in_progress")).toBe("in_progress");
  });
  it("keeps an older registry record when a newer check has none", () => {
    const older = { id: "old", createdAt: "2026-12-01T00:00:00Z", summary: projectCompanyCheck(lookup) };
    const newer = { id: "new", createdAt: "2026-12-20T00:00:00Z", summary: projectCompanyCheck({ status: "Expired" }) };
    expect(latestWithRegistry([newer, older])?.id).toBe("old");
    expect(latestWithRegistry([newer])).toBeNull();
  });
  it("sends an open link again at most once a day and replaces an expired one", () => {
    const now = Date.parse("2026-12-29T12:00:00Z");
    expect(resendDecision(null, now).action).toBe("new");
    expect(resendDecision({ status: "expired", lastSentAt: "2026-12-29T11:00:00Z" }, now).action).toBe("new");
    expect(resendDecision({ status: "sent", lastSentAt: "2026-12-29T11:00:00Z" }, now).action).toBe("wait");
    expect(resendDecision({ status: "in_progress", lastSentAt: "2026-12-27T11:00:00Z" }, now).action).toBe("resend");
  });
});

describe("when a company check approves by itself", () => {
  const ready: AutoApprovalInput = { profileType: "partnership", businessStatus: "review", screeningStatus: "approved", hasName: true, taxOnFile: true, companyDocuments: 1, flags: [], sentBackByReviewer: false };
  const record = (over: Partial<RegistryView> = {}): RegistryView => ({ legalName: "Asa Example, L.P.", registrationNumber: "1", companyType: null, registryStatus: "Unknown", formed: null, registeredAddress: null, region: "TX", country: "US", taxLast4: null, otherNames: null, fromRegistry: true, resolved: true, ownershipNote: null, ...over });
  const toldAsa = { legalName: "Asa Example, L.P.", jurisdiction: "Texas", taxLast4: "1234" };
  it("approves once the document, tax number and a clean screening are on file", () => {
    expect(autoApproval(ready)).toEqual({ approve: true, waitingOn: [] });
  });
  it("approves with a name and tax number even when no registry record was looked up", () => {
    expect(autoApproval({ ...ready, flags: registryFlags(toldAsa, null) }).approve).toBe(true);
  });
  it("still approves when the registry simply did not say whether the company is active", () => {
    expect(autoApproval({ ...ready, flags: registryFlags(toldAsa, record()) }).approve).toBe(true);
  });
  it("waits for the document and the tax number", () => {
    expect(autoApproval({ ...ready, companyDocuments: 0 }).approve).toBe(false);
    expect(autoApproval({ ...ready, taxOnFile: false }).approve).toBe(false);
    expect(autoApproval({ ...ready, hasName: false }).approve).toBe(false);
  });
  it("never approves a possible screening match, a failed screening or a screening that has not run", () => {
    for (const screeningStatus of ["review", "declined", "not_started", "pending"]) expect(autoApproval({ ...ready, screeningStatus }).approve).toBe(false);
  });
  it("never approves over a conflicting registry record", () => {
    expect(autoApproval({ ...ready, flags: registryFlags(toldAsa, record({ registryStatus: "Dissolved" })) }).approve).toBe(false);
    expect(autoApproval({ ...ready, flags: registryFlags(toldAsa, record({ region: "WY" })) }).approve).toBe(false);
    expect(autoApproval({ ...ready, flags: registryFlags(toldAsa, record({ legalName: "Asa Other LLC" })) }).approve).toBe(false);
    expect(autoApproval({ ...ready, flags: registryFlags(toldAsa, record({ taxLast4: "9999" })) }).approve).toBe(false);
  });
  it("never approves an unconfirmed investor type or a check a reviewer sent back", () => {
    expect(autoApproval({ ...ready, profileType: "other_entity" }).approve).toBe(false);
    expect(autoApproval({ ...ready, sentBackByReviewer: true }).approve).toBe(false);
    expect(autoApproval({ ...ready, businessStatus: "declined" }).approve).toBe(false);
  });
  it("does nothing to a check that is already approved", () => {
    expect(autoApproval({ ...ready, businessStatus: "approved" })).toEqual({ approve: false, waitingOn: [] });
  });
});
